import { setTimeout as sleep } from "node:timers/promises";
import { warning } from "./actions.ts";
import { interpretContents, type ReadResult } from "./contents_logic.ts";
import { cannotRead } from "./error-detail_logic.ts";
import { isBodyNeeded, nextStep } from "./rate-limit_logic.ts";
import { sourceName, sourceRequest } from "./request_logic.ts";

/** Name what was being read when a request or its body fails. */
async function reading<T>(source: string, answer: Promise<T>): Promise<T> {
  try {
    return await answer;
  } catch (cause) {
    throw new Error(cannotRead(source, cause), { cause });
  }
}

/**
 * Ask for source contents, retrying within the rate-limit policy's wait
 * budget. Null when GitHub says that they are not there.
 */
async function requestContents(
  repo: string,
  ref: string,
  path: string,
  token: string,
): Promise<Response | null> {
  const { url, headers } = sourceRequest(repo, ref, path, token);
  const source = sourceName(repo, ref, path);
  let waited = 0;
  for (let attempt = 0; ; attempt++) {
    const res = await reading(source, fetch(url, { headers }));
    const body = isBodyNeeded(res.status)
      ? await reading(source, res.text())
      : null;
    const step = nextStep(
      {
        status: res.status,
        statusText: res.statusText,
        retryAfter: res.headers.get("retry-after"),
        remaining: res.headers.get("x-ratelimit-remaining"),
        reset: res.headers.get("x-ratelimit-reset"),
        body,
      },
      { source, token, now: Date.now(), attempt, waited },
    );
    switch (step.kind) {
      case "found":
        return res;
      case "missing":
        return null;
      case "failed":
        throw new Error(step.error);
      case "retry":
        warning(step.warning);
        await sleep(step.delay);
        waited = step.waited;
    }
  }
}

/** Read a file of the source. */
export async function readSourceFile(
  repo: string,
  ref: string,
  path: string,
  token: string,
): Promise<ReadResult> {
  const res = await requestContents(repo, ref, path, token);
  if (res === null) return { kind: "absent" };
  return interpretContents(
    await reading(sourceName(repo, ref, path), res.json()),
  );
}

/**
 * Whether the token can read the repository at the ref, told by its root. A
 * file that is not there gets the same 404 as a repository that is not.
 */
export async function isSourceReadable(
  repo: string,
  ref: string,
  token: string,
): Promise<boolean> {
  return (await requestContents(repo, ref, "", token)) !== null;
}
