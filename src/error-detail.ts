/**
 * What an error says, with the reason fetch keeps apart: its own message is
 * only "fetch failed" or "terminated". A host whose every address failed gives
 * a reason with an empty message, which leaves the code to tell.
 */
export function errorDetail(error: unknown): string {
  if (!(error instanceof Error)) {
    return String(error);
  }
  const { message, cause } = error;
  if (!(cause instanceof Error)) {
    return message;
  }
  const code = "code" in cause ? String(cause.code) : "";
  return `${message}: ${cause.message.trim() || code}`;
}
