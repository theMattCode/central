import { Errored, Show, type Accessor, type ParentProps } from 'solid-js';
import type { JSX } from '@solidjs/web';

type ResultBoundaryProps = ParentProps<{
  /** Error of the async result the children read, see `toAsyncResult`. */
  error: Error | undefined;
  /**
   * Call `error` inside of the JSX: the fallback is rendered once and stays while one error replaces another.
   * `reset` renders the children again after they threw.
   */
  fallback: (error: Accessor<unknown>, reset: () => void) => JSX.Element;
}>;

/**
 * Shows the fallback for a failed async result and for errors thrown by the children. Place it inside of `Loading`.
 *
 * The failed result is rendered as a value because a hydrated `Errored` replays the server's error without tracking
 * the data, so it would keep showing the error after a successful refresh.
 */
export function ResultBoundary(props: ResultBoundaryProps) {
  return (
    <Errored fallback={(error, reset) => props.fallback(error, reset)}>
      <Show when={props.error} fallback={props.children}>
        {(error) => props.fallback(error, () => {})}
      </Show>
    </Errored>
  );
}
