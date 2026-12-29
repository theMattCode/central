import { createSignal, onSettled, type Accessor } from 'solid-js';
import { toErrorMessage } from '@/utils/errors.ts';
import { createLogger } from '@/utils/log.ts';

export const KEEP_SCREEN_ON_STORAGE_KEY = 'central.keep-screen-on';

const getLogger = createLogger('keep-screen-on');

export type KeepScreenOn = {
  /** False during server rendering and in browsers without the Screen Wake Lock API. */
  isSupported: Accessor<boolean>;
  isEnabled: Accessor<boolean>;
  /** True if it is enabled, but the device refuses it, for example to save battery. */
  isBlocked: Accessor<boolean>;
  toggle: () => void;
};

/** Keeps the screen on while the page is visible. The choice is stored per device and is off by default. */
export function useKeepScreenOn(): KeepScreenOn {
  const [isSupported, setIsSupported] = createSignal(false);
  const [isEnabled, setIsEnabled] = createSignal(false);
  const [isBlocked, setIsBlocked] = createSignal(false);

  // Plain variables, because the asynchronous code below needs the latest value and not the last rendered one.
  let isWanted = false;
  let isRequesting = false;
  let wakeLock: WakeLockSentinel | undefined;

  const isVisible = () => document.visibilityState === 'visible';

  const acquire = async () => {
    if (!isWanted || isRequesting || wakeLock || !isVisible()) return;

    isRequesting = true;
    try {
      const lock = await navigator.wakeLock.request('screen');
      if (!isWanted) {
        void lock.release();
        return;
      }

      wakeLock = lock;
      setIsBlocked(false);
      // The browser releases the lock when the page is hidden, and the device may do so at any time.
      lock.addEventListener('release', () => {
        // A lock that was given up by `releaseLock` may already have a successor.
        if (wakeLock !== lock) return;
        wakeLock = undefined;
        setIsBlocked(isWanted && isVisible());
      });
    } catch (error) {
      setIsBlocked(isWanted && isVisible());
      getLogger().warn('wake-lock-refused', { reason: toErrorMessage(error) });
    } finally {
      isRequesting = false;
    }
  };

  /** Forgets the lock right away, so that a new one can be requested while the release is still pending. */
  const releaseLock = () => {
    const lock = wakeLock;
    wakeLock = undefined;
    void lock?.release();
  };

  const apply = (enabled: boolean) => {
    isWanted = enabled;
    setIsEnabled(enabled);
    if (enabled) {
      void acquire();
    } else {
      setIsBlocked(false);
      releaseLock();
    }
  };

  onSettled(() => {
    if (!('wakeLock' in navigator)) return;

    const onVisibilityChange = () => void acquire();

    setIsSupported(true);
    apply(localStorage.getItem(KEEP_SCREEN_ON_STORAGE_KEY) === 'true');
    document.addEventListener('visibilitychange', onVisibilityChange);

    return () => {
      document.removeEventListener('visibilitychange', onVisibilityChange);
      isWanted = false;
      releaseLock();
    };
  });

  return {
    isSupported,
    isEnabled,
    isBlocked,
    toggle: () => {
      const enabled = !isWanted;
      localStorage.setItem(KEEP_SCREEN_ON_STORAGE_KEY, String(enabled));
      apply(enabled);
    },
  };
}
