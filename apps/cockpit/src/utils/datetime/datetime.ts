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

/** The first day of the month that is `months` after the month of `date`. */
export function addMonths(date: IsoDate, months: number): IsoDate {
  const [year, month] = date.split('-').map(Number);
  return new Date(Date.UTC(year, month - 1 + months, 1)).toISOString().slice(0, 10);
}

/** The first and the last day of the month of `date`. */
export function getMonthRange(date: IsoDate): IsoDateRange {
  const [year, month] = date.split('-').map(Number);
  // Day 0 is the last day of the month before.
  return { from: addMonths(date, 0), to: new Date(Date.UTC(year, month, 0)).toISOString().slice(0, 10) };
}

/** Formats a calendar date in the given locale, e.g. `31.12.2026` in German. */
export function formatDate(date: IsoDate, locale: string): string {
  return new Date(date).toLocaleDateString(locale, { dateStyle: 'medium', timeZone: 'UTC' });
}

/** Formats the month of a calendar date in the given locale, e.g. `Dezember 2026` in German. */
export function formatMonth(date: IsoDate, locale: string): string {
  return new Date(date).toLocaleDateString(locale, { month: 'long', year: 'numeric', timeZone: 'UTC' });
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
