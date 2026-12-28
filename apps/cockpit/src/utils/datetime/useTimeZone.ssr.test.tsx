import { afterEach, expect, it, vi } from 'vitest';
import { renderWithBlockedShell } from '@/testing/renderOnServer.tsx';
import { useTimeZone } from '@/utils/datetime/useTimeZone.ts';

afterEach(() => {
  vi.unstubAllEnvs();
});

it('uses UTC on the server, whatever the time zone of the host is', async () => {
  vi.stubEnv('TZ', 'Asia/Tokyo');

  const { html } = await renderWithBlockedShell(() => <TimeZone />);

  expect(html).toContain('UTC');
  expect(html).not.toContain('Asia/Tokyo');
});

function TimeZone() {
  const timeZone = useTimeZone();
  return <p>{timeZone()}</p>;
}
