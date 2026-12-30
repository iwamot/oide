import { expect, test } from "bun:test";
import {
  type OidefileSearch,
  oidefileCandidates,
  oidefileNotFoundMessage,
  oidefileSearch,
  parseOidefile,
} from "../src/oidefile_logic.ts";

test.each<[named: string | null, want: string[]]>([
  [null, ["Oidefile", ".github/Oidefile"]],
  ["Oidefile", ["Oidefile"]],
  [".github/Oidefile.other", [".github/Oidefile.other"]],
])("oidefileCandidates(%j) is %j", (named, want) => {
  expect(oidefileCandidates(named)).toStrictEqual(want);
});

test.each<[named: string | null, want: OidefileSearch]>([
  [null, { ok: true, candidates: ["Oidefile", ".github/Oidefile"] }],
  ["./Oidefile", { ok: true, candidates: ["./Oidefile"] }],
  ["..oide", { ok: true, candidates: ["..oide"] }],
  [
    "/etc/Oidefile",
    { ok: false, error: "invalid Oidefile path: /etc/Oidefile" },
  ],
  ["../Oidefile", { ok: false, error: "invalid Oidefile path: ../Oidefile" }],
])("oidefileSearch(%j) is %j", (named, want) => {
  expect(oidefileSearch(named)).toStrictEqual(want);
});

test.each<[workspace: string, candidates: string[], want: string]>([
  [
    "/work",
    ["Oidefile", ".github/Oidefile"],
    "Oidefile not found at /work/Oidefile or /work/.github/Oidefile",
  ],
  [
    "/home/runner/work/a/a/",
    ["dir/Oidefile.x"],
    "Oidefile not found at /home/runner/work/a/a/dir/Oidefile.x",
  ],
])("oidefileNotFoundMessage(%j, %j) is %j", (workspace, candidates, want) => {
  expect(oidefileNotFoundMessage(workspace, candidates)).toStrictEqual(want);
});

test.each<[text: string, want: string[]]>([
  ["LICENSE\nSECURITY.md\n", ["LICENSE", "SECURITY.md"]],
  ["LICENSE\r\nSECURITY.md", ["LICENSE", "SECURITY.md"]],
  ["b\na\nb\n", ["b", "a", "b"]],
  ["\n \t\n  a b.md\t\n\n./c\n", ["a b.md", "./c"]],
  ["資料/設定.json", ["資料/設定.json"]],
  ["#filename\n", ["#filename"]],
  // An editor may write a byte order mark first.
  ["\uFEFFLICENSE\n", ["LICENSE"]],
  ["\n\n", []],
  ["", []],
])("parseOidefile(%j) is %j", (text, want) => {
  expect(parseOidefile(text)).toStrictEqual(want);
});
