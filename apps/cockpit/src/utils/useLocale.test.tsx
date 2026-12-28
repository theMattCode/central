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
});

it('switches from the server locale to the browser locale after hydration', async () => {
  vi.spyOn(navigator, 'language', 'get').mockReturnValue('en-US');
  const locales: string[] = [];

  render(() => {
    const locale = useLocale();
    createEffect(locale, (value) => void locales.push(value));
    return <p>{locale()}</p>;
  });

  expect(await screen.findByText('en-US')).toBeDefined();
  expect(locales).toEqual(['de-DE', 'en-US']);
});
