import { renderToStream, type JSX } from '@solidjs/web';
import { createMemo } from 'solid-js';

type ServerRender = { html: string; unhandledRejections: unknown[] };

/**
 * Renders a page with Solid's server renderer and collects the unhandled rejections that would terminate the server.
 *
 * Something else holds back the shell, like a route that is still loading. Meanwhile Solid has no handlers on its
 * streamed promises, unless every loading boundary settled. `settlePending` runs after rejections were reported.
 */
export async function renderWithBlockedShell(
  page: () => JSX.Element,
  settlePending: () => void = () => {},
): Promise<ServerRender> {
  const unhandledRejections: unknown[] = [];
  const onUnhandledRejection = (reason: unknown) => void unhandledRejections.push(reason);
  process.on('unhandledRejection', onUnhandledRejection);

  try {
    let unblockShell = () => {};
    const blocker = new Promise<string>((resolve) => (unblockShell = () => resolve('Shell')));
    const html = Promise.resolve(
      renderToStream(() => (
        <main>
          <Shell blocker={blocker} />
          {page()}
        </main>
      )),
    );

    // Node reports unhandled rejections once the microtask queue is drained.
    await nextMacrotask();
    unblockShell();
    settlePending();

    return { html: await html, unhandledRejections };
  } finally {
    await nextMacrotask();
    process.off('unhandledRejection', onUnhandledRejection);
  }
}

/** Reads async data outside of a loading boundary, which blocks the shell. */
function Shell(props: { blocker: Promise<string> }) {
  const text = createMemo(() => props.blocker);
  return <h1>{text()}</h1>;
}

function nextMacrotask(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve));
}
