export function toErrorMessage(error: unknown): string {
  return error instanceof Error ? error.message : `unknown error: ${error}`;
}
