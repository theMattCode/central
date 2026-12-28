import { getRequestEvent, isServer } from '@solidjs/web';
import { createSignal, isHydrating, onSettled, type Accessor } from 'solid-js';

const FALLBACK_LOCALE = 'de-DE';

/**
 * Locale in which the server renders the page: the language that the browser prefers according to its request.
 * The root document stores it in `data-locale`, so the browser can hydrate the page with the same locale.
 */
export function getPageLocale(): string {
  return isServer
    ? toLocale(getRequestEvent()?.request.headers.get('accept-language'))
    : (document.documentElement.dataset.locale ?? FALLBACK_LOCALE);
}

/** Browsers list the preferred language first, e.g. `en-US,en;q=0.9`. */
function toLocale(acceptLanguage: string | null | undefined): string {
  try {
    return Intl.getCanonicalLocales(acceptLanguage?.split(/[,;]/)[0].trim())[0] ?? FALLBACK_LOCALE;
  } catch {
    return FALLBACK_LOCALE;
  }
}

/**
 * Locale of the user: the preferred language of the browser.
 * The browser takes over the page as the server rendered it, so it switches right after hydration if they differ.
 */
export function useLocale(): Accessor<string> {
  const [locale, setLocale] = createSignal(isServer || isHydrating() ? getPageLocale() : navigator.language);
  onSettled(() => void setLocale(navigator.language));

  return locale;
}
