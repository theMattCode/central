import { captureException } from '@sentry/core';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { RejectedInputError } from '@/utils/backend.ts';
import { reportErrors } from '@/utils/sentry/middleware.ts';

vi.mock('@sentry/core', () => ({ captureException: vi.fn() }));

describe('reportErrors', () => {
  beforeEach(() => {
    vi.mocked(captureException).mockClear();
  });

  it('reports an error and passes it on', async () => {
    const error = new Error('backend unavailable');

    await expect(reportErrors('test', () => Promise.reject(error))).rejects.toBe(error);

    expect(captureException).toHaveBeenCalledExactlyOnceWith(error, { mechanism: { type: 'test', handled: false } });
  });

  it('passes on rejected input without reporting it', async () => {
    const error = new RejectedInputError('Field amount must be between 0.01 and 999999999.99');

    await expect(reportErrors('test', () => Promise.reject(error))).rejects.toBe(error);

    expect(captureException).not.toHaveBeenCalled();
  });
});
