export function formatIsoHour(timeIso: string): string {
  const timeToken = timeIso.split('T')[1];

  return timeToken?.slice(0, 5) ?? timeIso;
}

const FORMAT_OPTIONS: Intl.DateTimeFormatOptions = {
  weekday: 'long',
  day: '2-digit',
  month: '2-digit',
  year: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
  hour12: false,
};

/**
 * Formats an ISO timestamp in German, e.g. `Montag, 05.03.2026, 22:05`. Locale and time zone do not depend on the
 * runtime, so the server renders the same text as the browser.
 */
export function formatDateTime(timestamp: string, timeZone = 'Europe/Berlin'): string {
  return new Date(timestamp).toLocaleString('de-DE', { ...FORMAT_OPTIONS, timeZone });
}

export function toErrorMessage(error: unknown): string {
  return error instanceof Error ? error.message : `unknown error: ${error}`;
}
