import { describe, expect, test } from "bun:test";
import { escapeData } from "../src/actions.ts";

describe("escapeData", () => {
  test("keeps a message in one line that reads back as it was", () => {
    const parts = [
      "",
      "a",
      "%",
      "\r",
      "\n",
      "%0A",
      "%25",
      "::error::",
      "日本語",
    ];
    const read: Record<string, string> = {
      "%25": "%",
      "%0D": "\r",
      "%0A": "\n",
    };
    for (const a of parts) {
      for (const b of parts) {
        for (const c of parts) {
          const message = a + b + c;
          const escaped = escapeData(message);
          expect(escaped).not.toMatch(/[\r\n]/);
          expect(
            escaped.replace(/%(25|0D|0A)/g, (code) => read[code] ?? ""),
          ).toBe(message);
        }
      }
    }
  });
});
