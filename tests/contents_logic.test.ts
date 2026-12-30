import { expect, test } from "bun:test";
import {
  asFileContent,
  interpretContents,
  type ReadResult,
  type SkipKind,
  skipReason,
} from "../src/contents_logic.ts";

// The bodies are those that GitHub documents for its Contents API.
test.each<[data: unknown, want: ReadResult]>([
  [
    { type: "file", encoding: "base64", content: "aGVsbG8K", size: 6 },
    { kind: "file", content: Buffer.from("hello\n") },
  ],
  // GitHub breaks the text into lines.
  [
    { type: "file", encoding: "base64", content: "aGVs\nbG8K\n" },
    { kind: "file", content: Buffer.from("hello\n") },
  ],
  [
    { type: "file", encoding: "base64", content: "aGVs\r\nbG8K\r\n" },
    { kind: "file", content: Buffer.from("hello\n") },
  ],
  // Bytes that are no text stay as they are.
  [
    { type: "file", encoding: "base64", content: "AP/+gMMo" },
    { kind: "file", content: Buffer.from([0, 255, 254, 128, 195, 40]) },
  ],
  [
    { type: "file", encoding: "base64", content: "" },
    { kind: "file", content: Buffer.from("") },
  ],
  // A file between 1 and 100 MB.
  [
    { type: "file", encoding: "none", content: "", size: 2_000_000 },
    { kind: "too-large" },
  ],
  [
    { type: "symlink", target: "/path/to/symlink/target", size: 23 },
    { kind: "absent" },
  ],
  [
    { type: "symlink", encoding: "base64", content: "aGk=" },
    { kind: "absent" },
  ],
  [
    { type: "submodule", submodule_git_url: "git://example.com/x.git" },
    { kind: "absent" },
  ],
  // A directory is listed without the contents of what is in it.
  [[{ type: "file", size: 625, name: "octokit.rb" }], { kind: "absent" }],
  [[{ type: "file", encoding: "base64", content: "aGk=" }], { kind: "absent" }],
  [[], { kind: "absent" }],
  [{ type: "file" }, { kind: "absent" }],
  [{}, { kind: "absent" }],
  [null, { kind: "absent" }],
  ["file", { kind: "absent" }],
])("interpretContents(%j) is %j", (data, want) => {
  expect(interpretContents(data)).toStrictEqual(want);
});

test.each<
  [
    data: unknown,
    want: { type: string; encoding: string; content: string } | null,
  ]
>([
  [
    { type: "file", encoding: "base64", content: "aGk=", size: 2 },
    { type: "file", encoding: "base64", content: "aGk=" },
  ],
  [
    { type: "", encoding: "", content: "" },
    { type: "", encoding: "", content: "" },
  ],
  [{ encoding: "base64", content: "aGk=" }, null],
  [{ type: "file", content: "aGk=" }, null],
  [{ type: "file", encoding: "base64" }, null],
  [{ type: 1, encoding: "base64", content: "aGk=" }, null],
  [{ type: "file", encoding: null, content: "aGk=" }, null],
  [{ type: "file", encoding: "base64", content: ["aGk="] }, null],
  [[], null],
  [{}, null],
  [null, null],
  [undefined, null],
  ["file", null],
  [1, null],
])("asFileContent(%j) is %j", (data, want) => {
  expect(asFileContent(data)).toStrictEqual(want);
});

test.each<[entry: string, kind: SkipKind, want: string]>([
  ["../outside", "invalid", "invalid path, skipping: ../outside"],
  ["a b.md", "absent", "not in source tree, skipping: a b.md"],
  [
    "資料/設定.json",
    "too-large",
    "too large for the Contents API (>1MB), skipping: 資料/設定.json",
  ],
])("skipReason(%j, %j) is %j", (entry, kind, want) => {
  expect(skipReason(entry, kind)).toStrictEqual(want);
});
