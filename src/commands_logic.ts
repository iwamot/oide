/** The text of what the action reads from and writes to its runner. */

/**
 * An action input among the environment variables, mirroring `core.getInput`
 * (env lookup + trim). The runner writes a space in the name as an underscore.
 * One that is not set is empty.
 */
export function inputValue(
  env: Readonly<Record<string, string | undefined>>,
  name: string,
): string {
  return (env[`INPUT_${name.replaceAll(" ", "_").toUpperCase()}`] ?? "").trim();
}

export function escapeData(value: string): string {
  return value.replace(/%/g, "%25").replace(/\r/g, "%0D").replace(/\n/g, "%0A");
}

/** A line of the log that the runner turns into an annotation. */
export function annotation(
  kind: "notice" | "warning" | "error",
  message: string,
): string {
  return `::${kind}::${escapeData(message)}`;
}
