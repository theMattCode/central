/* @vitest-environment jsdom */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@solidjs/testing-library';
import { KeepScreenOnToggle } from '@/components/KeepScreenOn/KeepScreenOnToggle.tsx';
import { KEEP_SCREEN_ON_STORAGE_KEY, useKeepScreenOn } from '@/components/KeepScreenOn/useKeepScreenOn.ts';

class FakeWakeLock extends EventTarget {
  release = vi.fn(async () => void this.dispatchEvent(new Event('release')));
}

const request = vi.fn<() => Promise<FakeWakeLock>>();
let locks: FakeWakeLock[] = [];
let visibility: DocumentVisibilityState = 'visible';

function setVisibility(state: DocumentVisibilityState) {
  visibility = state;
  document.dispatchEvent(new Event('visibilitychange'));
}

function renderToggle() {
  return render(() => {
    const keepScreenOn = useKeepScreenOn();
    return <KeepScreenOnToggle keepScreenOn={keepScreenOn} />;
  });
}

const findToggle = () => screen.findByRole('switch', { name: 'Keep screen on' });

describe('keep screen on', () => {
  beforeEach(() => {
    locks = [];
    visibility = 'visible';
    localStorage.clear();
    request.mockReset().mockImplementation(async () => {
      const lock = new FakeWakeLock();
      locks.push(lock);
      return lock;
    });
    Object.defineProperty(navigator, 'wakeLock', { configurable: true, value: { request } });
    vi.spyOn(document, 'visibilityState', 'get').mockImplementation(() => visibility);
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
    Reflect.deleteProperty(navigator, 'wakeLock');
  });

  it('is hidden in browsers without support', async () => {
    Reflect.deleteProperty(navigator, 'wakeLock');
    renderToggle();
    await Promise.resolve();

    expect(screen.queryByRole('switch')).toBeNull();
  });

  it('is off by default', async () => {
    renderToggle();

    expect((await findToggle()).getAttribute('aria-checked')).toBe('false');
    expect(request).not.toHaveBeenCalled();
  });

  it('holds the lock while it is on and remembers the choice', async () => {
    renderToggle();
    const toggle = await findToggle();

    fireEvent.click(toggle);
    await screen.findByText('On');
    await vi.waitFor(() => expect(locks).toHaveLength(1));
    expect(toggle.getAttribute('aria-checked')).toBe('true');
    expect(localStorage.getItem(KEEP_SCREEN_ON_STORAGE_KEY)).toBe('true');

    fireEvent.click(toggle);
    await screen.findByText('Off');
    expect(locks[0].release).toHaveBeenCalledOnce();
    expect(localStorage.getItem(KEEP_SCREEN_ON_STORAGE_KEY)).toBe('false');
  });

  it('restores the stored choice', async () => {
    localStorage.setItem(KEEP_SCREEN_ON_STORAGE_KEY, 'true');
    renderToggle();

    await screen.findByText('On');
    expect(request).toHaveBeenCalledOnce();
  });

  it('requests the lock again when the page becomes visible', async () => {
    localStorage.setItem(KEEP_SCREEN_ON_STORAGE_KEY, 'true');
    renderToggle();
    await screen.findByText('On');
    await vi.waitFor(() => expect(locks).toHaveLength(1));

    setVisibility('hidden');
    await locks[0].release();
    expect(request).toHaveBeenCalledOnce();

    setVisibility('visible');
    await vi.waitFor(() => expect(locks).toHaveLength(2));
    expect(screen.getByText('On')).toBeDefined();
  });

  it('shows when the device refuses the lock', async () => {
    request.mockRejectedValue(new DOMException('low battery', 'NotAllowedError'));
    renderToggle();

    fireEvent.click(await findToggle());

    await screen.findByText('Blocked');
  });

  it('releases a lock that arrives after switching off', async () => {
    const lock = new FakeWakeLock();
    let grant!: (lock: FakeWakeLock) => void;
    request.mockReturnValue(new Promise((resolve) => (grant = resolve)));
    renderToggle();
    const toggle = await findToggle();

    fireEvent.click(toggle);
    fireEvent.click(toggle);
    grant(lock);

    await vi.waitFor(() => expect(lock.release).toHaveBeenCalledOnce());
  });

  it('releases the lock on unmount', async () => {
    localStorage.setItem(KEEP_SCREEN_ON_STORAGE_KEY, 'true');
    const { unmount } = renderToggle();
    await screen.findByText('On');
    await vi.waitFor(() => expect(locks).toHaveLength(1));

    unmount();

    expect(locks[0].release).toHaveBeenCalledOnce();
  });
});
