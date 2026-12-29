import { captureException } from '@sentry/core';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { startInstance } from '@/start.ts';
import { csrfMiddleware } from '@/utils/csrf/middleware.ts';
import { sentryRequestMiddleware } from '@/utils/sentry/middleware.ts';

vi.mock('@sentry/core', () => ({ captureException: vi.fn() }));

const ORIGIN = 'http://cockpit.example:3000';
const PATHNAME = '/_serverFn/abc';

type RequestMiddleware = typeof csrfMiddleware | typeof sentryRequestMiddleware;
type RequestContext = { request: Request; pathname: string; context: object; handlerType: 'serverFn' | 'router' };

/** Runs the request middleware in array order, as createStartHandler does, and ends with `terminal`. */
function runRequestMiddleware(
  middlewares: ReadonlyArray<RequestMiddleware>,
  ctx: RequestContext,
  terminal: () => unknown,
): Promise<unknown> {
  const servers = middlewares.map((middleware) => middleware.options.server!);
  const run = async (index: number): Promise<unknown> => {
    const server = servers[index] as unknown as ((ctx: object) => unknown) | undefined;
    if (!server) {
      return terminal();
    }
    return server({ ...ctx, next: () => run(index + 1) });
  };
  return run(0);
}

function serverFnContext(fetchSite: string): RequestContext {
  const request = new Request(`${ORIGIN}${PATHNAME}`, { method: 'POST', headers: { 'Sec-Fetch-Site': fetchSite } });
  return { request, pathname: PATHNAME, context: {}, handlerType: 'serverFn' };
}

async function getRequestMiddleware(): Promise<ReadonlyArray<RequestMiddleware>> {
  const { requestMiddleware } = await startInstance.getOptions();
  return (requestMiddleware ?? []) as ReadonlyArray<RequestMiddleware>;
}

describe('startInstance request middleware', () => {
  beforeEach(() => {
    vi.mocked(captureException).mockClear();
  });

  it('runs the CSRF check before Sentry', async () => {
    const requestMiddleware = await getRequestMiddleware();

    expect(requestMiddleware).toHaveLength(2);
    expect(requestMiddleware[0]).toBe(csrfMiddleware);
    expect(requestMiddleware[1]).toBe(sentryRequestMiddleware);
  });

  it('rejects a cross-site server function call without reporting it', async () => {
    const terminal = vi.fn();

    const result = await runRequestMiddleware(await getRequestMiddleware(), serverFnContext('cross-site'), terminal);

    expect(result).toBeInstanceOf(Response);
    expect((result as Response).status).toBe(403);
    expect(await (result as Response).text()).toBe('Forbidden');
    expect(terminal).not.toHaveBeenCalled();
    expect(captureException).not.toHaveBeenCalled();
  });

  it('still reports errors of same-origin server function calls', async () => {
    const error = new Error('handler failed');

    await expect(
      runRequestMiddleware(await getRequestMiddleware(), serverFnContext('same-origin'), () => Promise.reject(error)),
    ).rejects.toBe(error);

    expect(captureException).toHaveBeenCalledExactlyOnceWith(error, {
      mechanism: { type: 'auto.middleware.tanstackstart.request', handled: false },
    });
  });
});
