import { expect, test } from "bun:test";
import { isUnsafePath } from "../src/path-safety_logic.ts";

test.each<[entry: string, want: boolean]>([
  ["LICENSE", false],
  [".github/Oidefile", false],
  ["./LICENSE", false],
  ["a b/日本語", false],
  // Dots that are part of a name lead nowhere else.
  ["..suffix", false],
  ["a..b", false],
  ["trailing..", false],
  ["dir/..name/x", false],
  ["", false],
  ["/", true],
  ["/etc/passwd", true],
  ["..", true],
  ["../x", true],
  ["../../x", true],
  ["./../x", true],
  ["dir/..", true],
  ["dir/../x", true],
  ["dir/../../x", true],
])("isUnsafePath(%j) is %j", (entry, want) => {
  expect(isUnsafePath(entry)).toStrictEqual(want);
});
