import { handleServerFunctionRequest, registerServerReference } from '@solidjs/web/server-functions/server';
import { provideRequestEvent } from '@solidjs/web/storage';
import { serve } from 'srvx/node';
import { afterEach, describe, expect, it, vi } from 'vitest';

describe('server functions behind srvx', () => {
  let server: ReturnType<typeof serve> | undefined;

  afterEach(async () => {
    await server?.close(true);
    server = undefined;
  });

  // Solid 2.0.0-rc.7 could not copy the request wrapper of srvx and answered every call with a body with status 400.
  it('reads the body of a POST request', async () => {
    const createAccount = vi.fn(async (input: unknown) => input);
    registerServerReference('create-account', createAccount);
    server = serve({
      port: 0,
      hostname: '127.0.0.1',
      silent: true,
      fetch: (request) => handleServerFunctionRequest(request, { csrf: false, provideEvent: provideRequestEvent }),
    });
    await server.ready();

    const response = await fetch(new URL('/_server/data/create-account', server.url), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Server-Function-Format': '8' },
      body: JSON.stringify([{ name: 'Giro' }]),
    });

    expect(response.status).toBe(200);
    expect(createAccount).toHaveBeenCalledWith({ name: 'Giro' });
  });
});
