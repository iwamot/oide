import { describe, expect, test } from "bun:test";
import { rateLimitDecision } from "../src/rate-limit.ts";

const NOW = 1_000_000;
const MINUTE = 60_000;

// Each Retry-After a response may carry, with the wait it asks for: null
// for none, as when the header is absent or cannot be read. A wait is at
// least a second.
const RETRY_AFTERS: [string | null, number | null][] = [
  [null, null],
  ["", null],
  ["invalid", null],
  ["0", 1000],
  ["0.0001", 1000],
  ["1.5", 1500],
  // Part of a millisecond is waited in full.
  ["1.0004", 1001],
  ["2", 2000],
  ["40", 40_000],
  [new Date(NOW + 2000).toUTCString(), 2000],
  [new Date(NOW - 1000).toUTCString(), 1000],
  [new Date(NOW + 61_000).toUTCString(), 61_000],
];
// Each X-RateLimit-Reset (seconds), with the wait until it: null when it is
// past or cannot be read.
const RESETS: [string | null, number | null][] = [
  [null, null],
  ["invalid", null],
  ["999", null],
  ["1000", null],
  ["1003", 3000],
  ["4600", 3_600_000],
];
const STATUSES = [200, 403, 404, 429, 500];
const REMAININGS = [null, "0", "1"];
const BODIES = [
  "",
  "Resource not accessible",
  '{"message":"secondary rate limit"}',
  "API RATE LIMIT exceeded",
];

describe("rateLimitDecision", () => {
  test("waits on a rate limit as long as the response asks, within a budget", () => {
    let count = 0;
    for (const status of STATUSES) {
      for (const [retryAfter, asked] of RETRY_AFTERS) {
        for (const remaining of REMAININGS) {
          for (const [reset, untilReset] of RESETS) {
            for (const body of BODIES) {
              const response = { status, retryAfter, remaining, reset, body };
              // A 429 is always a limit; a 403 is one when the response
              // says so, and is otherwise a permission error.
              const limited =
                status === 429 ||
                (status === 403 &&
                  (remaining === "0" ||
                    retryAfter !== null ||
                    body.toLowerCase().includes("rate limit")));
              // Retry-After first, then the reset of a spent hourly quota,
              // then a minute.
              const delay =
                asked ?? (remaining === "0" ? untilReset : null) ?? MINUTE;
              for (const attempt of [0, 1, 2, 3]) {
                for (const waited of [0, 20_000, 20_001, MINUTE]) {
                  // Two retries at most, and no more than a minute of waiting.
                  const kind =
                    attempt >= 2 || waited + delay > MINUTE ? "stop" : "retry";
                  expect(
                    rateLimitDecision(response, NOW, attempt, waited),
                  ).toEqual(limited ? { kind, delay } : { kind: "proceed" });
                  count++;
                }
              }
            }
          }
        }
      }
    }
    expect(count).toBeGreaterThan(10_000);
  });
});
