import { expect, test } from "bun:test";
import {
  countPulls,
  doneMessage,
  fetchingMessage,
  isNothingPulled,
  isSelfEntry,
  isSelfListed,
  type PullCounts,
  type PullKind,
  type PullPlan,
  planPull,
  pulledMessage,
  selfSkipMessage,
  shouldSelfSkip,
  workspaceDir,
} from "../src/plan_logic.ts";

test.each<
  [githubWorkspace: string | undefined, currentDir: string, want: string]
>([
  ["/work", "/home/me/repo", "/work"],
  [undefined, "/home/me/repo", "/home/me/repo"],
  ["", "/home/me/repo", ""],
])("workspaceDir(%j, %j) is %j", (githubWorkspace, currentDir, want) => {
  expect(workspaceDir(githubWorkspace, currentDir)).toStrictEqual(want);
});

test.each<
  [githubRepository: string | undefined, sourceRepo: string, want: boolean]
>([
  ["org/template", "org/template", true],
  // GitHub takes the names in any case.
  ["Org/Template", "org/template", true],
  ["org/template", "ORG/TEMPLATE", true],
  ["org/consumer", "org/template", false],
  ["other/template", "org/template", false],
  ["org/template-2", "org/template", false],
  ["my-org/template", "org/template", false],
  [undefined, "org/template", false],
  ["", "", false],
])("shouldSelfSkip(%j, %j) is %j", (githubRepository, sourceRepo, want) => {
  expect(shouldSelfSkip(githubRepository, sourceRepo)).toStrictEqual(want);
});

test.each<[entry: string, oidefilePath: string, want: boolean]>([
  ["Oidefile", "Oidefile", true],
  ["./Oidefile", "Oidefile", true],
  ["Oidefile", "./Oidefile", true],
  [".//Oidefile", "Oidefile", true],
  [".github/./Oidefile", ".github//Oidefile", true],
  [".github/Oidefile", "Oidefile", false],
  ["github/Oidefile", ".github/Oidefile", false],
  [".Oidefile", "Oidefile", false],
  ["Oidefile.other", "Oidefile", false],
  ["oidefile", "Oidefile", false],
  // Refused as unsafe, though each leads back to it.
  ["dir/../Oidefile", "Oidefile", false],
  ["/Oidefile", "/Oidefile", false],
  ["", "Oidefile", false],
])("isSelfEntry(%j, %j) is %j", (entry, oidefilePath, want) => {
  expect(isSelfEntry(entry, oidefilePath)).toStrictEqual(want);
});

test.each<[entries: string[], oidefilePath: string, want: boolean]>([
  [["Oidefile", "LICENSE"], "Oidefile", true],
  [["LICENSE", "./Oidefile"], "Oidefile", true],
  [["LICENSE", ".github/Oidefile"], "Oidefile", false],
  [[], "Oidefile", false],
])("isSelfListed(%j, %j) is %j", (entries, oidefilePath, want) => {
  expect(isSelfListed(entries, oidefilePath)).toStrictEqual(want);
});

test.each<
  [
    listed: string[],
    pulledList: string[] | null,
    oidefilePath: string,
    want: PullPlan,
  ]
>([
  [
    ["Oidefile", "LICENSE"],
    null,
    "Oidefile",
    { kinds: [], entries: ["Oidefile", "LICENSE"] },
  ],
  // The source's list replaces the consumer's.
  [
    ["Oidefile", "removed"],
    ["b", "./Oidefile", "a", "b", "../out"],
    "Oidefile",
    { kinds: ["file"], entries: ["b", "a", "b", "../out"] },
  ],
  [["Oidefile"], [], "Oidefile", { kinds: ["file"], entries: [] }],
  [[], null, "Oidefile", { kinds: [], entries: [] }],
])("planPull(%j, %j, %j) is %j", (listed, pulledList, oidefilePath, want) => {
  expect(planPull(listed, pulledList, oidefilePath)).toStrictEqual(want);
});

test.each<[kinds: PullKind[], want: PullCounts]>([
  [["file", "absent", "file"], { pulled: 2, skipped: 1 }],
  [["invalid", "absent", "too-large"], { pulled: 0, skipped: 3 }],
  [["file"], { pulled: 1, skipped: 0 }],
  [[], { pulled: 0, skipped: 0 }],
])("countPulls(%j) is %j", (kinds, want) => {
  expect(countPulls(kinds)).toStrictEqual(want);
});

test.each<[counts: PullCounts, want: boolean]>([
  [{ pulled: 0, skipped: 1 }, true],
  [{ pulled: 1, skipped: 1 }, false],
  [{ pulled: 1, skipped: 0 }, false],
  // A source of which nothing is asked is not in doubt.
  [{ pulled: 0, skipped: 0 }, false],
])("isNothingPulled(%j) is %j", (counts, want) => {
  expect(isNothingPulled(counts)).toStrictEqual(want);
});

test.each<[repo: string, want: string]>([
  ["org/repo", "source equals github.repository (org/repo); self-skip"],
])("selfSkipMessage(%j) is %j", (repo, want) => {
  expect(selfSkipMessage(repo)).toStrictEqual(want);
});

test.each<[repo: string, ref: string, oidefilePath: string, want: string]>([
  [
    "org/repo",
    "feat/x",
    ".github/Oidefile",
    "Fetching org/repo @ feat/x (.github/Oidefile) ...",
  ],
])("fetchingMessage(%j, %j, %j) is %j", (repo, ref, oidefilePath, want) => {
  expect(fetchingMessage(repo, ref, oidefilePath)).toStrictEqual(want);
});

test.each<[entry: string, want: string]>([
  ["a b/日本語.md", "  pulled: a b/日本語.md"],
])("pulledMessage(%j) is %j", (entry, want) => {
  expect(pulledMessage(entry)).toStrictEqual(want);
});

test.each<[counts: PullCounts, want: string]>([
  [{ pulled: 12, skipped: 3 }, "Done. pulled=12, skipped=3"],
])("doneMessage(%j) is %j", (counts, want) => {
  expect(doneMessage(counts)).toStrictEqual(want);
});
