import { describe, expect, it, vi } from 'vitest';
import { toAsyncResult, unwrapResult } from '@/utils/asyncResult.ts';

describe('toAsyncResult', () => {
  it('resolves to the value of a successful request', async () => {
    const onError = vi.fn();

    const result = await toAsyncResult(async () => 'data', onError);

    expect(unwrapResult(result)).toBe('data');
    expect(result.error).toBeUndefined();
    expect(onError).not.toHaveBeenCalled();
  });

  it('reports the original error once and exposes only its message', async () => {
    const original = Object.assign(new TypeError('fetch failed', { cause: new Error('connect 10.0.0.5:8080') }), {
      address: '10.0.0.5',
    });
    const onError = vi.fn();

    const result = await toAsyncResult(() => Promise.reject(original), onError);

    expect(onError).toHaveBeenCalledExactlyOnceWith(original);
    expect(result.error?.message).toBe('fetch failed');
    expect(result.error?.cause).toBeUndefined();
    expect(result.error).not.toHaveProperty('address');
    expect(() => unwrapResult(result)).toThrow('fetch failed');
  });

  it('does not reject if reporting the error fails', async () => {
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {});
    const reportingError = new Error('logger failed');

    const result = await toAsyncResult(
      () => Promise.reject(new Error('request failed')),
      () => {
        throw reportingError;
      },
    );

    expect(result.error?.message).toBe('request failed');
    expect(consoleError).toHaveBeenCalledWith(reportingError);
    consoleError.mockRestore();
  });

  it('handles requests that throw synchronously or reject with something else than an error', async () => {
    const thrown = await toAsyncResult(
      () => {
        throw new Error('invalid url');
      },
      () => {},
    );
    const rejected = await toAsyncResult(
      () => Promise.reject('offline'),
      () => {},
    );

    expect(thrown.error?.message).toBe('invalid url');
    expect(rejected.error?.message).toContain('offline');
  });
});
