import { provideRequestEvent } from '@solidjs/web/storage';
import { expect, it } from 'vitest';
import { renderWithBlockedShell } from '@/testing/renderOnServer.tsx';
import { useLocale } from '@/utils/useLocale.ts';

it.each([
  ['en-US,en;q=0.9,de;q=0.8', 'en-US'],
  ['fr', 'fr'],
  ['de-at;q=0.9', 'de-AT'],
  // Without a usable language, the page is German.
  [null, 'de-DE'],
  ['', 'de-DE'],
  ['*', 'de-DE'],
  ['en_US', 'de-DE'],
])('renders for the accepted languages "%s" in %s', async (acceptLanguage, locale) => {
  const request = new Request('http://localhost/', {
    headers: acceptLanguage === null ? {} : { 'Accept-Language': acceptLanguage },
  });

  const { html } = await provideRequestEvent({ request, locals: {} }, () => renderWithBlockedShell(() => <Locale />));

  expect(html).toContain(`>${locale}<`);
});

function Locale() {
  const locale = useLocale();
  return <p>{locale()}</p>;
}
