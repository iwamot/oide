import { describe, expect, test } from "bun:test";
import { isSelfListed, shouldSelfSkip } from "../src/plan.ts";

describe("shouldSelfSkip", () => {
  test("skips only the running repo itself, and nothing when it is unknown", () => {
    // Names that contain one another, or differ in one part.
    const repos = [
      "org/template",
      "org/consumer",
      "other/template",
      "org/template-2",
      "my-org/template",
    ];
    for (const [i, running] of repos.entries()) {
      for (const [j, source] of repos.entries()) {
        for (const written of [
          source,
          source.toUpperCase(),
          source.toLowerCase(),
        ]) {
          expect(shouldSelfSkip(running, written)).toBe(i === j);
          expect(shouldSelfSkip(written, running)).toBe(i === j);
        }
      }
    }
    for (const unknown of [undefined, ""]) {
      for (const source of [...repos, ""]) {
        expect(shouldSelfSkip(unknown, source)).toBe(false);
      }
    }
  });
});

describe("isSelfListed", () => {
  test("finds exactly the listed paths, at any position, without changing the list", () => {
    const paths = [
      "Oidefile",
      ".github/Oidefile",
      "Oidefile.other",
      "LICENSE",
      "SECURITY.md",
    ];
    for (let mask = 0; mask < 2 ** paths.length; mask++) {
      const isPicked = (index: number) => (mask & (1 << index)) !== 0;
      const picked = paths.filter((_, index) => isPicked(index));
      for (const entries of [picked, picked.toReversed()]) {
        const before = [...entries];
        for (const [index, path] of paths.entries()) {
          expect(isSelfListed(entries, path)).toBe(isPicked(index));
        }
        expect(entries).toEqual(before);
      }
    }
  });
});
