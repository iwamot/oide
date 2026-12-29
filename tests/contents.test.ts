import { describe, expect, test } from "bun:test";
import {
  asFileContent,
  interpretContents,
  skipReason,
} from "../src/contents.ts";

describe("interpretContents", () => {
  test("restores every byte regardless of base64 line wrapping without changing the response", () => {
    const payloads = [
      Buffer.from("hello\n"),
      ...[0, 1, 2, 3, 4, 7, 255, 256, 1024].map((length) =>
        Buffer.from(
          Uint8Array.from({ length }, (_, i) => (i * 73 + length) % 256),
        ),
      ),
    ];
    for (const bytes of payloads) {
      const encoded = bytes.toString("base64");
      for (const content of [
        encoded,
        encoded.replace(/.{4}/g, "$&\n"),
        encoded.replace(/.{76}/g, "$&\n"),
        encoded.replace(/.{76}/g, "$&\r\n"),
      ]) {
        const body = {
          type: "file",
          encoding: "base64",
          content,
          size: bytes.length,
          sha: "0".repeat(40),
        };
        const before = structuredClone(body);
        expect(interpretContents(body)).toEqual({
          kind: "file",
          content: bytes,
        });
        expect(body).toEqual(before);
      }
    }
  });

  test("tells files it can read from ones too large, and everything else as absent", () => {
    // Each field as a value of the right type, a wrong type, or left out.
    const types = ["file", "dir", "symlink", "submodule", "", 1, null];
    const encodings = ["base64", "none", "", 2, null];
    const contents = ["aGk=", "", 3, null];
    const absentField = Symbol("absent");
    for (const type of [...types, absentField]) {
      for (const encoding of [...encodings, absentField]) {
        for (const content of [...contents, absentField]) {
          const body = Object.fromEntries(
            Object.entries({ type, encoding, content, size: 2 }).filter(
              ([, value]) => value !== absentField,
            ),
          );
          const complete =
            type === "file" &&
            typeof encoding === "string" &&
            typeof content === "string";
          const kind = !complete
            ? "absent"
            : encoding === "base64"
              ? "file"
              : "too-large";
          expect(interpretContents(body).kind).toBe(kind);
          // A directory listing holds entries like these, and is no file.
          for (const listing of [[body], [body, body]]) {
            expect(interpretContents(listing)).toEqual({ kind: "absent" });
          }
        }
      }
    }
    for (const body of [null, undefined, [], "file", 1, true, {}]) {
      expect(interpretContents(body)).toEqual({ kind: "absent" });
    }
  });
});

describe("asFileContent", () => {
  test("gives the three fields of a body where each is a string, and nothing else", () => {
    const absentField = Symbol("absent");
    const fields = ["", "file", "aGk=", 1, null, [], absentField];
    for (const type of fields) {
      for (const encoding of fields) {
        for (const content of fields) {
          const given = Object.entries({ type, encoding, content }).filter(
            ([, value]) => value !== absentField,
          );
          const body = { ...Object.fromEntries(given), size: 2, sha: "0" };
          const complete =
            given.length === 3 &&
            given.every(([, value]) => typeof value === "string");
          expect<unknown>(asFileContent(body)).toEqual(
            complete ? { type, encoding, content } : null,
          );
        }
      }
    }
    for (const body of [null, undefined, "file", 1, true, [], {}]) {
      expect(asFileContent(body)).toBeNull();
    }
  });
});

describe("skipReason", () => {
  test("names the file and tells the reasons apart, the size limit only for a large file", () => {
    for (const entry of [
      "LICENSE",
      "dir/space name.txt",
      "../outside",
      "資料/設定.json",
    ]) {
      const invalid = skipReason(entry, "invalid");
      const absent = skipReason(entry, "absent");
      const tooLarge = skipReason(entry, "too-large");
      const all = [invalid, absent, tooLarge];
      expect(new Set(all).size).toBe(all.length);
      for (const reason of all) {
        expect(reason).toContain("skipping");
        expect(reason).toEndWith(entry);
        expect(reason.includes("1MB")).toBe(reason === tooLarge);
      }
    }
  });
});
