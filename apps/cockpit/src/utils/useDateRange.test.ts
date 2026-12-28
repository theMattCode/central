import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useDateRange } from '@/utils/useDateRange.ts';

describe('useDateRange', () => {
  beforeEach(() => {
    vi.stubEnv('TZ', 'Europe/Berlin');
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllEnvs();
  });

  it('starts on the first day of the local month', () => {
    vi.setSystemTime('2026-12-28T12:00:00+01:00');

    expect(useDateRange().dateRange).toEqual({ from: '2026-12-01', to: '2026-12-28' });
  });

  it('includes the local day right after midnight', () => {
    vi.setSystemTime('2026-12-01T00:30:00+01:00');

    expect(useDateRange().dateRange).toEqual({ from: '2026-12-01', to: '2026-12-01' });
  });
});
