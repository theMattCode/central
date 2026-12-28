import { isServer } from '@solidjs/web';
import { createSignal, isHydrating, onSettled, type Accessor } from 'solid-js';
import { getBrowserTimeZone, SERVER_TIME_ZONE } from '@/utils/datetime/datetime.ts';

/**
 * Time zone for everything that depends on local time: UTC on the server, the time zone of the browser otherwise.
 * The browser takes over the page as the server rendered it, so it switches from UTC right after hydration.
 */
export function useTimeZone(): Accessor<string> {
  const [timeZone, setTimeZone] = createSignal(isServer || isHydrating() ? SERVER_TIME_ZONE : getBrowserTimeZone());
  onSettled(() => void setTimeZone(getBrowserTimeZone()));

  return timeZone;
}
