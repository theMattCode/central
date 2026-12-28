import { toErrorMessage } from '@/utils/formatting.ts';

/** Outcome of an async request as a value, so a failure does not reject. */
export type AsyncResult<T> = { value: T; error: undefined } | { value: undefined; error: Error };

/**
 * Turns a rejection into a resolved result. Every async source that is read during server rendering needs this:
 * Solid's stream renderer attaches its handlers to the source's promise only once the shell is ready, so a request that
 * fails earlier is an unhandled rejection and terminates the server process.
 *
 * Render the result with `ResultBoundary` inside of `Loading`: an error that reaches `Loading` rejects its stream
 * fragment the same way.
 *
 * The result is serialized into the page for hydration, so its error only carries the message. `onError` receives the
 * original error for logging. If it throws, the result still does not reject.
 */
export async function toAsyncResult<T>(
  request: () => Promise<T>,
  onError: (error: unknown) => void,
): Promise<AsyncResult<T>> {
  try {
    return { value: await request(), error: undefined };
  } catch (error) {
    try {
      onError(error);
    } catch (reportingError) {
      console.error(reportingError);
    }
    return { value: undefined, error: new Error(toErrorMessage(error)) };
  }
}

/** Returns the value of a result or throws its error into the surrounding error boundary. */
export function unwrapResult<T>(result: AsyncResult<T>): T {
  if (result.error) throw result.error;
  return result.value;
}
