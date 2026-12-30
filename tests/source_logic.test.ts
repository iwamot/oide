import { expect, test } from "bun:test";
import {
  formatError,
  type ParsedSource,
  type ParsedSources,
  parseSource,
  parseSources,
  parseTarget,
  unreadableSourceMessage,
} from "../src/source_logic.ts";

test.each<[input: string, want: ParsedSources]>([
  [
    "org/template@v1.0.0",
    {
      ok: true,
      sources: [{ repo: "org/template", ref: "v1.0.0", oidefile: null }],
    },
  ],
  [
    "\n  # renovate: datasource=github-tags depName=org/b\n  org/b@v2 .github/Oidefile#1\n\n#org/c@v3\norg/a@v1\n",
    {
      ok: true,
      sources: [
        { repo: "org/b", ref: "v2", oidefile: ".github/Oidefile#1" },
        { repo: "org/a", ref: "v1", oidefile: null },
      ],
    },
  ],
  [
    "org/a@v1\r\norg/a@v1\r\n",
    {
      ok: true,
      sources: [
        { repo: "org/a", ref: "v1", oidefile: null },
        { repo: "org/a", ref: "v1", oidefile: null },
      ],
    },
  ],
  // The first broken line is the one named.
  [
    "org/a@v1\n  org/b  \nbroken",
    {
      ok: false,
      error:
        "each source must be in 'org/repo@ref' or 'org/repo@ref Oidefile' format, got: org/b",
    },
  ],
  ["# only a note\n \n", { ok: false, error: "sources input is required" }],
  ["", { ok: false, error: "sources input is required" }],
])("parseSources(%j) is %j", (input, want) => {
  expect(parseSources(input)).toStrictEqual(want);
});

test.each<[line: string, want: ParsedSource]>([
  ["org/repo@v1", { ok: true, repo: "org/repo", ref: "v1", oidefile: null }],
  [
    " org/repo@v1\t .github/Oidefile.x ",
    { ok: true, repo: "org/repo", ref: "v1", oidefile: ".github/Oidefile.x" },
  ],
  ["org/repo@v1 @x", { ok: true, repo: "org/repo", ref: "v1", oidefile: "@x" }],
  [
    "org/repo@v1 Oidefile extra",
    {
      ok: false,
      error:
        "each source must be in 'org/repo@ref' or 'org/repo@ref Oidefile' format, got: org/repo@v1 Oidefile extra",
    },
  ],
  [
    "Oidefile org/repo@v1",
    {
      ok: false,
      error:
        "each source must be in 'org/repo@ref' or 'org/repo@ref Oidefile' format, got: Oidefile org/repo@v1",
    },
  ],
  [
    "",
    {
      ok: false,
      error:
        "each source must be in 'org/repo@ref' or 'org/repo@ref Oidefile' format, got: ",
    },
  ],
])("parseSource(%j) is %j", (line, want) => {
  expect(parseSource(line)).toStrictEqual(want);
});

test.each<[target: string, want: { repo: string; ref: string } | null]>([
  ["org/repo@v1.0.0", { repo: "org/repo", ref: "v1.0.0" }],
  ["Org-1/r.e_p-o@feat/x", { repo: "Org-1/r.e_p-o", ref: "feat/x" }],
  ["org/repo@a#b", { repo: "org/repo", ref: "a#b" }],
  // A tag may hold an @ too.
  ["org/repo@pkg@1.0.0", { repo: "org/repo", ref: "pkg@1.0.0" }],
  ["org/repo@@scope/pkg@1.0.0", { repo: "org/repo", ref: "@scope/pkg@1.0.0" }],
  ["org/repo@a@", { repo: "org/repo", ref: "a@" }],
  ["o/r@1", { repo: "o/r", ref: "1" }],
  ["org/sub/repo@v1", { repo: "org/sub/repo", ref: "v1" }],
  ["org/repo", null],
  ["org/repo@", null],
  ["org@v1", null],
  ["org@feat/x", null],
  ["org/@v1", null],
  ["/repo@v1", null],
  ["/sub/repo@v1", null],
  ["/@v1", null],
  ["@v1", null],
  ["@", null],
  ["", null],
])("parseTarget(%j) is %j", (target, want) => {
  expect(parseTarget(target)).toStrictEqual(want);
});

test.each<[line: string, want: { ok: false; error: string }]>([
  [
    "it's $& 日本",
    {
      ok: false,
      error:
        "each source must be in 'org/repo@ref' or 'org/repo@ref Oidefile' format, got: it's $& 日本",
    },
  ],
])("formatError(%j) is %j", (line, want) => {
  expect(formatError(line)).toStrictEqual(want);
});

test.each<[repo: string, ref: string, want: string]>([
  [
    "org/repo",
    "feat/x",
    "cannot read org/repo@feat/x: the repository or the ref does not exist, or the token has no access to it",
  ],
])("unreadableSourceMessage(%j, %j) is %j", (repo, ref, want) => {
  expect(unreadableSourceMessage(repo, ref)).toStrictEqual(want);
});
