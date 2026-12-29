import { describe, expect, test } from "bun:test";
import {
  formatError,
  type ParsedSources,
  parseSource,
  parseSources,
  type Source,
  splitRepo,
  unreadableSourceMessage,
} from "../src/source.ts";

// The parts a source line is written with. A name may hold a `/` but no
// `@`, a ref anything git allows in one, `@` included, and an Oidefile
// anything but whitespace.
const OWNERS = ["org", "o-1", "Org.x"];
const NAMES = ["repo", "r.e_p-o", "sub/repo"];
const REFS = [
  "v1.0.0",
  "main",
  "0123abc",
  "feat/x",
  "a#b",
  "package@1.0.0",
  "@scope/package@1.0.0",
  "a@",
];
const OIDEFILES = [
  null,
  "Oidefile",
  ".github/Oidefile.other",
  "Oidefile#1",
  "@x",
];
// What separates the fields, and what may surround the line.
const SEPARATORS = [" ", "\t  ", "\t"];
const PADS = ["", " ", "\t "];

function* lines(): Generator<[string, Source]> {
  for (const owner of OWNERS) {
    for (const name of NAMES) {
      for (const ref of REFS) {
        for (const oidefile of OIDEFILES) {
          for (const separator of SEPARATORS) {
            for (const pad of PADS) {
              const target = `${owner}/${name}@${ref}`;
              const fields =
                oidefile === null ? target : `${target}${separator}${oidefile}`;
              yield [
                `${pad}${fields}${pad}`,
                { repo: `${owner}/${name}`, ref, oidefile },
              ];
            }
          }
        }
      }
    }
  }
}

describe("parseSource", () => {
  test("reads back the parts a line was written with", () => {
    let count = 0;
    for (const [line, source] of lines()) {
      expect(parseSource(line)).toEqual({ ok: true, ...source });
      count++;
    }
    expect(count).toBeGreaterThan(1000);
  });

  test("refuses a target missing any part, naming the line", () => {
    // Owner, name, the slash between them, and the ref after an `@`: a
    // target is read only when it has all of them.
    for (const owner of ["", "org"]) {
      for (const slash of [false, true]) {
        for (const name of ["", "repo"]) {
          for (const at of [false, true]) {
            for (const ref of ["", "v1.0.0"]) {
              const target = `${owner}${slash ? "/" : ""}${name}${at ? `@${ref}` : ""}`;
              if (owner && slash && name && at && ref) {
                expect(parseSource(target).ok).toBe(true);
                continue;
              }
              for (const line of [target, `${target} Oidefile`]) {
                expect(parseSource(line)).toEqual(formatError(line));
              }
            }
          }
        }
      }
    }
  });

  test("refuses an empty owner even when the name holds a slash", () => {
    for (const line of ["/sub/repo@v1.0.0", "/repo/@v1.0.0"]) {
      expect(parseSource(line)).toEqual(formatError(line));
    }
  });

  test("refuses a line with more than two fields, naming the line", () => {
    for (const separator of SEPARATORS) {
      const line = `org/repo@v1.0.0${separator}Oidefile${separator}extra`;
      expect(parseSource(line)).toEqual(formatError(line));
    }
  });
});

describe("formatError", () => {
  test("ends with the line as it is written, after the same words for every line", () => {
    const { error: words } = formatError("");
    for (const line of [
      "broken",
      "org/repo",
      "/repo@v1.0.0",
      "org/repo@",
      "org/repo@v1.0.0 Oidefile extra",
      "org/repo@v1.0.0\tOidefile\textra",
      "it's 'quoted'",
      "$& $1 %s \\n",
      "日本語",
    ]) {
      expect(formatError(line)).toEqual({ ok: false, error: words + line });
    }
  });

  test("shows a line of each form, with and without an Oidefile", () => {
    const { error } = formatError("");
    const forms = [...error.matchAll(/'([^']+)'/g)].map(([, form]) => form);
    expect(forms.map((form) => parseSource(form ?? ""))).toEqual([
      { ok: true, repo: "org/repo", ref: "ref", oidefile: null },
      { ok: true, repo: "org/repo", ref: "ref", oidefile: "Oidefile" },
    ]);
  });
});

describe("parseSources", () => {
  // Lines an input may hold, with the source each one names: undefined for
  // a line that names none, and null for one that cannot be read.
  const LINES: [string, Source | null | undefined][] = [
    [
      "org/template@v1.0.0",
      { repo: "org/template", ref: "v1.0.0", oidefile: null },
    ],
    [
      "  org/other@v2.0.0\t.github/Oidefile#1  ",
      { repo: "org/other", ref: "v2.0.0", oidefile: ".github/Oidefile#1" },
    ],
    ["# renovate: datasource=github-tags depName=org/repo", undefined],
    ["  # indented comment", undefined],
    ["", undefined],
    ["   ", undefined],
    ["broken", null],
    [" org/repo@ ", null],
  ];

  test("reads one source per line in order, or names the first broken line", () => {
    for (const size of [0, 1, 2, 3]) {
      for (const picked of sequences(LINES, size)) {
        for (const newline of ["\n", "\r\n"]) {
          for (const end of ["", newline]) {
            const input = picked.map(([line]) => line).join(newline) + end;
            const broken = picked.find(([, source]) => source === null);
            const sources = picked.flatMap(([, source]) =>
              source ? [source] : [],
            );
            const expected: ParsedSources = broken
              ? formatError(broken[0].trim())
              : sources.length === 0
                ? { ok: false, error: "sources input is required" }
                : { ok: true, sources };
            expect(parseSources(input)).toEqual(expected);
          }
        }
      }
    }
  });
});

describe("splitRepo", () => {
  test("splits at the first slash, the rest of the path in name", () => {
    for (const owner of OWNERS) {
      for (const name of NAMES) {
        expect(splitRepo(`${owner}/${name}`)).toEqual({ owner, name });
      }
    }
  });
});

describe("unreadableSourceMessage", () => {
  test("names the source as it is written, and every cause GitHub does not tell apart", () => {
    for (const repo of ["org/repo", "Org.x/r.e_p-o"]) {
      for (const ref of REFS) {
        const message = unreadableSourceMessage(repo, ref);
        expect(message).toContain(`${repo}@${ref}:`);
        for (const cause of ["repository", "ref", "token"]) {
          expect(message).toContain(cause);
        }
      }
    }
  });
});

function* sequences<T>(items: T[], size: number): Generator<T[]> {
  if (size === 0) {
    yield [];
    return;
  }
  for (const rest of sequences(items, size - 1)) {
    for (const item of items) {
      yield [...rest, item];
    }
  }
}
