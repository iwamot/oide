import { describe, expect, test } from "bun:test";
import { sourceRequest } from "../src/github.ts";

describe("sourceRequest", () => {
  test("sends the token as given and no Authorization without one, whatever is read", () => {
    const [anonymous, ...authenticated] = ["", "test-token", "ghs_a.b-c", "0"];
    for (const repo of ["org/repo", "Org.x/r.e_p-o"])
      for (const ref of ["main", "feature/a+b"])
        for (const path of ["README.md", "docs/日本語.md"]) {
          const plain = sourceRequest(repo, ref, path, anonymous);
          expect(plain.url).toStartWith(
            `https://api.github.com/repos/${repo}/contents/`,
          );
          expect(plain.headers).not.toHaveProperty("Authorization");
          expect(plain.headers.Accept).toBe("application/vnd.github+json");
          for (const token of authenticated)
            expect(sourceRequest(repo, ref, path, token)).toEqual({
              url: plain.url,
              headers: { ...plain.headers, Authorization: `Bearer ${token}` },
            });
        }
  });
  test("preserves path components and refs without creating extra URL parameters", () => {
    const names = [
      "README.md",
      ".github",
      "docs",
      "a b.md",
      "日本語",
      "100%.txt",
      "a+b",
      "q?x=1&ref=other",
      "hash#file",
      "[draft]",
    ];
    for (const first of names)
      for (const last of names)
        for (const ref of [
          "main",
          "v1.0.0",
          "feature/a+b",
          "tag?x=1&ref=other",
          "日本語#tag",
          "100%",
        ]) {
          const parts = [first, last],
            prefix = "/repos/org/repo/contents/";
          const request = sourceRequest("org/repo", ref, parts.join("/"), "");
          const url = new URL(request.url);
          expect(url.origin).toBe("https://api.github.com");
          expect(url.pathname.startsWith(prefix)).toBe(true);
          expect(
            url.pathname
              .slice(prefix.length)
              .split("/")
              .map(decodeURIComponent),
          ).toEqual(parts);
          expect([...url.searchParams]).toEqual([["ref", ref]]);
          expect(url.hash).toBe("");
        }
  });
});
