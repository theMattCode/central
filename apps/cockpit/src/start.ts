import { createStart } from '@tanstack/solid-start';
import { csrfMiddleware } from '@/utils/csrf/middleware.ts';
import { sentryFunctionMiddleware, sentryRequestMiddleware } from '@/utils/sentry/middleware.ts';

export const startInstance = createStart(() => ({
  // The CSRF check runs first, so rejected requests reach neither Sentry nor a handler.
  requestMiddleware: [csrfMiddleware, sentryRequestMiddleware],
  functionMiddleware: [sentryFunctionMiddleware],
}));
