import { posix } from "node:path";
import { isUnsafePath } from "./path-safety.ts";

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
