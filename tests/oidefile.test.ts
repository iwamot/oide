import { describe, expect, test } from "bun:test";
import {
  oidefileCandidates,
  oidefileNotFoundMessage,
  parseOidefile,
} from "../src/oidefile.ts";

describe("parseOidefile", () => {
  test("preserves entry spelling, order, and repetitions through whitespace and line-ending changes", () => {
    const paths = [
      "LICENSE",
      "SECURITY.md",
      ".github/Oidefile",
      "dir/space name.txt",
      "資料/設定.json",
      "#filename",
    ];
    const lists = [
      [],
      ...paths.map((path) => [path]),
      ...paths.flatMap((first) => paths.map((second) => [first, second])),
    ];
    for (const entries of lists)
      for (const padding of ["", "  ", "\t", " \t"])
        for (const ending of ["\n", "\r\n"])
          for (const blanks of [[], [""], ["", " \t"]]) {
            const lines = [
              ...blanks,
              ...entries.flatMap((entry) => [
                padding + entry + padding,
                ...blanks,
              ]),
            ];
            expect(parseOidefile(lines.join(ending))).toEqual(entries);
          }
  });
});

describe("oidefileCandidates", () => {
  test("is only the path a source names, whichever it is", () => {
    for (const named of [
      "Oidefile",
      ".github/Oidefile",
      ".github/Oidefile.other",
      "./Oidefile",
      "LICENSE",
    ])
      expect(oidefileCandidates(named)).toEqual([named]);
  });

  test("is the root and then .github when a source names none", () => {
    expect(oidefileCandidates(null)).toEqual(["Oidefile", ".github/Oidefile"]);
  });
});

describe("oidefileNotFoundMessage", () => {
  test("tells each place looked at, in order, and no other", () => {
    const paths = ["Oidefile", ".github/Oidefile", "dir/Oidefile.other"];
    for (const workspace of ["/work", "/home/runner/work/repo/repo"])
      for (const candidates of [
        ...paths.map((path) => [path]),
        ...paths.flatMap((first) =>
          paths
            .filter((path) => path !== first)
            .map((second) => [first, second]),
        ),
      ]) {
        const message = oidefileNotFoundMessage(workspace, candidates);
        expect(message).toStartWith("Oidefile not found");
        expect(
          message.split(" ").filter((word) => word.startsWith("/")),
        ).toEqual(candidates.map((candidate) => `${workspace}/${candidate}`));
      }
  });
});
