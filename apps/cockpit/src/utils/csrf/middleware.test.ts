import { csrfSymbol } from '@tanstack/solid-start';
import { describe, expect, it, vi } from 'vitest';
import { csrfMiddleware } from '@/utils/csrf/middleware.ts';

const ORIGIN = 'http://cockpit.example:3000';
const PATHNAME = '/_serverFn/abc';
const METHODS = ['GET', 'POST'] as const;

type HandlerType = 'serverFn' | 'router';
type HeaderMap = Record<string, string>;
type CsrfContext = Parameters<NonNullable<typeof csrfMiddleware.options.server>>[0];

async function runCsrf(headers: HeaderMap, method = 'POST', handlerType: HandlerType = 'serverFn') {
  const request = new Request(`${ORIGIN}${PATHNAME}`, { method, headers });
  const allowed = { request, pathname: PATHNAME, context: {}, response: new Response('ok') };
  const next = vi.fn(() => allowed);
  const ctx = { request, pathname: PATHNAME, context: {}, handlerType, next } as unknown as CsrfContext;
  const result: unknown = await csrfMiddleware.options.server!(ctx);
  return { result, next, allowed };
}

async function expectAllowed(headers: HeaderMap, method?: string, handlerType?: HandlerType) {
  const { result, next, allowed } = await runCsrf(headers, method, handlerType);
  expect(next).toHaveBeenCalledOnce();
  expect(result).toBe(allowed);
}

async function expectRejected(headers: HeaderMap, method?: string) {
  const { result, next } = await runCsrf(headers, method);
  expect(next).not.toHaveBeenCalled();
  expect(result).toBeInstanceOf(Response);
  const response = result as Response;
  expect(response.status).toBe(403);
  expect(await response.text()).toBe('Forbidden');
}

describe.each(METHODS)('csrfMiddleware for a %s server function', (method) => {
  it('passes a same-origin request', async () => {
    await expectAllowed({ 'Sec-Fetch-Site': 'same-origin' }, method);
  });

  it.each(['cross-site', 'same-site', 'none', 'unknown'])('rejects Sec-Fetch-Site %s', async (fetchSite) => {
    await expectRejected({ 'Sec-Fetch-Site': fetchSite }, method);
  });

  it('decides on Sec-Fetch-Site before Origin', async () => {
    await expectRejected({ 'Sec-Fetch-Site': 'cross-site', Origin: ORIGIN }, method);
  });

  it.each<HeaderMap>([{ Origin: ORIGIN }, { Origin: ORIGIN, Referer: 'https://evil.example/' }])(
    'falls back to an Origin equal to the request origin: %o',
    async (headers) => {
      await expectAllowed(headers, method);
    },
  );

  it.each<HeaderMap>([
    { Origin: 'https://evil.example' },
    // The production case: behind Tailscale Serve and Nginx the request URL is http:// while the browser is on https://.
    { Origin: 'https://cockpit.example:3000' },
    { Origin: 'http://cockpit.example:4000' },
    { Origin: 'null' },
    { Origin: 'https://evil.example', Referer: `${ORIGIN}/finance/accounts` },
  ])('rejects any other Origin: %o', async (headers) => {
    await expectRejected(headers, method);
  });

  it.each([ORIGIN, `${ORIGIN}/finance/accounts`, `${ORIGIN}?a=1`, `${ORIGIN}#x`])(
    'falls back to a Referer on the request origin: %s',
    async (referer) => {
      await expectAllowed({ Referer: referer }, method);
    },
  );

  it.each(['https://evil.example/', `${ORIGIN}.evil.example/`, 'https://cockpit.example:3000/'])(
    'rejects a foreign Referer: %s',
    async (referer) => {
      await expectRejected({ Referer: referer }, method);
    },
  );

  it('rejects a request without any origin signal', async () => {
    await expectRejected({}, method);
  });
});

describe('csrfMiddleware for page requests', () => {
  it.each<HeaderMap>([
    { 'Sec-Fetch-Site': 'cross-site' },
    { 'Sec-Fetch-Site': 'none' },
    { Origin: 'https://evil.example' },
    { Referer: 'https://evil.example/' },
    {},
  ])('does not check %o', async (headers) => {
    await expectAllowed(headers, 'GET', 'router');
  });
});

describe('csrfMiddleware marker', () => {
  it('is recognised by TanStack Start as its CSRF middleware', () => {
    expect(csrfSymbol in csrfMiddleware).toBe(true);
  });
});
