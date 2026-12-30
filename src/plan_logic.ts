import { posix } from "node:path";
import type { SkipKind } from "./contents_logic.ts";
import { isUnsafePath } from "./path-safety_logic.ts";

/** The directory to pull into: the runner's, or the current one without one. */
export function workspaceDir(
  githubWorkspace: string | undefined,
  currentDir: string,
): string {
  return githubWorkspace ?? currentDir;
}

/**
 * Self-skip when the workflow runs in the source repo itself (e.g. because
 * the workflow file was distributed via Template Repository). GitHub takes a
 * repository's name in any case, so the two are compared without it. Skipped
 * when GITHUB_REPOSITORY is unset (local invocation).
 */
export function shouldSelfSkip(
  githubRepository: string | undefined,
  sourceRepo: string,
): boolean {
  return (
    Boolean(githubRepository) &&
    githubRepository?.toLowerCase() === sourceRepo.toLowerCase()
  );
}

/**
 * Whether an entry is the Oidefile itself. Either path may be written with a
 * leading `./`, so they are compared by the file they lead to. An entry that
 * is refused as unsafe is never the Oidefile, even if it leads back to it.
 */
export function isSelfEntry(entry: string, oidefilePath: string): boolean {
  return (
    !isUnsafePath(entry) &&
    posix.normalize(entry) === posix.normalize(oidefilePath)
  );
}

/** Whether the Oidefile lists its own discovered path. */
export function isSelfListed(entries: string[], oidefilePath: string): boolean {
  return entries.some((entry) => isSelfEntry(entry, oidefilePath));
}

/** What became of a listed file: pulled, or why it was skipped. */
export type PullKind = "file" | SkipKind;

export type PullPlan = {
  /** What became of the entries that are dealt with already. */
  kinds: PullKind[];
  /** The entries still to pull, in order. */
  entries: string[];
};

/**
 * What to pull, given the entries of the consumer's Oidefile and those of the
 * source's own, which replace them. The latter is null when it was not pulled;
 * when it was, the Oidefile itself is done.
 */
export function planPull(
  listed: string[],
  pulledList: string[] | null,
  oidefilePath: string,
): PullPlan {
  return pulledList === null
    ? { kinds: [], entries: [...listed] }
    : {
        kinds: ["file"],
        entries: pulledList.filter(
          (entry) => !isSelfEntry(entry, oidefilePath),
        ),
      };
}

export type PullCounts = { pulled: number; skipped: number };

export function countPulls(kinds: PullKind[]): PullCounts {
  const pulled = kinds.filter((kind) => kind === "file").length;
  return { pulled, skipped: kinds.length - pulled };
}

/**
 * Whether every listed file was skipped, so that the source itself may be
 * unreadable. A pulled file has shown that it is there.
 */
export function isNothingPulled({ pulled, skipped }: PullCounts): boolean {
  return pulled === 0 && skipped > 0;
}

export function selfSkipMessage(repo: string): string {
  return `source equals github.repository (${repo}); self-skip`;
}

export function fetchingMessage(
  repo: string,
  ref: string,
  oidefilePath: string,
): string {
  return `Fetching ${repo} @ ${ref} (${oidefilePath}) ...`;
}

export function pulledMessage(entry: string): string {
  return `  pulled: ${entry}`;
}

export function doneMessage({ pulled, skipped }: PullCounts): string {
  return `Done. pulled=${pulled}, skipped=${skipped}`;
}
