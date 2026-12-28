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

export function isInDateRange(date: IsoDate, range: IsoDateRange): boolean {
  return range.from <= date && date <= range.to;
}

export const SERVER_TIME_ZONE = 'UTC';

export function getBrowserTimeZone(): string {
  return Intl.DateTimeFormat().resolvedOptions().timeZone;
}

export function getCurrentDate(timeZone: string): IsoDate {
  // Swedish dates are written like ISO dates.
  return new Date().toLocaleDateString('sv-SE', { timeZone });
}

/** The current month up to today. */
export function getCurrentMonthRange(timeZone: string): IsoDateRange {
  const today = getCurrentDate(timeZone);
  return { from: `${today.slice(0, 7)}-01`, to: today };
}

/** Formats a calendar date in the given locale, e.g. `31.12.2026` in German. */
export function formatDate(date: IsoDate, locale: string): string {
  return new Date(date).toLocaleDateString(locale, { dateStyle: 'medium', timeZone: 'UTC' });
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

/** Formats an ISO timestamp in German, e.g. `Montag, 05.03.2026, 22:05`. */
export function formatDateTime(timestamp: string, timeZone: string): string {
  return new Date(timestamp).toLocaleString('de-DE', { ...FORMAT_OPTIONS, timeZone });
}
