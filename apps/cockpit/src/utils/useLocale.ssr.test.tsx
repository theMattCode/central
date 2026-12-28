import { expect, it } from 'vitest';
import { renderWithBlockedShell } from '@/testing/renderOnServer.tsx';
import { useLocale } from '@/utils/useLocale.ts';

it('uses German on the server', async () => {
  const { html } = await renderWithBlockedShell(() => <Locale />);

  expect(html).toContain('de-DE');
});

function Locale() {
  const locale = useLocale();
  return <p>{locale()}</p>;
}
