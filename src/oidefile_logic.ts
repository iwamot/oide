import { join } from "node:path";
import { isUnsafePath } from "./path-safety_logic.ts";

/**
 * Where the Oidefile is looked for, in order: only the path a source named,
 * or the default locations when it named none. Root takes precedence over
 * `.github/`, following Renovate's config-file resolution order.
 */
export function oidefileCandidates(named: string | null): string[] {
  return named === null ? ["Oidefile", ".github/Oidefile"] : [named];
}

export type OidefileSearch =
  { ok: true; candidates: string[] } | { ok: false; error: string };

/** Where to look for a source's Oidefile, unless it named an unsafe path. */
export function oidefileSearch(named: string | null): OidefileSearch {
  return named !== null && isUnsafePath(named)
    ? { ok: false, error: `invalid Oidefile path: ${named}` }
    : { ok: true, candidates: oidefileCandidates(named) };
}

/** Tell every place in the workspace where the Oidefile was looked for. */
export function oidefileNotFoundMessage(
  workspace: string,
  candidates: string[],
): string {
  const places = candidates.map((candidate) => join(workspace, candidate));
  return `Oidefile not found at ${places.join(" or ")}`;
}

/** Parse an Oidefile into trimmed, non-empty path entries. */
export function parseOidefile(text: string): string[] {
  return text
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line.length > 0);
}
