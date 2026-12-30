/** What a thrown value says. Anything can be thrown, so not only an Error. */
export function errorText(thrown: unknown): string {
  if (thrown instanceof Error) {
    return thrown.message;
  }
  try {
    return String(thrown);
  } catch {
    // An object without a prototype, for one, has no text.
    return "unknown error";
  }
}

/**
 * What an error says, with the reason fetch keeps apart: its own message is
 * only "fetch failed" or "terminated". A host whose every address failed gives
 * a reason with an empty message, which leaves the code to tell.
 */
export function errorDetail(error: unknown): string {
  if (!(error instanceof Error) || !(error.cause instanceof Error)) {
    return errorText(error);
  }
  const { message, cause } = error;
  const code = "code" in cause ? errorText(cause.code) : "";
  return `${message}: ${cause.message.trim() || code}`;
}

/** Node's errors do not always name what was read. */
export function cannotRead(what: string, error: unknown): string {
  return `cannot read ${what}: ${errorDetail(error)}`;
}
