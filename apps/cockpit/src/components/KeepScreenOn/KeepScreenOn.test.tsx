/* @vitest-environment jsdom */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@solidjs/testing-library';
import { KeepScreenOnToggle } from '@/components/KeepScreenOn/KeepScreenOnToggle.tsx';
import { KEEP_SCREEN_ON_STORAGE_KEY, useKeepScreenOn } from '@/components/KeepScreenOn/useKeepScreenOn.ts';
import { FakeWakeLock, installFakeWakeLock } from '@/testing/fakeWakeLock.ts';

let wakeLock: ReturnType<typeof installFakeWakeLock>;

function renderToggle() {
  return render(() => {
    const keepScreenOn = useKeepScreenOn();
    return <KeepScreenOnToggle keepScreenOn={keepScreenOn} />;
  });
}

const findToggle = () => screen.findByRole('switch', { name: 'Keep screen on' });

/** Renders the switch, turns it on and waits until it holds a lock. */
async function renderSwitchedOn() {
  const view = renderToggle();
  const toggle = await findToggle();
  fireEvent.click(toggle);
  await screen.findByText('On');
  await vi.waitFor(() => expect(wakeLock.locks).toHaveLength(1));
  return { ...view, toggle };
}

/** Lets the next request wait until the test answers it. */
function holdNextRequest() {
  let grant!: (lock: FakeWakeLock) => void;
  let refuse!: (error: Error) => void;
  wakeLock.request.mockReturnValueOnce(
    new Promise((resolve, reject) => {
      grant = resolve;
      refuse = reject;
    }),
  );
  return { grant, refuse };
}

const refusal = () => new DOMException('low battery', 'NotAllowedError');
const settle = () => new Promise((resolve) => setTimeout(resolve));

describe('keep screen on', () => {
  beforeEach(() => {
    localStorage.clear();
    wakeLock = installFakeWakeLock();
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
  });

  afterEach(() => {
    cleanup();
    wakeLock.uninstall();
    vi.restoreAllMocks();
  });

  it('is hidden in browsers without support', async () => {
    wakeLock.uninstall();
    renderToggle();
    await settle();

    expect(screen.queryByRole('switch')).toBeNull();
  });

  it('is off by default', async () => {
    renderToggle();

    expect((await findToggle()).getAttribute('aria-checked')).toBe('false');
    expect(wakeLock.request).not.toHaveBeenCalled();
  });

  it('holds the lock while it is on and remembers the choice', async () => {
    const { toggle } = await renderSwitchedOn();
    expect(toggle.getAttribute('aria-checked')).toBe('true');
    expect(localStorage.getItem(KEEP_SCREEN_ON_STORAGE_KEY)).toBe('true');

    fireEvent.click(toggle);
    await screen.findByText('Off');
    expect(wakeLock.locks[0].release).toHaveBeenCalledOnce();
    expect(localStorage.getItem(KEEP_SCREEN_ON_STORAGE_KEY)).toBe('false');
  });

  it('restores the stored choice', async () => {
    localStorage.setItem(KEEP_SCREEN_ON_STORAGE_KEY, 'true');
    renderToggle();

    await screen.findByText('On');
    expect(wakeLock.request).toHaveBeenCalledOnce();
  });

  it('works without remembering the choice when storage is not accessible', async () => {
    const storage = vi.spyOn(window, 'localStorage', 'get').mockImplementation(() => {
      throw new DOMException('denied', 'SecurityError');
    });

    const { toggle } = await renderSwitchedOn();

    fireEvent.click(toggle);
    await screen.findByText('Off');
    expect(storage).toHaveBeenCalled();
  });

  describe('visibility', () => {
    it('requests the lock again when the page becomes visible', async () => {
      await renderSwitchedOn();

      wakeLock.setVisibility('hidden');
      wakeLock.locks[0].finishRelease();
      await settle();
      expect(screen.queryByText('Blocked')).toBeNull();

      wakeLock.setVisibility('visible');
      await vi.waitFor(() => expect(wakeLock.locks).toHaveLength(2));
      expect(screen.getByText('On')).toBeDefined();
    });

    it('does not request a lock while the page is hidden', async () => {
      localStorage.setItem(KEEP_SCREEN_ON_STORAGE_KEY, 'true');
      wakeLock.setVisibility('hidden');
      renderToggle();
      await screen.findByText('On');
      wakeLock.setVisibility('hidden');
      expect(wakeLock.request).not.toHaveBeenCalled();

      wakeLock.setVisibility('visible');
      await vi.waitFor(() => expect(wakeLock.locks).toHaveLength(1));
    });

    it('tries again if the page became visible before a request was refused', async () => {
      const { refuse } = holdNextRequest();
      renderToggle();
      fireEvent.click(await findToggle());

      wakeLock.setVisibility('hidden');
      wakeLock.setVisibility('visible');
      refuse(refusal());

      await vi.waitFor(() => expect(wakeLock.locks).toHaveLength(1));
      await settle();
      expect(screen.getByText('On')).toBeDefined();
    });

    it('tries again if the page became visible before the lock was released', async () => {
      await renderSwitchedOn();

      wakeLock.setVisibility('hidden');
      wakeLock.setVisibility('visible');
      wakeLock.locks[0].finishRelease();

      await vi.waitFor(() => expect(wakeLock.locks).toHaveLength(2));
      await settle();
      expect(screen.getByText('On')).toBeDefined();
    });

    it('tries only once more if the device keeps refusing', async () => {
      const { refuse } = holdNextRequest();
      renderToggle();
      fireEvent.click(await findToggle());
      wakeLock.request.mockRejectedValue(refusal());

      wakeLock.setVisibility('hidden');
      wakeLock.setVisibility('visible');
      refuse(refusal());

      await screen.findByText('Blocked');
      await settle();
      expect(wakeLock.request).toHaveBeenCalledTimes(2);
    });
  });

  describe('blocked by the device', () => {
    it('shows and announces a refused request', async () => {
      wakeLock.request.mockRejectedValue(refusal());
      renderToggle();
      const toggle = await findToggle();
      const announcement = screen.getByRole('status');
      const icon = toggle.querySelector('svg')?.innerHTML;
      expect(announcement.textContent).toBe('');

      fireEvent.click(toggle);

      await screen.findByText('Blocked');
      expect(announcement.textContent).toContain('Blocked by the device');
      // The collapsed navigation shows nothing but the icon.
      expect(toggle.querySelector('svg')?.innerHTML).not.toBe(icon);
    });

    it('shows a lock that the device takes away', async () => {
      await renderSwitchedOn();

      wakeLock.locks[0].finishRelease();

      await screen.findByText('Blocked');
      expect(wakeLock.request).toHaveBeenCalledOnce();
    });

    it('recovers when the page becomes visible again', async () => {
      wakeLock.request.mockRejectedValueOnce(refusal());
      renderToggle();
      fireEvent.click(await findToggle());
      await screen.findByText('Blocked');

      wakeLock.setVisibility('hidden');
      wakeLock.setVisibility('visible');

      await screen.findByText('On');
      expect(screen.getByRole('status').textContent).toBe('');
    });

    it('recovers when it is switched off', async () => {
      wakeLock.request.mockRejectedValueOnce(refusal());
      renderToggle();
      const toggle = await findToggle();
      fireEvent.click(toggle);
      await screen.findByText('Blocked');

      fireEvent.click(toggle);

      await screen.findByText('Off');
    });
  });

  describe('pending requests and releases', () => {
    it('releases a lock that arrives after switching off', async () => {
      const lock = new FakeWakeLock();
      const { grant } = holdNextRequest();
      renderToggle();
      const toggle = await findToggle();

      fireEvent.click(toggle);
      fireEvent.click(toggle);
      grant(lock);

      await vi.waitFor(() => expect(lock.release).toHaveBeenCalledOnce());
    });

    it('requests a new lock when switched on again during a pending release', async () => {
      const { toggle } = await renderSwitchedOn();
      const [first] = wakeLock.locks;
      first.release.mockImplementation(async () => undefined);

      fireEvent.click(toggle);
      fireEvent.click(toggle);
      await vi.waitFor(() => expect(wakeLock.locks).toHaveLength(2));
      first.finishRelease();
      await settle();

      expect(screen.getByText('On')).toBeDefined();

      fireEvent.click(toggle);
      expect(wakeLock.locks[1].release).toHaveBeenCalledOnce();
    });

    it('requests a new lock when switched on again while a late lock is released', async () => {
      const late = new FakeWakeLock();
      late.release.mockReturnValue(new Promise(() => undefined));
      const { grant } = holdNextRequest();
      renderToggle();
      const toggle = await findToggle();
      fireEvent.click(toggle);
      fireEvent.click(toggle);
      grant(late);
      await vi.waitFor(() => expect(late.release).toHaveBeenCalledOnce());

      fireEvent.click(toggle);

      await vi.waitFor(() => expect(wakeLock.locks).toHaveLength(1));
    });
  });

  describe('unmount', () => {
    it('releases the lock and stops listening', async () => {
      const { unmount } = await renderSwitchedOn();

      const removeListener = vi.spyOn(document, 'removeEventListener');
      unmount();

      expect(wakeLock.locks[0].release).toHaveBeenCalledOnce();
      expect(removeListener).toHaveBeenCalledWith('visibilitychange', expect.any(Function));
    });

    it('releases a lock that arrives afterwards', async () => {
      const lock = new FakeWakeLock();
      const { grant } = holdNextRequest();
      const { unmount } = renderToggle();
      fireEvent.click(await findToggle());

      unmount();
      grant(lock);

      await vi.waitFor(() => expect(lock.release).toHaveBeenCalledOnce());
    });
  });
});
