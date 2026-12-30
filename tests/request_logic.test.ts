import { expect, test } from "bun:test";
import {
  type ContentsRequest,
  encodeComponent,
  encodePath,
  sourceName,
  sourceRequest,
} from "../src/request_logic.ts";

test.each<[text: string, want: string]>([
  ["README.md", "README.md"],
  ["a b", "a%20b"],
  ["a/b", "a%2Fb"],
  ["a+b", "a%2Bb"],
  ["q?x=1&ref=y", "q%3Fx%3D1%26ref%3Dy"],
  ["#h", "%23h"],
  ["100%", "100%25"],
  ["@scope", "%40scope"],
  ["日", "%E6%97%A5"],
  ["😀", "%F0%9F%98%80"],
  // Half of a surrogate pair becomes U+FFFD.
  ["a\ud83db", "a%EF%BF%BDb"],
  ["\ude00", "%EF%BF%BD"],
  ["", ""],
])("encodeComponent(%j) is %j", (text, want) => {
  expect(encodeComponent(text)).toStrictEqual(want);
});

test.each<[path: string, want: string]>([
  ["docs/a b.md", "docs/a%20b.md"],
  ["q?/#x/100%", "q%3F/%23x/100%25"],
  ["dir/", "dir/"],
  ["LICENSE", "LICENSE"],
  ["", ""],
])("encodePath(%j) is %j", (path, want) => {
  expect(encodePath(path)).toStrictEqual(want);
});

test.each<
  [
    repo: string,
    ref: string,
    path: string,
    token: string,
    want: ContentsRequest,
  ]
>([
  [
    "Org-1/r.e_p-o",
    "feat/a+b",
    ".github/a b.md",
    "",
    {
      url: "https://api.github.com/repos/Org-1/r.e_p-o/contents/.github/a%20b.md?ref=feat%2Fa%2Bb",
      headers: {
        Accept: "application/vnd.github+json",
        "X-GitHub-Api-Version": "2022-11-28",
        "User-Agent": "iwamot/oide",
      },
    },
  ],
  [
    "org/repo?x#y",
    "tag&ref=other#z",
    "",
    "t0",
    {
      url: "https://api.github.com/repos/org/repo%3Fx%23y/contents/?ref=tag%26ref%3Dother%23z",
      headers: {
        Accept: "application/vnd.github+json",
        "X-GitHub-Api-Version": "2022-11-28",
        "User-Agent": "iwamot/oide",
        Authorization: "Bearer t0",
      },
    },
  ],
])("sourceRequest(%j, %j, %j, %j) is %j", (repo, ref, path, token, want) => {
  expect(sourceRequest(repo, ref, path, token)).toStrictEqual(want);
});

test.each<[repo: string, ref: string, path: string, want: string]>([
  ["org/repo", "v1.0.0", "docs/日本語.md", "org/repo@v1.0.0:docs/日本語.md"],
  ["org/repo", "main", "", "org/repo@main:"],
])("sourceName(%j, %j, %j) is %j", (repo, ref, path, want) => {
  expect(sourceName(repo, ref, path)).toStrictEqual(want);
});
