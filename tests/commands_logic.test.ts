import { expect, test } from "bun:test";
import { annotation, escapeData, inputValue } from "../src/commands_logic.ts";

// The runner upper-cases the name of an input and writes its spaces as
// underscores.
test.each<
  [env: Record<string, string | undefined>, name: string, want: string]
>([
  [{ INPUT_SOURCES: "org/repo@v1" }, "sources", "org/repo@v1"],
  [{ INPUT_TOKEN: "t", INPUT_SOURCES: "s" }, "Token", "t"],
  [{ "INPUT_MY-INPUT": "a b" }, "my-input", "a b"],
  [{ INPUT_MY_OWN_INPUT: "x" }, "my own input", "x"],
  [{ INPUT_SOURCES: " \n a\nb\t\r\n" }, "sources", "a\nb"],
  [{ INPUT_SOURCES: "資料" }, "sources", "資料"],
  [{ INPUT_SOURCES: " " }, "sources", ""],
  [{ INPUT_SOURCES: "" }, "sources", ""],
  [{ INPUT_SOURCES: undefined }, "sources", ""],
  [{ sources: "x", input_sources: "x", SOURCES: "x" }, "sources", ""],
  [{}, "sources", ""],
])("inputValue(%j, %j) is %j", (env, name, want) => {
  expect(inputValue(env, name)).toStrictEqual(want);
});

// The runner reads %25, %0D and %0A back as %, CR and LF.
test.each<[value: string, want: string]>([
  ["", ""],
  ["not in source tree", "not in source tree"],
  ["a\nb", "a%0Ab"],
  ["a\r\nb\n", "a%0D%0Ab%0A"],
  ["100%", "100%25"],
  ["%0A", "%250A"],
  ["%25%", "%2525%25"],
  ["::error::x", "::error::x"],
  ["資料", "資料"],
])("escapeData(%j) is %j", (value, want) => {
  expect(escapeData(value)).toStrictEqual(want);
});

test.each<
  [kind: "notice" | "warning" | "error", message: string, want: string]
>([
  ["notice", "self-skip", "::notice::self-skip"],
  ["warning", "a\nb", "::warning::a%0Ab"],
  ["error", "100%", "::error::100%25"],
  ["error", "::warning::x", "::error::::warning::x"],
  ["error", "", "::error::"],
])("annotation(%j, %j) is %j", (kind, message, want) => {
  expect(annotation(kind, message)).toStrictEqual(want);
});
