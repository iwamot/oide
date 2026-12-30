import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { getInput, info, notice, setFailed, warning } from "./actions.ts";
import { skipReason } from "./contents_logic.ts";
import { cannotRead, errorText } from "./error-detail_logic.ts";
import { isSourceReadable, readSourceFile } from "./github.ts";
import {
  oidefileNotFoundMessage,
  oidefileSearch,
  parseOidefile,
} from "./oidefile_logic.ts";
import { isUnsafePath } from "./path-safety_logic.ts";
import {
  countPulls,
  doneMessage,
  fetchingMessage,
  isNothingPulled,
  isSelfListed,
  type PullKind,
  planPull,
  pulledMessage,
  selfSkipMessage,
  shouldSelfSkip,
  workspaceDir,
} from "./plan_logic.ts";
import {
  parseSources,
  type Source,
  unreadableSourceMessage,
} from "./source_logic.ts";

async function main(): Promise<void> {
  const parsed = parseSources(getInput("sources"));
  if (!parsed.ok) {
    throw new Error(parsed.error);
  }

  const workspace = workspaceDir(process.env.GITHUB_WORKSPACE, process.cwd());
  const token = getInput("token");

  const kinds: PullKind[][] = [];
  for (const source of parsed.sources) {
    kinds.push(await pullSource(source, workspace, token));
  }
  info(doneMessage(countPulls(kinds.flat())));
}

/** What became of each file the source's Oidefile lists. */
async function pullSource(
  source: Source,
  workspace: string,
  token: string,
): Promise<PullKind[]> {
  const { repo, ref } = source;
  if (shouldSelfSkip(process.env.GITHUB_REPOSITORY, repo)) {
    notice(selfSkipMessage(repo));
    return [];
  }

  const oidefile = findOidefile(workspace, source.oidefile);
  const listed = readOidefile(join(workspace, oidefile));
  info(fetchingMessage(repo, ref, oidefile));

  // Self-listing: pull source's Oidefile first and re-read for an
  // authoritative list, so file additions on the source side propagate in a
  // single run. The self entry is the path this source's Oidefile was read
  // from, so source must keep its own at that same path for this to fire.
  const pulledList = isSelfListed(listed, oidefile)
    ? await pullOidefile(source, workspace, token, oidefile)
    : null;

  const plan = planPull(listed, pulledList, oidefile);
  const kinds = [...plan.kinds];
  for (const entry of plan.entries) {
    kinds.push(await pullEntry(source, workspace, token, entry));
  }

  if (isNothingPulled(countPulls(kinds))) {
    await requireReadable(source, token);
  }
  return kinds;
}

async function requireReadable(
  { repo, ref }: Source,
  token: string,
): Promise<void> {
  if (!(await isSourceReadable(repo, ref, token))) {
    throw new Error(unreadableSourceMessage(repo, ref));
  }
}

/** The entries of the source's own Oidefile, or null when it has none. */
async function pullOidefile(
  { repo, ref }: Source,
  workspace: string,
  token: string,
  oidefile: string,
): Promise<string[] | null> {
  const result = await readSourceFile(repo, ref, oidefile, token);
  if (result.kind !== "file") {
    return null;
  }
  writeWorkspaceFile(workspace, oidefile, result.content);
  info(pulledMessage(oidefile));
  return parseOidefile(result.content.toString("utf8"));
}

async function pullEntry(
  { repo, ref }: Source,
  workspace: string,
  token: string,
  entry: string,
): Promise<PullKind> {
  // An invalid path is never requested.
  if (isUnsafePath(entry)) {
    warning(skipReason(entry, "invalid"));
    return "invalid";
  }
  const result = await readSourceFile(repo, ref, entry, token);
  if (result.kind !== "file") {
    warning(skipReason(entry, result.kind));
    return result.kind;
  }
  writeWorkspaceFile(workspace, entry, result.content);
  info(pulledMessage(entry));
  return result.kind;
}

/**
 * Locate the Oidefile for one source: the path it named, or the first
 * candidate present when it named none.
 */
function findOidefile(workspace: string, named: string | null): string {
  const search = oidefileSearch(named);
  if (!search.ok) {
    throw new Error(search.error);
  }
  for (const candidate of search.candidates) {
    if (existsSync(join(workspace, candidate))) {
      return candidate;
    }
  }
  throw new Error(oidefileNotFoundMessage(workspace, search.candidates));
}

function readOidefile(path: string): string[] {
  try {
    return parseOidefile(readFileSync(path, "utf8"));
  } catch (cause) {
    throw new Error(cannotRead(path, cause), { cause });
  }
}

function writeWorkspaceFile(
  workspace: string,
  rel: string,
  content: Buffer,
): void {
  const dest = join(workspace, rel);
  mkdirSync(dirname(dest), { recursive: true });
  writeFileSync(dest, content);
}

main().catch((err: unknown) => {
  setFailed(errorText(err));
});
