export const ISO_DATE_REGEX = /^\d{4}-\d{2}-\d{2}$/;

export type IsoDate = string;

export function isIsoDate(value: unknown): value is IsoDate {
  return typeof value === 'string' && ISO_DATE_REGEX.test(value);
}

export type IsoDateRange = {
  from: IsoDate;
  to: IsoDate;
};

export function isIsoDateRange(value: unknown): value is IsoDateRange {
  return (
    typeof value === 'object' &&
    value !== null &&
    'from' in value &&
    isIsoDate(value.from) &&
    'to' in value &&
    isIsoDate(value.to)
  );
}

function pad(value: number, length: number): string {
  return value.toString().padStart(length, '0');
}

type DateParts = { year: number; month: string; day: string };

function getCurrentLocalDateParts(): DateParts {
  const now = new Date();
  return {
    year: now.getFullYear(),
    month: pad(now.getMonth() + 1, 2),
    day: pad(now.getDate(), 2),
  };
}

export function getCurrentLocalDate(): string {
  const { year, month, day } = getCurrentLocalDateParts();
  return `${year}-${month}-${day}`;
}

export function getCurrentLocalMonth(): string {
  const { year, month } = getCurrentLocalDateParts();
  return `${year}-${month}`;
}

/** The current month up to today, both in local time. */
export function getCurrentLocalMonthRange(): IsoDateRange {
  return { from: `${getCurrentLocalMonth()}-01`, to: getCurrentLocalDate() };
}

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
