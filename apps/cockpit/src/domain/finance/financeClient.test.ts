import { describe, expect, it } from 'vitest';
import { getAccountsListURL, validateBalanceDate } from '@/domain/finance/financeClient.ts';

describe('getAccountsListURL', () => {
  it('passes the balance date to the backend', () => {
    const url = getAccountsListURL('2026-12-28');

    expect(url.pathname + url.search).toBe('/api/v1/finance/accounts?date=2026-12-28');
  });
});

describe('validateBalanceDate', () => {
  it('accepts an ISO date', () => {
    expect(validateBalanceDate('2026-12-28')).toBe('2026-12-28');
  });

  it.each([undefined, null, '', '28.12.2026', 20261228])('rejects %s', (input) => {
    expect(() => validateBalanceDate(input)).toThrow('Invalid balance date.');
  });
});
