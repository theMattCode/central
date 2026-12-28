import { afterEach, describe, expect, it, vi } from 'vitest';
import { fetchJson, RejectedInputError } from '@/utils/backend.ts';

describe('fetchJson', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it.each([400, 409])('marks a backend response with status %i as rejected input', async (status) => {
    respondWith(status);

    const error = await fetchJson(new URL('http://backend')).catch((reason: unknown) => reason);

    expect(error).toBeInstanceOf(RejectedInputError);
    expect((error as Error).message).toBe('backend message');
  });

  it.each([404, 500, 502])('keeps a backend response with status %i a normal error', async (status) => {
    respondWith(status);

    const error = await fetchJson(new URL('http://backend')).catch((reason: unknown) => reason);

    expect(error).not.toBeInstanceOf(RejectedInputError);
    expect((error as Error).message).toBe('backend message');
  });
});

function respondWith(status: number) {
  const body = JSON.stringify({ error: { message: 'backend message' } });
  vi.stubGlobal('fetch', async () => new Response(body, { status }));
}
