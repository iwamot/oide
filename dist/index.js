// src/main.ts
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join as join2 } from "node:path";

// src/commands_logic.ts
function inputValue(env, name) {
  return (env[`INPUT_${name.replaceAll(" ", "_").toUpperCase()}`] ?? "").trim();
}
function escapeData(value) {
  return value.replace(/%/g, "%25").replace(/\r/g, "%0D").replace(/\n/g, "%0A");
}
function annotation(kind, message) {
  return `::${kind}::${escapeData(message)}`;
}

// src/actions.ts
function getInput(name) {
  return inputValue(process.env, name);
}
function info(message) {
  process.stdout.write(`${message}
`);
}
function notice(message) {
  info(annotation("notice", message));
}
function warning(message) {
  info(annotation("warning", message));
}
function setFailed(message) {
  info(annotation("error", message));
  process.exitCode = 1;
}

// src/contents_logic.ts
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

// src/error-detail_logic.ts
function errorText(thrown) {
  if (thrown instanceof Error) {
    return thrown.message;
  }
  try {
    return String(thrown);
  } catch {
    return "unknown error";
  }
}
function errorDetail(error) {
  if (!(error instanceof Error) || !(error.cause instanceof Error)) {
    return errorText(error);
  }
  const { message, cause } = error;
  const code = "code" in cause ? errorText(cause.code) : "";
  return `${message}: ${cause.message.trim() || code}`;
}
function cannotRead(what, error) {
  return `cannot read ${what}: ${errorDetail(error)}`;
}

// src/github.ts
import { setTimeout as sleep } from "node:timers/promises";

// src/rate-limit_logic.ts
function rateLimitDecision(response, now, attempt, waited) {
  const delay = rateLimitDelay(response, now);
  if (delay === null)
    return { kind: "proceed" };
  return {
    kind: attempt >= 2 || waited + delay > 60000 ? "stop" : "retry",
    delay
  };
}
function rateLimitDelay(response, now) {
  const { retryAfter, remaining, reset } = response;
  return isRateLimited(response) ? retryAfterDelay(retryAfter, now) ?? resetDelay(remaining, reset, now) ?? 60000 : null;
}
function isRateLimited({
  status,
  retryAfter,
  remaining,
  body
}) {
  return status === 429 || status === 403 && (remaining === "0" || retryAfter !== null || /rate limit/i.test(body ?? ""));
}
function retryAfterDelay(retryAfter, now) {
  const text = retryAfter?.trim() ?? "";
  if (text === "")
    return null;
  const seconds = Number(text);
  const delay = Number.isFinite(seconds) && seconds >= 0 ? Math.ceil(seconds * 1000) : Date.parse(text) - now;
  return Number.isFinite(delay) ? Math.max(1000, delay) : null;
}
function resetDelay(remaining, reset, now) {
  const delay = Number(reset) * 1000 - now;
  return remaining === "0" && Number.isFinite(delay) && delay > 0 ? delay : null;
}
function stopMessage(source, delay, token) {
  const authHint = token ? "" : "; pass the token input to use the authenticated quota";
  return `GitHub API rate limited for ${source}; retry after ${Math.ceil(delay / 1000)}s${authHint}`;
}
function retryMessage(delay) {
  return `GitHub API rate limited; retrying in ${Math.ceil(delay / 1000)}s`;
}
function isBodyNeeded(status) {
  return status === 403;
}
function nextStep(answer, { source, token, now, attempt, waited }) {
  const decision = rateLimitDecision(answer, now, attempt, waited);
  if (decision.kind === "stop") {
    return {
      kind: "failed",
      error: stopMessage(source, decision.delay, token)
    };
  }
  if (decision.kind === "retry") {
    const { delay } = decision;
    return {
      kind: "retry",
      delay,
      warning: retryMessage(delay),
      waited: waited + delay
    };
  }
  return plainStep(answer.status, answer.statusText, source);
}
function plainStep(status, statusText, source) {
  if (status >= 200 && status < 300) {
    return { kind: "found" };
  }
  return status === 404 ? { kind: "missing" } : {
    kind: "failed",
    error: `GitHub API ${`${status} ${statusText}`.trim()} for ${source}`
  };
}

// src/request_logic.ts
var API_BASE = "https://api.github.com";
function encodeComponent(text) {
  return encodeURIComponent(text.toWellFormed());
}
function encodePath(path) {
  return path.split("/").map(encodeComponent).join("/");
}
function sourceRequest(repo, ref, path, token) {
  return {
    url: `${API_BASE}/repos/${encodePath(repo)}/contents/${encodePath(path)}?ref=${encodeComponent(ref)}`,
    headers: {
      Accept: "application/vnd.github+json",
      "X-GitHub-Api-Version": "2022-11-28",
      "User-Agent": "iwamot/oide",
      ...token === "" ? {} : { Authorization: `Bearer ${token}` }
    }
  };
}
function sourceName(repo, ref, path) {
  return `${repo}@${ref}:${path}`;
}

// src/github.ts
async function reading(source, answer) {
  try {
    return await answer;
  } catch (cause) {
    throw new Error(cannotRead(source, cause), { cause });
  }
}
async function requestContents(repo, ref, path, token) {
  const { url, headers } = sourceRequest(repo, ref, path, token);
  const source = sourceName(repo, ref, path);
  let waited = 0;
  for (let attempt = 0;; attempt++) {
    const res = await reading(source, fetch(url, { headers }));
    const body = isBodyNeeded(res.status) ? await reading(source, res.text()) : null;
    const step = nextStep({
      status: res.status,
      statusText: res.statusText,
      retryAfter: res.headers.get("retry-after"),
      remaining: res.headers.get("x-ratelimit-remaining"),
      reset: res.headers.get("x-ratelimit-reset"),
      body
    }, { source, token, now: Date.now(), attempt, waited });
    switch (step.kind) {
      case "found":
        return res;
      case "missing":
        return null;
      case "failed":
        throw new Error(step.error);
      case "retry":
        warning(step.warning);
        await sleep(step.delay);
        waited = step.waited;
    }
  }
}
async function readSourceFile(repo, ref, path, token) {
  const res = await requestContents(repo, ref, path, token);
  if (res === null)
    return { kind: "absent" };
  return interpretContents(await reading(sourceName(repo, ref, path), res.json()));
}
async function isSourceReadable(repo, ref, token) {
  return await requestContents(repo, ref, "", token) !== null;
}

// src/oidefile_logic.ts
import { join } from "node:path";

// src/path-safety_logic.ts
function isUnsafePath(entry) {
  return entry.startsWith("/") || entry === ".." || entry.startsWith("../") || entry.endsWith("/..") || entry.includes("/../");
}

// src/oidefile_logic.ts
function oidefileCandidates(named) {
  return named === null ? ["Oidefile", ".github/Oidefile"] : [named];
}
function oidefileSearch(named) {
  return named !== null && isUnsafePath(named) ? { ok: false, error: `invalid Oidefile path: ${named}` } : { ok: true, candidates: oidefileCandidates(named) };
}
function oidefileNotFoundMessage(workspace, candidates) {
  const places = candidates.map((candidate) => join(workspace, candidate));
  return `Oidefile not found at ${places.join(" or ")}`;
}
function parseOidefile(text) {
  return text.split(`
`).map((line) => line.trim()).filter((line) => line.length > 0);
}

// src/plan_logic.ts
import { posix } from "node:path";
function workspaceDir(githubWorkspace, currentDir) {
  return githubWorkspace ?? currentDir;
}
function shouldSelfSkip(githubRepository, sourceRepo) {
  return Boolean(githubRepository) && githubRepository?.toLowerCase() === sourceRepo.toLowerCase();
}
function isSelfEntry(entry, oidefilePath) {
  return !isUnsafePath(entry) && posix.normalize(entry) === posix.normalize(oidefilePath);
}
function isSelfListed(entries, oidefilePath) {
  return entries.some((entry) => isSelfEntry(entry, oidefilePath));
}
function planPull(listed, pulledList, oidefilePath) {
  return pulledList === null ? { kinds: [], entries: [...listed] } : {
    kinds: ["file"],
    entries: pulledList.filter((entry) => !isSelfEntry(entry, oidefilePath))
  };
}
function countPulls(kinds) {
  const pulled = kinds.filter((kind) => kind === "file").length;
  return { pulled, skipped: kinds.length - pulled };
}
function isNothingPulled({ pulled, skipped }) {
  return pulled === 0 && skipped > 0;
}
function selfSkipMessage(repo) {
  return `source equals github.repository (${repo}); self-skip`;
}
function fetchingMessage(repo, ref, oidefilePath) {
  return `Fetching ${repo} @ ${ref} (${oidefilePath}) ...`;
}
function pulledMessage(entry) {
  return `  pulled: ${entry}`;
}
function doneMessage({ pulled, skipped }) {
  return `Done. pulled=${pulled}, skipped=${skipped}`;
}

// src/source_logic.ts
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
  const [text = "", oidefile = null, ...extra] = line.trim().split(/\s+/);
  const target = parseTarget(text);
  return target === null || extra.length > 0 ? formatError(line) : { ok: true, ...target, oidefile };
}
function parseTarget(target) {
  const [, repo, ref] = /^([^/@]+\/[^@]+)@(.+)$/.exec(target) ?? [];
  return repo === undefined || ref === undefined ? null : { repo, ref };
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

// src/main.ts
async function main() {
  const parsed = parseSources(getInput("sources"));
  if (!parsed.ok) {
    throw new Error(parsed.error);
  }
  const workspace = workspaceDir(process.env.GITHUB_WORKSPACE, process.cwd());
  const token = getInput("token");
  const kinds = [];
  for (const source of parsed.sources) {
    kinds.push(await pullSource(source, workspace, token));
  }
  info(doneMessage(countPulls(kinds.flat())));
}
async function pullSource(source, workspace, token) {
  const { repo, ref } = source;
  if (shouldSelfSkip(process.env.GITHUB_REPOSITORY, repo)) {
    notice(selfSkipMessage(repo));
    return [];
  }
  const oidefile = findOidefile(workspace, source.oidefile);
  const listed = readOidefile(join2(workspace, oidefile));
  info(fetchingMessage(repo, ref, oidefile));
  const pulledList = isSelfListed(listed, oidefile) ? await pullOidefile(source, workspace, token, oidefile) : null;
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
async function requireReadable({ repo, ref }, token) {
  if (!await isSourceReadable(repo, ref, token)) {
    throw new Error(unreadableSourceMessage(repo, ref));
  }
}
async function pullOidefile({ repo, ref }, workspace, token, oidefile) {
  const result = await readSourceFile(repo, ref, oidefile, token);
  if (result.kind !== "file") {
    return null;
  }
  writeWorkspaceFile(workspace, oidefile, result.content);
  info(pulledMessage(oidefile));
  return parseOidefile(result.content.toString("utf8"));
}
async function pullEntry({ repo, ref }, workspace, token, entry) {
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
function findOidefile(workspace, named) {
  const search = oidefileSearch(named);
  if (!search.ok) {
    throw new Error(search.error);
  }
  for (const candidate of search.candidates) {
    if (existsSync(join2(workspace, candidate))) {
      return candidate;
    }
  }
  throw new Error(oidefileNotFoundMessage(workspace, search.candidates));
}
function readOidefile(path) {
  try {
    return parseOidefile(readFileSync(path, "utf8"));
  } catch (cause) {
    throw new Error(cannotRead(path, cause), { cause });
  }
}
function writeWorkspaceFile(workspace, rel, content) {
  const dest = join2(workspace, rel);
  mkdirSync(dirname(dest), { recursive: true });
  writeFileSync(dest, content);
}
main().catch((err) => {
  setFailed(errorText(err));
});
