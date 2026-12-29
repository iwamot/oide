import { describe, expect, test } from "bun:test";
import { errorDetail } from "../src/error-detail.ts";

describe("errorDetail", () => {
  // As Node's fetch rejects: the reason is an Error in `cause`.
  const reasons = [
    [
      new Error("getaddrinfo ENOTFOUND api.github.com"),
      "ENOTFOUND api.github.com",
    ],
    [new Error("certificate has expired"), "certificate has expired"],
    [new Error("other side closed"), "other side closed"],
    [new Error("wrong version number:\n"), "wrong version number:"],
    [
      Object.assign(new AggregateError([], ""), { code: "ECONNREFUSED" }),
      "ECONNREFUSED",
    ],
  ] as const;

  test("tells what fetch says and the reason behind it, on one line", () => {
    for (const message of ["fetch failed", "terminated"]) {
      for (const [cause, reason] of reasons) {
        const detail = errorDetail(new TypeError(message, { cause }));
        expect(detail).toStartWith(`${message}: `);
        expect(detail).toEndWith(reason);
        expect(detail).not.toContain("\n");
      }
    }
  });

  test("is the message alone where there is no reason to add", () => {
    for (const message of [
      "The operation was aborted due to timeout",
      "Unexpected end of JSON input",
    ]) {
      for (const error of [
        new Error(message),
        new DOMException(message, "TimeoutError"),
        message,
      ]) {
        expect(errorDetail(error)).toBe(message);
      }
    }
  });
});
