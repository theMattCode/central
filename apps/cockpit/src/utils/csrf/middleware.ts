import { createCsrfMiddleware } from '@tanstack/solid-start';

/**
 * Rejects server function requests that do not come from the Cockpit's own origin with `403 Forbidden`.
 *
 * Page requests and server functions called during server rendering are not checked.
 */
export const csrfMiddleware = createCsrfMiddleware({
  filter: (ctx) => ctx.handlerType === 'serverFn',
});
