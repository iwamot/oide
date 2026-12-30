export type RateLimitResponse = {
  status: number;
  retryAfter: string | null;
  remaining: string | null;
  reset: string | null;
  /** Null when it was not read. */
  body: string | null;
};

type RetryDecision =
  { kind: "proceed" } | { kind: "retry" | "stop"; delay: number };

/** Decide using response data and explicit time; no requests or waiting occur here. */
export function rateLimitDecision(
  response: RateLimitResponse,
  now: number,
  attempt: number,
  waited: number,
): RetryDecision {
  const delay = rateLimitDelay(response, now);
  if (delay === null) return { kind: "proceed" };
  return {
    kind: attempt >= 2 || waited + delay > 60_000 ? "stop" : "retry",
    delay,
  };
}

/**
 * Milliseconds to wait for a rate limit, or null for any other answer.
 * Retry-After comes first, then the reset of a spent quota, then a minute.
 */
export function rateLimitDelay(
  response: RateLimitResponse,
  now: number,
): number | null {
  const { retryAfter, remaining, reset } = response;
  return isRateLimited(response)
    ? (retryAfterDelay(retryAfter, now) ??
        resetDelay(remaining, reset, now) ??
        60_000)
    : null;
}

/** A 403 is a permission error unless something in it tells of a limit. */
export function isRateLimited({
  status,
  retryAfter,
  remaining,
  body,
}: RateLimitResponse): boolean {
  return (
    status === 429 ||
    (status === 403 &&
      (remaining === "0" ||
        retryAfter !== null ||
        /rate limit/i.test(body ?? "")))
  );
}

/**
 * The wait a Retry-After header asks for, in seconds or as a date, and at
 * least a second. Null when there is none that can be read.
 */
export function retryAfterDelay(
  retryAfter: string | null,
  now: number,
): number | null {
  const text = retryAfter?.trim() ?? "";
  if (text === "") return null;
  const seconds = Number(text);
  const delay =
    Number.isFinite(seconds) && seconds >= 0
      ? Math.ceil(seconds * 1000)
      : Date.parse(text) - now;
  return Number.isFinite(delay) ? Math.max(1000, delay) : null;
}

/**
 * The wait until a spent quota is renewed. Null when the quota is not spent,
 * or the time is past or cannot be read.
 */
export function resetDelay(
  remaining: string | null,
  reset: string | null,
  now: number,
): number | null {
  const delay = Number(reset) * 1000 - now;
  return remaining === "0" && Number.isFinite(delay) && delay > 0
    ? delay
    : null;
}

/**
 * The error for a rate limit that is not waited out, with the wait in whole
 * seconds. Only an anonymous caller has a larger quota to move to.
 */
export function stopMessage(
  source: string,
  delay: number,
  token: string,
): string {
  const authHint = token
    ? ""
    : "; pass the token input to use the authenticated quota";
  return `GitHub API rate limited for ${source}; retry after ${Math.ceil(delay / 1000)}s${authHint}`;
}

export function retryMessage(delay: number): string {
  return `GitHub API rate limited; retrying in ${Math.ceil(delay / 1000)}s`;
}

/** Only the body of a 403 tells a rate limit from a permission error. */
export function isBodyNeeded(status: number): boolean {
  return status === 403;
}

export type Answer = RateLimitResponse & { statusText: string };

export type Progress = {
  /** What is being read, as messages name it. */
  source: string;
  token: string;
  now: number;
  /** How many requests were answered before this one. */
  attempt: number;
  /** Milliseconds waited so far. */
  waited: number;
};

export type NextStep =
  | { kind: "found" }
  | { kind: "missing" }
  | { kind: "retry"; delay: number; warning: string; waited: number }
  | { kind: "failed"; error: string };

/** What to do about an answer to a request for contents. */
export function nextStep(
  answer: Answer,
  { source, token, now, attempt, waited }: Progress,
): NextStep {
  const decision = rateLimitDecision(answer, now, attempt, waited);
  if (decision.kind === "stop") {
    return {
      kind: "failed",
      error: stopMessage(source, decision.delay, token),
    };
  }
  if (decision.kind === "retry") {
    const { delay } = decision;
    return {
      kind: "retry",
      delay,
      warning: retryMessage(delay),
      waited: waited + delay,
    };
  }
  return plainStep(answer.status, answer.statusText, source);
}

/**
 * What to do about an answer that is no rate limit. Over HTTP/2 a status
 * comes without a text.
 */
export function plainStep(
  status: number,
  statusText: string,
  source: string,
): NextStep {
  if (status >= 200 && status < 300) {
    return { kind: "found" };
  }
  return status === 404
    ? { kind: "missing" }
    : {
        kind: "failed",
        error: `GitHub API ${`${status} ${statusText}`.trim()} for ${source}`,
      };
}
