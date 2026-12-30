import { expect, test } from "bun:test";
import {
  type Answer,
  isBodyNeeded,
  isRateLimited,
  type NextStep,
  nextStep,
  type Progress,
  plainStep,
  type RateLimitResponse,
  rateLimitDecision,
  rateLimitDelay,
  resetDelay,
  retryAfterDelay,
  retryMessage,
  stopMessage,
} from "../src/rate-limit_logic.ts";

// The headers and messages are those that GitHub documents for its limits.
const NOW = 1_700_000_000_000;
const OK: Answer = {
  status: 200,
  statusText: "OK",
  retryAfter: null,
  remaining: "4999",
  reset: "1700003600",
  body: null,
};
const DENIED: Answer = {
  ...OK,
  status: 403,
  statusText: "Forbidden",
  body: '{"message":"Resource not accessible by integration"}',
};
const SECONDARY: Answer = {
  ...DENIED,
  body: '{"message":"You have exceeded a secondary rate limit."}',
};
const SPENT: Answer = { ...DENIED, remaining: "0", reset: "1700000030" };
const ASKED: Answer = { ...DENIED, retryAfter: "20" };
const TOO_MANY: Answer = {
  ...OK,
  status: 429,
  statusText: "Too Many Requests",
};
const FIRST: Progress = {
  source: "org/repo@v1:LICENSE",
  token: "t",
  now: NOW,
  attempt: 0,
  waited: 0,
};

test.each<
  [
    response: RateLimitResponse,
    now: number,
    attempt: number,
    waited: number,
    want: ReturnType<typeof rateLimitDecision>,
  ]
>([
  [OK, NOW, 0, 0, { kind: "proceed" }],
  [DENIED, NOW, 0, 0, { kind: "proceed" }],
  [ASKED, NOW, 0, 0, { kind: "retry", delay: 20_000 }],
  [ASKED, NOW, 1, 40_000, { kind: "retry", delay: 20_000 }],
  // More than a minute of waiting in all.
  [ASKED, NOW, 1, 40_001, { kind: "stop", delay: 20_000 }],
  // A third retry.
  [ASKED, NOW, 2, 0, { kind: "stop", delay: 20_000 }],
  [TOO_MANY, NOW, 0, 0, { kind: "retry", delay: 60_000 }],
  [TOO_MANY, NOW, 1, 60_000, { kind: "stop", delay: 60_000 }],
])(
  "rateLimitDecision(%j, %d, %d, %d) is %j",
  (response, now, attempt, waited, want) => {
    expect(rateLimitDecision(response, now, attempt, waited)).toStrictEqual(
      want,
    );
  },
);

test.each<[response: RateLimitResponse, now: number, want: number | null]>([
  [OK, NOW, null],
  [DENIED, NOW, null],
  [{ ...OK, status: 404, remaining: "0" }, NOW, null],
  [ASKED, NOW, 20_000],
  // Retry-After comes before the reset of the quota.
  [{ ...SPENT, retryAfter: "5" }, NOW, 5000],
  [{ ...SPENT, retryAfter: "soon" }, NOW, 30_000],
  [SPENT, NOW, 30_000],
  [{ ...SPENT, reset: null }, NOW, 60_000],
  [SECONDARY, NOW, 60_000],
  [TOO_MANY, NOW, 60_000],
])("rateLimitDelay(%j, %d) is %j", (response, now, want) => {
  expect(rateLimitDelay(response, now)).toStrictEqual(want);
});

test.each<[response: RateLimitResponse, want: boolean]>([
  [TOO_MANY, true],
  [SPENT, true],
  [ASKED, true],
  [{ ...DENIED, retryAfter: "" }, true],
  [SECONDARY, true],
  [{ ...DENIED, body: "API RATE LIMIT exceeded for 192.0.2.1." }, true],
  [DENIED, false],
  [{ ...DENIED, body: null }, false],
  [OK, false],
  [{ ...SPENT, status: 200 }, false],
  [{ ...ASKED, status: 503 }, false],
])("isRateLimited(%j) is %j", (response, want) => {
  expect(isRateLimited(response)).toStrictEqual(want);
});

// HTTP has it as seconds or as a date, and NOW is 22:13:20.
test.each<[retryAfter: string | null, now: number, want: number | null]>([
  ["40", NOW, 40_000],
  ["1", NOW, 1000],
  ["0", NOW, 1000],
  ["1.5", NOW, 1500],
  ["1.0004", NOW, 1001],
  ["Tue, 14 Nov 2023 22:13:50 GMT", NOW, 30_000],
  ["Tue, 14 Nov 2023 22:13:20 GMT", NOW, 1000],
  ["Tue, 14 Nov 2023 21:00:00 GMT", NOW, 1000],
  ["soon", NOW, null],
  ["Infinity", NOW, null],
  ["1e308", NOW, null],
  [" ", NOW, null],
  ["", NOW, null],
  [null, NOW, null],
])("retryAfterDelay(%j, %d) is %j", (retryAfter, now, want) => {
  expect(retryAfterDelay(retryAfter, now)).toStrictEqual(want);
});

test.each<
  [
    remaining: string | null,
    reset: string | null,
    now: number,
    want: number | null,
  ]
>([
  ["0", "1700000030", NOW, 30_000],
  ["0", "1700003600", NOW, 3_600_000],
  ["0", "1700000000", NOW, null],
  ["0", "1699999999", NOW, null],
  ["0", "soon", NOW, null],
  ["0", "", NOW, null],
  ["0", null, NOW, null],
  ["1", "1700000030", NOW, null],
  [null, "1700000030", NOW, null],
])("resetDelay(%j, %j, %d) is %j", (remaining, reset, now, want) => {
  expect(resetDelay(remaining, reset, now)).toStrictEqual(want);
});

test.each<[source: string, delay: number, token: string, want: string]>([
  [
    "org/repo@v1:LICENSE",
    3_600_000,
    "t",
    "GitHub API rate limited for org/repo@v1:LICENSE; retry after 3600s",
  ],
  // Part of a second is waited in full.
  [
    "org/repo@v1:a b.md",
    1001,
    "",
    "GitHub API rate limited for org/repo@v1:a b.md; retry after 2s; pass the token input to use the authenticated quota",
  ],
])("stopMessage(%j, %d, %j) is %j", (source, delay, token, want) => {
  expect(stopMessage(source, delay, token)).toStrictEqual(want);
});

test.each<[delay: number, want: string]>([
  [1000, "GitHub API rate limited; retrying in 1s"],
  [1001, "GitHub API rate limited; retrying in 2s"],
  [60_000, "GitHub API rate limited; retrying in 60s"],
])("retryMessage(%d) is %j", (delay, want) => {
  expect(retryMessage(delay)).toStrictEqual(want);
});

test.each<[status: number, want: boolean]>([
  [403, true],
  [429, false],
  [404, false],
  [200, false],
])("isBodyNeeded(%d) is %j", (status, want) => {
  expect(isBodyNeeded(status)).toStrictEqual(want);
});

test.each<[answer: Answer, progress: Progress, want: NextStep]>([
  [OK, FIRST, { kind: "found" }],
  [{ ...OK, status: 404, statusText: "Not Found" }, FIRST, { kind: "missing" }],
  [
    DENIED,
    FIRST,
    {
      kind: "failed",
      error: "GitHub API 403 Forbidden for org/repo@v1:LICENSE",
    },
  ],
  [
    ASKED,
    { ...FIRST, attempt: 1, waited: 5000 },
    {
      kind: "retry",
      delay: 20_000,
      warning: "GitHub API rate limited; retrying in 20s",
      waited: 25_000,
    },
  ],
  [
    ASKED,
    { ...FIRST, attempt: 2, token: "" },
    {
      kind: "failed",
      error:
        "GitHub API rate limited for org/repo@v1:LICENSE; retry after 20s; pass the token input to use the authenticated quota",
    },
  ],
])("nextStep(%j, %j) is %j", (answer, progress, want) => {
  expect(nextStep(answer, progress)).toStrictEqual(want);
});

test.each<[status: number, statusText: string, source: string, want: NextStep]>(
  [
    [200, "OK", "org/repo@v1:a", { kind: "found" }],
    [299, "", "org/repo@v1:a", { kind: "found" }],
    [404, "Not Found", "org/repo@v1:a", { kind: "missing" }],
    [
      304,
      "Not Modified",
      "org/repo@v1:a",
      {
        kind: "failed",
        error: "GitHub API 304 Not Modified for org/repo@v1:a",
      },
    ],
    [
      401,
      "",
      "org/repo@v1:a",
      {
        kind: "failed",
        error: "GitHub API 401 for org/repo@v1:a",
      },
    ],
    [
      502,
      "Bad Gateway",
      "org/repo@v1:a",
      { kind: "failed", error: "GitHub API 502 Bad Gateway for org/repo@v1:a" },
    ],
  ],
)("plainStep(%d, %j, %j) is %j", (status, statusText, source, want) => {
  expect(plainStep(status, statusText, source)).toStrictEqual(want);
});
