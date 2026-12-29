// src/main.ts
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join as join2 } from "node:path";

// src/actions.ts
function getInput(name) {
  return (process.env[`INPUT_${name.toUpperCase()}`] ?? "").trim();
}
function info(message) {
  write(message);
}
function notice(message) {
  write(`::notice::${escapeData(message)}`);
}
function warning(message) {
  write(`::warning::${escapeData(message)}`);
}
function setFailed(message) {
  write(`::error::${escapeData(message)}`);
  process.exitCode = 1;
}
function write(line) {
  process.stdout.write(`${line}
`);
}
function escapeData(value) {
  return value.replace(/%/g, "%25").replace(/\r/g, "%0D").replace(/\n/g, "%0A");
}

// src/contents.ts
function interpretContents(data) {
  if (Array.isArray(data)) {
    return { kind: "absent" };
  }
  const file = asFileContent(data);
  if (file?.type !== "file") {
    return { kind: "absent" };
  }
  if (file.encoding !== "base64") {
    return { kind: "too-large" };
  }
  return { kind: "file", content: Buffer.from(file.content, "base64") };
}
function asFileContent(data) {
  if (typeof data !== "object" || data === null) {
    return null;
  }
  if (!("type" in data) || !("encoding" in data) || !("content" in data)) {
    return null;
  }
  const { type, encoding, content } = data;
  if (typeof type !== "string" || typeof encoding !== "string" || typeof content !== "string") {
    return null;
  }
  return { type, encoding, content };
}
function skipReason(entry, kind) {
  const reasons = {
    invalid: "invalid path",
    absent: "not in source tree",
    "too-large": "too large for the Contents API (>1MB)"
  };
  return `${reasons[kind]}, skipping: ${entry}`;
}

// src/error-detail.ts
function errorDetail(error) {
  if (!(error instanceof Error)) {
    return String(error);
  }
  const { message, cause } = error;
  if (!(cause instanceof Error)) {
    return message;
  }
  const code = "code" in cause ? String(cause.code) : "";
  return `${message}: ${cause.message.trim() || code}`;
}

// src/github.ts
import { setTimeout as sleep } from "node:timers/promises";

// src/rate-limit.ts
function rateLimitDecision(response, now, attempt, waited) {
  const delay = rateLimitDelay(response, now);
  if (delay === null)
    return { kind: "proceed" };
  return {
    kind: attempt >= 2 || waited + delay > 60000 ? "stop" : "retry",
    delay
  };
}
function rateLimitDelay({ status, retryAfter, remaining, reset, body }, now) {
  if (status !== 403 && status !== 429)
    return null;
  const limited = status === 429 || remaining === "0" || retryAfter !== null || /rate limit/i.test(body);
  if (!limited)
    return null;
  if (retryAfter !== null) {
    const seconds = Number(retryAfter);
    if (retryAfter.trim() && Number.isFinite(seconds) && seconds >= 0) {
      return Math.max(1000, Math.ceil(seconds * 1000));
    }
    const date = Date.parse(retryAfter);
    if (Number.isFinite(date))
      return Math.max(1000, date - now);
  }
  if (remaining === "0") {
    const resetTime = Number(reset);
    if (Number.isFinite(resetTime) && resetTime * 1000 > now) {
      return resetTime * 1000 - now;
    }
  }
  return 60000;
}
function stopMessage(source, delay, hasToken) {
  const authHint = hasToken ? "" : "; pass the token input to use the authenticated quota";
  return `GitHub API rate limited for ${source}; retry after ${Math.ceil(delay / 1000)}s${authHint}`;
}

// src/source.ts
function parseSources(input) {
  const lines = input.split(`
`).map((line) => line.trim()).filter((line) => line.length > 0 && !line.startsWith("#"));
  if (lines.length === 0) {
    return { ok: false, error: "sources input is required" };
  }
  const sources = [];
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
function parseSource(line) {
  const fields = line.split(/\s+/).filter((field) => field.length > 0);
  const target = fields[0];
  if (target === undefined || fields.length > 2) {
    return formatError(line);
  }
  const oidefile = fields[1] ?? null;
  const at = target.indexOf("@");
  if (at === -1) {
    return formatError(line);
  }
  const repo = target.slice(0, at);
  const ref = target.slice(at + 1);
  if (!repo || !ref) {
    return formatError(line);
  }
  const slash = repo.indexOf("/");
  if (slash <= 0 || slash === repo.length - 1) {
    return formatError(line);
  }
  return { ok: true, repo, ref, oidefile };
}
function formatError(line) {
  return {
    ok: false,
    error: "each source must be in 'org/repo@ref' or 'org/repo@ref Oidefile'" + ` format, got: ${line}`
  };
}
function unreadableSourceMessage(repo, ref) {
  return `cannot read ${repo}@${ref}: the repository or the ref does not exist,` + " or the token has no access to it";
}
function splitRepo(repo) {
  const slash = repo.indexOf("/");
  return { owner: repo.slice(0, slash), name: repo.slice(slash + 1) };
}

// src/github.ts
var API_BASE = "https://api.github.com";
function sourceRequest(repo, ref, path, token) {
  const { owner, name } = splitRepo(repo);
  const encodedPath = path.split("/").map(encodeURIComponent).join("/");
  const url = `${API_BASE}/repos/${owner}/${name}/contents/${encodedPath}?ref=${encodeURIComponent(ref)}`;
  const headers = {
    Accept: "application/vnd.github+json",
    "X-GitHub-Api-Version": "2022-11-28",
    "User-Agent": "iwamot/oide"
  };
  if (token)
    headers.Authorization = `Bearer ${token}`;
  return { url, headers };
}
async function reading(source, answer) {
  try {
    return await answer;
  } catch (cause) {
    throw new Error(`cannot read ${source}: ${errorDetail(cause)}`, { cause });
  }
}
async function requestContents(repo, ref, path, token) {
  const { url, headers } = sourceRequest(repo, ref, path, token);
  const source = `${repo}@${ref}:${path}`;
  let waited = 0;
  let res;
  for (let attempt = 0;; attempt++) {
    res = await reading(source, fetch(url, { headers }));
    const decision = rateLimitDecision({
      status: res.status,
      retryAfter: res.headers.get("retry-after"),
      remaining: res.headers.get("x-ratelimit-remaining"),
      reset: res.headers.get("x-ratelimit-reset"),
      body: res.status === 403 ? await reading(source, res.clone().text()) : ""
    }, Date.now(), attempt, waited);
    if (decision.kind === "proceed")
      break;
    const { delay } = decision;
    if (decision.kind === "stop") {
      throw new Error(stopMessage(source, delay, token !== ""));
    }
    warning(`GitHub API rate limited; retrying in ${Math.ceil(delay / 1000)}s`);
    await sleep(delay);
    waited += delay;
  }
  if (!res.ok && res.status !== 404) {
    throw new Error(`GitHub API ${res.status} ${res.statusText} for ${source}`);
  }
  return res;
}
async function readSourceFile(repo, ref, path, token) {
  const res = await requestContents(repo, ref, path, token);
  if (!res.ok)
    return { kind: "absent" };
  const source = `${repo}@${ref}:${path}`;
  return interpretContents(await reading(source, res.json()));
}
async function isSourceReadable(repo, ref, token) {
  return (await requestContents(repo, ref, "", token)).ok;
}

// src/oidefile.ts
import { join } from "node:path";
function oidefileCandidates(named) {
  return named === null ? ["Oidefile", ".github/Oidefile"] : [named];
}
function oidefileNotFoundMessage(workspace, candidates) {
  const places = candidates.map((candidate) => join(workspace, candidate));
  return `Oidefile not found at ${places.join(" or ")}`;
}
function parseOidefile(text) {
  return text.split(`
`).map((line) => line.trim()).filter((line) => line.length > 0);
}

// src/path-safety.ts
function isUnsafePath(entry) {
  return entry.startsWith("/") || entry === ".." || entry.startsWith("../") || entry.endsWith("/..") || entry.includes("/../");
}

// src/plan.ts
import { posix } from "node:path";
function shouldSelfSkip(githubRepository, sourceRepo) {
  return Boolean(githubRepository) && githubRepository?.toLowerCase() === sourceRepo.toLowerCase();
}
function isSelfEntry(entry, oidefilePath) {
  return !isUnsafePath(entry) && posix.normalize(entry) === posix.normalize(oidefilePath);
}
function isSelfListed(entries, oidefilePath) {
  return entries.some((entry) => isSelfEntry(entry, oidefilePath));
}

// src/main.ts
async function main() {
  const parsed = parseSources(getInput("sources"));
  if (!parsed.ok) {
    setFailed(parsed.error);
    return;
  }
  const workspace = process.env.GITHUB_WORKSPACE ?? process.cwd();
  const token = getInput("token");
  let pulled = 0;
  let skipped = 0;
  for (const source of parsed.sources) {
    const result = await pullSource(source, workspace, token);
    if (!result.ok) {
      setFailed(result.error);
      return;
    }
    pulled += result.pulled;
    skipped += result.skipped;
  }
  info(`Done. pulled=${pulled}, skipped=${skipped}`);
}
async function pullSource(source, workspace, token) {
  const { repo: sourceRepo, ref: sourceRef } = source;
  if (shouldSelfSkip(process.env.GITHUB_REPOSITORY, sourceRepo)) {
    notice(`source equals github.repository (${sourceRepo}); self-skip`);
    return { ok: true, pulled: 0, skipped: 0 };
  }
  const oidefileRel = resolveOidefile(workspace, source.oidefile);
  if (!oidefileRel.ok) {
    return oidefileRel;
  }
  const initial = readOidefile(join2(workspace, oidefileRel.path));
  info(`Fetching ${sourceRepo} @ ${sourceRef} (${oidefileRel.path}) ...`);
  let pulled = 0;
  let skipped = 0;
  let oidefilePulled = false;
  let authoritative = initial;
  if (isSelfListed(initial, oidefileRel.path)) {
    const result = await readSourceFile(sourceRepo, sourceRef, oidefileRel.path, token);
    if (result.kind === "file") {
      writeWorkspaceFile(workspace, oidefileRel.path, result.content);
      info(`  pulled: ${oidefileRel.path}`);
      pulled++;
      oidefilePulled = true;
      authoritative = parseOidefile(result.content.toString("utf8"));
    }
  }
  for (const entry of authoritative) {
    if (oidefilePulled && isSelfEntry(entry, oidefileRel.path)) {
      continue;
    }
    const result = isUnsafePath(entry) ? { kind: "invalid" } : await readSourceFile(sourceRepo, sourceRef, entry, token);
    if (result.kind !== "file") {
      warning(skipReason(entry, result.kind));
      skipped++;
      continue;
    }
    writeWorkspaceFile(workspace, entry, result.content);
    info(`  pulled: ${entry}`);
    pulled++;
  }
  if (pulled === 0 && skipped > 0 && !await isSourceReadable(sourceRepo, sourceRef, token)) {
    return { ok: false, error: unreadableSourceMessage(sourceRepo, sourceRef) };
  }
  return { ok: true, pulled, skipped };
}
function resolveOidefile(workspace, named) {
  if (named !== null && isUnsafePath(named)) {
    return { ok: false, error: `invalid Oidefile path: ${named}` };
  }
  const candidates = oidefileCandidates(named);
  const path = candidates.find((candidate) => existsSync(join2(workspace, candidate)));
  return path === undefined ? { ok: false, error: oidefileNotFoundMessage(workspace, candidates) } : { ok: true, path };
}
function readOidefile(path) {
  try {
    return parseOidefile(readFileSync(path, "utf8"));
  } catch (cause) {
    throw new Error(`cannot read ${path}: ${errorDetail(cause)}`, { cause });
  }
}
function writeWorkspaceFile(workspace, rel, content) {
  const dest = join2(workspace, rel);
  mkdirSync(dirname(dest), { recursive: true });
  writeFileSync(dest, content);
}
main().catch((err) => {
  setFailed(err instanceof Error ? err.message : String(err));
});
