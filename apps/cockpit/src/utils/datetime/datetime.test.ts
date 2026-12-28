import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { formatDateTime, getCurrentDate, getCurrentMonthRange, isInDateRange } from '@/utils/datetime/datetime.ts';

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

  it('starts the range on the first day of the month in the given time zone', () => {
    vi.setSystemTime('2026-11-30T23:30:00Z');

    expect(getCurrentMonthRange('UTC')).toEqual({ from: '2026-11-01', to: '2026-11-30' });
    expect(getCurrentMonthRange('Europe/Berlin')).toEqual({ from: '2026-12-01', to: '2026-12-01' });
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
