/* @vitest-environment jsdom */
import { render, screen } from '@solidjs/testing-library';
import { createEffect } from 'solid-js';
import { afterEach, expect, it, vi } from 'vitest';
import { useLocale } from '@/utils/useLocale.ts';

// The tests can't hydrate a server-rendered page, so only the start of the hook is simulated.
vi.mock('solid-js', async (importOriginal) => ({
  ...(await importOriginal<typeof import('solid-js')>()),
  isHydrating: () => true,
}));

afterEach(() => {
  vi.restoreAllMocks();
  delete document.documentElement.dataset.locale;
});

it.each([
  ['the locale of the server', 'fr-FR', ['fr-FR', 'en-US']],
  ['German if the server gave none', undefined, ['de-DE', 'en-US']],
  ['the same locale without a switch', 'en-US', ['en-US']],
])('hydrates in %s, then uses the browser locale', async (_, serverLocale, expected) => {
  if (serverLocale) document.documentElement.dataset.locale = serverLocale;
  vi.spyOn(navigator, 'language', 'get').mockReturnValue('en-US');
  const locales: string[] = [];

  render(() => {
    const locale = useLocale();
    createEffect(locale, (value) => void locales.push(value));
    return <p>{locale()}</p>;
  });

  expect(await screen.findByText('en-US')).toBeDefined();
  expect(locales).toEqual(expected);
});
