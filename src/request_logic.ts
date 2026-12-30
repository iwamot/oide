const API_BASE = "https://api.github.com";

/** Half of a surrogate pair has no encoding, so U+FFFD stands in for it. */
export function encodeComponent(text: string): string {
  return encodeURIComponent(text.toWellFormed());
}

/** Encode each part of a path, and leave the slashes between them. */
export function encodePath(path: string): string {
  return path.split("/").map(encodeComponent).join("/");
}

export interface ContentsRequest {
  url: string;
  headers: Record<string, string>;
}

/** Build a Contents API request; an empty token leaves public reads anonymous. */
export function sourceRequest(
  repo: string,
  ref: string,
  path: string,
  token: string,
): ContentsRequest {
  return {
    url: `${API_BASE}/repos/${encodePath(repo)}/contents/${encodePath(path)}?ref=${encodeComponent(ref)}`,
    headers: {
      Accept: "application/vnd.github+json",
      "X-GitHub-Api-Version": "2022-11-28",
      "User-Agent": "iwamot/oide",
      ...(token === "" ? {} : { Authorization: `Bearer ${token}` }),
    },
  };
}

/** How messages name a path of a source. */
export function sourceName(repo: string, ref: string, path: string): string {
  return `${repo}@${ref}:${path}`;
}
