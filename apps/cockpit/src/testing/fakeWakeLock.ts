import { vi } from 'vitest';

export class FakeWakeLock extends EventTarget {
  release = vi.fn(async () => this.finishRelease());

  /** Fires the event that tells that the lock is gone, no matter who released it. */
  finishRelease(): void {
    this.dispatchEvent(new Event('release'));
  }
}

/** Installs a Screen Wake Lock API that grants every request, on a visible page. */
export function installFakeWakeLock() {
  let visibility: DocumentVisibilityState = 'visible';
  const locks: FakeWakeLock[] = [];
  const request = vi.fn(async () => {
    const lock = new FakeWakeLock();
    locks.push(lock);
    return lock;
  });
  const visibilityState = vi.spyOn(document, 'visibilityState', 'get').mockImplementation(() => visibility);
  Object.defineProperty(navigator, 'wakeLock', { configurable: true, value: { request } });

  return {
    locks,
    request,
    setVisibility: (state: DocumentVisibilityState) => {
      visibility = state;
      document.dispatchEvent(new Event('visibilitychange'));
    },
    uninstall: () => {
      visibilityState.mockRestore();
      Reflect.deleteProperty(navigator, 'wakeLock');
    },
  };
}
