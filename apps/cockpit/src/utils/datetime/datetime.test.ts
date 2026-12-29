import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  addMonths,
  formatDateTime,
  formatMonth,
  getCurrentDate,
  getMonthRange,
  isInDateRange,
} from '@/utils/datetime/datetime.ts';

describe('datetime', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('returns the current date in the given time zone', () => {
    vi.setSystemTime('2026-05-31T23:30:00Z');

    expect(getCurrentDate('UTC')).toBe('2026-05-31');
    expect(getCurrentDate('Europe/Berlin')).toBe('2026-06-01');
  });

  it.each([
    ['2026-11-30', { from: '2026-11-01', to: '2026-11-30' }],
    ['2026-12-01', { from: '2026-12-01', to: '2026-12-31' }],
    ['2027-02-10', { from: '2027-02-01', to: '2027-02-28' }],
    ['2028-02-10', { from: '2028-02-01', to: '2028-02-29' }],
  ])('returns the whole month of %s', (date, range) => {
    expect(getMonthRange(date)).toEqual(range);
  });

  it.each([
    ['2026-12-01', 1, '2027-01-01'],
    ['2027-01-01', -1, '2026-12-01'],
    ['2026-05-31', 1, '2026-06-01'],
  ])('moves %s by %i month to the first day %s', (date, months, expected) => {
    expect(addMonths(date, months)).toBe(expected);
  });

  it('formats a month in the given locale', () => {
    expect(formatMonth('2026-03-01', 'de-DE')).toBe('März 2026');
    expect(formatMonth('2026-03-31', 'en-US')).toBe('March 2026');
  });

  it.each([
    ['2026-11-30', false],
    ['2026-12-01', true],
    ['2026-12-28', true],
    ['2026-12-29', false],
  ])('checks whether %s is in the range', (date, expected) => {
    expect(isInDateRange(date, { from: '2026-12-01', to: '2026-12-28' })).toBe(expected);
  });

  it('formats a timestamp in the given time zone', () => {
    expect(formatDateTime('2026-12-28T23:05:00Z', 'UTC')).toBe('Montag, 28.12.2026, 23:05');
    expect(formatDateTime('2026-12-28T23:05:00Z', 'Europe/Berlin')).toBe('Dienstag, 29.12.2026, 00:05');
  });
});
