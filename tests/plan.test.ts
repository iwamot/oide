import { describe, expect, test } from "bun:test";
import { isSelfEntry, isSelfListed, shouldSelfSkip } from "../src/plan.ts";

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

// Ways to write one path relative to the repo root: a `.` component and a
// repeated slash lead nowhere else.
const spellings = (path: string) => [
  path,
  `./${path}`,
  `././${path}`,
  `.//${path}`,
  path.replaceAll("/", "//"),
  path.replaceAll("/", "/./"),
];

describe("isSelfEntry", () => {
  test("tells the Oidefile from other files, however either path is written", () => {
    const paths = [
      "Oidefile",
      ".github/Oidefile",
      "github/Oidefile",
      ".Oidefile",
      "Oidefile.other",
      "Oidefile/Oidefile",
      "oidefile",
      "LICENSE",
    ];
    for (const oidefile of paths)
      for (const path of paths)
        for (const read of spellings(oidefile))
          for (const entry of spellings(path))
            expect(isSelfEntry(entry, read)).toBe(path === oidefile);
  });

  test("is false for an entry outside the rules for paths", () => {
    for (const oidefile of ["Oidefile", ".github/Oidefile"])
      for (const entry of [
        `/${oidefile}`,
        `../${oidefile}`,
        `dir/../${oidefile}`,
        `./dir/../${oidefile}`,
      ])
        expect(isSelfEntry(entry, oidefile)).toBe(false);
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
      for (const entries of [
        picked,
        picked.toReversed(),
        picked.map((path) => `./${path}`),
      ]) {
        const before = [...entries];
        for (const [index, path] of paths.entries()) {
          expect(isSelfListed(entries, path)).toBe(isPicked(index));
        }
        expect(entries).toEqual(before);
      }
    }
  });
});
