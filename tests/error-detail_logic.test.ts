import { expect, test } from "bun:test";
import {
  cannotRead,
  errorDetail,
  errorText,
} from "../src/error-detail_logic.ts";

test.each<[thrown: unknown, want: string]>([
  [new Error("fetch failed"), "fetch failed"],
  [new TypeError("a\nb", { cause: new Error("inner") }), "a\nb"],
  [new DOMException("timed out", "TimeoutError"), "timed out"],
  [new Error(""), ""],
  ["thrown text", "thrown text"],
  [undefined, "undefined"],
  [null, "null"],
  [Symbol("s"), "Symbol(s)"],
  [{}, "[object Object]"],
  [Object.create(null), "unknown error"],
  [{ toString: null, valueOf: null }, "unknown error"],
])("errorText(%p) is %j", (thrown, want) => {
  expect(errorText(thrown)).toStrictEqual(want);
});

// As Node's fetch rejects: the reason is an Error in `cause`.
test.each<[error: unknown, want: string]>([
  [
    new TypeError("fetch failed", {
      cause: new Error("getaddrinfo ENOTFOUND api.github.com"),
    }),
    "fetch failed: getaddrinfo ENOTFOUND api.github.com",
  ],
  [
    new TypeError("terminated", { cause: new Error("other side closed") }),
    "terminated: other side closed",
  ],
  [
    new TypeError("fetch failed", {
      cause: new Error("wrong version number:\n"),
    }),
    "fetch failed: wrong version number:",
  ],
  // Every address of the host refused.
  [
    new TypeError("fetch failed", {
      cause: Object.assign(new AggregateError([], ""), {
        code: "ECONNREFUSED",
      }),
    }),
    "fetch failed: ECONNREFUSED",
  ],
  [
    new TypeError("fetch failed", {
      cause: Object.assign(new Error("connect ETIMEDOUT"), {
        code: "ETIMEDOUT",
      }),
    }),
    "fetch failed: connect ETIMEDOUT",
  ],
  [new TypeError("fetch failed", { cause: new Error("") }), "fetch failed: "],
  [
    new TypeError("fetch failed", {
      cause: Object.assign(new Error(""), { code: Object.create(null) }),
    }),
    "fetch failed: unknown error",
  ],
  [new Error("a", { cause: "text" }), "a"],
  [new Error("Unexpected end of JSON input"), "Unexpected end of JSON input"],
  ["thrown text", "thrown text"],
])("errorDetail(%p) is %j", (error, want) => {
  expect(errorDetail(error)).toStrictEqual(want);
});

test.each<[what: string, error: unknown, want: string]>([
  [
    "/work/Oidefile",
    new Error("EISDIR: illegal operation on a directory, read"),
    "cannot read /work/Oidefile: EISDIR: illegal operation on a directory, read",
  ],
  [
    "org/repo@v1:a b.md",
    new TypeError("fetch failed", { cause: new Error("ENOTFOUND") }),
    "cannot read org/repo@v1:a b.md: fetch failed: ENOTFOUND",
  ],
])("cannotRead(%j, %p) is %j", (what, error, want) => {
  expect(cannotRead(what, error)).toStrictEqual(want);
});
