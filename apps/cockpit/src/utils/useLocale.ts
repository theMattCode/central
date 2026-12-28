import { isServer } from '@solidjs/web';
import { createSignal, isHydrating, onSettled, type Accessor } from 'solid-js';

export const SERVER_LOCALE = 'de-DE';

/**
 * Locale of the user: German on the server, the preferred language of the browser otherwise.
 * The browser takes over the page as the server rendered it, so it switches right after hydration.
 */
export function useLocale(): Accessor<string> {
  const [locale, setLocale] = createSignal(isServer || isHydrating() ? SERVER_LOCALE : navigator.language);
  onSettled(() => void setLocale(navigator.language));

  return locale;
}
