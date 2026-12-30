/**
 * Minimal GitHub Actions toolkit: read inputs and emit workflow commands
 * without pulling in `@actions/core` (and its dependency tree).
 */

import { annotation, inputValue } from "./commands_logic.ts";

export function getInput(name: string): string {
  return inputValue(process.env, name);
}

export function info(message: string): void {
  process.stdout.write(`${message}\n`);
}

export function notice(message: string): void {
  info(annotation("notice", message));
}

export function warning(message: string): void {
  info(annotation("warning", message));
}

export function setFailed(message: string): void {
  info(annotation("error", message));
  process.exitCode = 1;
}
