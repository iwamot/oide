/** One source repo, and the Oidefile to read for it. */
export type Source = { repo: string; ref: string; oidefile: string | null };

export type ParsedSource =
  ({ ok: true } & Source) | { ok: false; error: string };

export type ParsedSources =
  { ok: true; sources: Source[] } | { ok: false; error: string };

/**
 * Parse the `sources` input into one entry per line, in the order given.
 *
 * Each line names a source, optionally followed by the Oidefile to read
 * for it. Pairing the two is what lets a repo pull from several sources:
 * a list per source keeps them from claiming the same paths, so no
 * precedence between sources has to be defined.
 *
 * A line starting with `#` is ignored. Callers write this input as a YAML
 * block scalar, where a `#` line is content rather than a comment, so it
 * is the only place a per-source note — a Renovate annotation, say — can
 * sit next to the pin it belongs to.
 */
export function parseSources(input: string): ParsedSources {
  const lines = input
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line.length > 0 && !line.startsWith("#"));
  if (lines.length === 0) {
    return { ok: false, error: "sources input is required" };
  }

  const sources: Source[] = [];
  for (const line of lines) {
    const parsed = parseSource(line);
    if (!parsed.ok) {
      return parsed;
    }
    const { repo, ref, oidefile } = parsed;
    sources.push({ repo, ref, oidefile });
  }
  return { ok: true, sources };
}

/** Parse one `sources` line (`org/repo@ref` or `org/repo@ref Oidefile`). */
export function parseSource(line: string): ParsedSource {
  const [text = "", oidefile = null, ...extra] = line.trim().split(/\s+/);
  const target = parseTarget(text);
  return target === null || extra.length > 0
    ? formatError(line)
    : { ok: true, ...target, oidefile };
}

/**
 * Parse `org/repo@ref`, or null when a part of it is missing. The ref is
 * everything after the first `@`: a repository's name cannot hold one, while
 * a tag can, as in `@scope/package@1.0.0`.
 */
export function parseTarget(
  target: string,
): { repo: string; ref: string } | null {
  const [, repo, ref] = /^([^/@]+\/[^@]+)@(.+)$/.exec(target) ?? [];
  return repo === undefined || ref === undefined ? null : { repo, ref };
}

/** The error for a source line that cannot be read. */
export function formatError(line: string): { ok: false; error: string } {
  return {
    ok: false,
    error:
      "each source must be in 'org/repo@ref' or 'org/repo@ref Oidefile'" +
      ` format, got: ${line}`,
  };
}

/** The error for a source of which nothing can be read. */
export function unreadableSourceMessage(repo: string, ref: string): string {
  return (
    `cannot read ${repo}@${ref}: the repository or the ref does not exist,` +
    " or the token has no access to it"
  );
}
