import { setTimeout as sleep } from "node:timers/promises";
import { warning } from "./actions.ts";
import { interpretContents, type ReadResult } from "./contents.ts";
import { errorDetail } from "./error-detail.ts";
import { rateLimitDecision, stopMessage } from "./rate-limit.ts";
import { splitRepo } from "./source.ts";

const API_BASE = "https://api.github.com";

/** Build a Contents API request; an empty token leaves public reads anonymous. */
export function sourceRequest(
  repo: string,
  ref: string,
  path: string,
  token: string,
) {
  const { owner, name } = splitRepo(repo);
  const encodedPath = path.split("/").map(encodeURIComponent).join("/");
  const url = `${API_BASE}/repos/${owner}/${name}/contents/${encodedPath}?ref=${encodeURIComponent(ref)}`;
  const headers: Record<string, string> = {
    Accept: "application/vnd.github+json",
    "X-GitHub-Api-Version": "2022-11-28",
    "User-Agent": "iwamot/oide",
  };
  if (token) headers.Authorization = `Bearer ${token}`;
  return { url, headers };
}

/** Name what was being read when a request or its body fails. */
async function reading<T>(source: string, answer: Promise<T>): Promise<T> {
  try {
    return await answer;
  } catch (cause) {
    throw new Error(`cannot read ${source}: ${errorDetail(cause)}`, { cause });
  }
}

/** Ask for source contents, retrying within the rate-limit policy's wait budget. */
async function requestContents(
  repo: string,
  ref: string,
  path: string,
  token: string,
): Promise<Response> {
  const { url, headers } = sourceRequest(repo, ref, path, token);
  const source = `${repo}@${ref}:${path}`;
  let waited = 0;
  let res: Response;
  for (let attempt = 0; ; attempt++) {
    res = await reading(source, fetch(url, { headers }));
    const decision = rateLimitDecision(
      {
        status: res.status,
        retryAfter: res.headers.get("retry-after"),
        remaining: res.headers.get("x-ratelimit-remaining"),
        reset: res.headers.get("x-ratelimit-reset"),
        body:
          res.status === 403 ? await reading(source, res.clone().text()) : "",
      },
      Date.now(),
      attempt,
      waited,
    );
    if (decision.kind === "proceed") break;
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

/** Read a file of the source. */
export async function readSourceFile(
  repo: string,
  ref: string,
  path: string,
  token: string,
): Promise<ReadResult> {
  const res = await requestContents(repo, ref, path, token);
  if (!res.ok) return { kind: "absent" };
  const source = `${repo}@${ref}:${path}`;
  return interpretContents(await reading(source, res.json()));
}

/**
 * Whether the token can read the repository at the ref, told by its root. A
 * file that is not there gets the same 404 as a repository that is not.
 */
export async function isSourceReadable(
  repo: string,
  ref: string,
  token: string,
): Promise<boolean> {
  return (await requestContents(repo, ref, "", token)).ok;
}
