import { describe, expect, test } from "bun:test";
import {
  rateLimitDecision,
  rateLimitDelay,
  stopMessage,
} from "../src/rate-limit.ts";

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

// Every response there is of these, with the wait it asks for: null for one
// that is no rate limit.
function* responses() {
  for (const status of STATUSES) {
    for (const [retryAfter, asked] of RETRY_AFTERS) {
      for (const remaining of REMAININGS) {
        for (const [reset, untilReset] of RESETS) {
          for (const body of BODIES) {
            // A 429 is always a limit; a 403 is one when the response says
            // so, and is otherwise a permission error.
            const limited =
              status === 429 ||
              (status === 403 &&
                (remaining === "0" ||
                  retryAfter !== null ||
                  body.toLowerCase().includes("rate limit")));
            // Retry-After first, then the reset of a spent hourly quota,
            // then a minute.
            const wait =
              asked ?? (remaining === "0" ? untilReset : null) ?? MINUTE;
            yield {
              response: { status, retryAfter, remaining, reset, body },
              delay: limited ? wait : null,
            };
          }
        }
      }
    }
  }
}

describe("rateLimitDelay", () => {
  test("is the wait a rate limit asks for, and none for any other response", () => {
    let count = 0;
    for (const { response, delay } of responses()) {
      expect(rateLimitDelay(response, NOW)).toBe(delay);
      count++;
    }
    expect(count).toBeGreaterThan(1000);
  });
});

describe("rateLimitDecision", () => {
  test("waits on a rate limit as long as the response asks, within a budget", () => {
    let count = 0;
    for (const { response, delay } of responses()) {
      for (const attempt of [0, 1, 2, 3]) {
        for (const waited of [0, 20_000, 20_001, MINUTE]) {
          const found = rateLimitDecision(response, NOW, attempt, waited);
          count++;
          if (delay === null) {
            expect(found).toEqual({ kind: "proceed" });
            continue;
          }
          // Two retries at most, and no more than a minute of waiting.
          const kind =
            attempt >= 2 || waited + delay > MINUTE ? "stop" : "retry";
          expect(found).toEqual({ kind, delay });
        }
      }
    }
    expect(count).toBeGreaterThan(10_000);
  });
});

describe("stopMessage", () => {
  test("names what was read, suggests a wait that is long enough, and a token only without one", () => {
    // Each wait in milliseconds, with the whole seconds that cover it.
    const waits: [number, number][] = [
      [1000, 1],
      [1001, 2],
      [59_999, 60],
      [60_000, 60],
      [3_600_000, 3600],
    ];
    for (const source of ["org/repo@v1.0.0:LICENSE", "o/r@feat/x:a b.md"])
      for (const [delay, seconds] of waits)
        for (const hasToken of [true, false]) {
          const message = stopMessage(source, delay, hasToken);
          expect(message).toContain(source);
          expect(message).toMatch(new RegExp(`\\b${seconds}s`));
          expect(message.includes("token")).toBe(!hasToken);
        }
  });
});
