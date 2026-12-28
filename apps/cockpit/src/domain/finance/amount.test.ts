import { describe, expect, it } from 'vitest';
import { formatMoney, toDecimalString } from '@/domain/finance/amount.ts';

describe('toDecimalString', () => {
  it.each([
    [' 12,50 ', '12.50'],
    ['-1234,50', '-1234.50'],
    ['-1234.50', '-1234.50'],
    ['0', '0'],
  ])('turns %s into %s', (entered, amount) => {
    expect(toDecimalString(entered)).toBe(amount);
  });

  it.each(['1.234', '1,234', '1.234,50', '1,234.50', '1.234.567', '1,234,567', '--1,50'])(
    'turns %s into nothing the backend accepts as an amount',
    (entered) => {
      expect(toDecimalString(entered)).not.toMatch(/^-?\d+(\.\d{1,2})?$/);
    },
  );
});

describe('formatMoney', () => {
  it.each([
    [{ amount: '-1234.50', currencyCode: 'EUR' }, '-1.234,50 €'],
    [{ amount: '10.00', currencyCode: 'USD' }, '10,00 $'],
    // The backend stores two decimal places for every currency.
    [{ amount: '10.25', currencyCode: 'JPY' }, '10,25 ¥'],
  ])('formats %o as %s', (money, formatted) => {
    expect(formatMoney(money).replaceAll('\u00a0', ' ')).toBe(formatted);
  });
});
