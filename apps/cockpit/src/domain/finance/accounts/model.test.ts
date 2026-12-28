import { describe, expect, it } from 'vitest';
import {
  moveAccountId,
  toFinancialAccountInput,
  validateFinancialAccountIdInput,
  validateFinancialAccountInput,
  validateUpdateFinancialAccountInput,
  validateReorderFinancialAccountsInput,
} from '@/domain/finance/accounts/model.ts';

describe('toFinancialAccountInput', () => {
  const form = {
    name: ' Giro ',
    accountType: 'bank',
    primaryCurrencyCode: 'EUR',
    openingAmount: '-1234,50',
    openingDate: '2026-12-01',
  } as const;

  it('trims the texts and normalizes the opening balance', () => {
    expect(toFinancialAccountInput(form)).toEqual({
      name: 'Giro',
      accountType: 'bank',
      primaryCurrencyCode: 'EUR',
      openingBalance: { amount: '-1234.50', date: '2026-12-01' },
    });
  });

  it('has no opening balance without an amount', () => {
    expect(toFinancialAccountInput({ ...form, openingAmount: '  ' }).openingBalance).toBeNull();
  });

  it('keeps an opening balance of zero', () => {
    expect(toFinancialAccountInput({ ...form, openingAmount: '0' }).openingBalance?.amount).toBe('0');
  });

  // Date inputs accept years with more than four digits.
  it.each(['', '20266-01-01'])('rejects an amount with the date "%s"', (openingDate) => {
    expect(() => toFinancialAccountInput({ ...form, openingDate })).toThrow(
      'Enter a valid date for the opening balance.',
    );
  });
});

describe('validateFinancialAccountInput', () => {
  it('accepts every account type', () => {
    for (const accountType of ['cash', 'bank', 'credit', 'loan', 'investment']) {
      expect(
        validateFinancialAccountInput({ name: 'Depot', accountType, primaryCurrencyCode: 'EUR', openingBalance: null }),
      ).toEqual({
        name: 'Depot',
        accountType,
        primaryCurrencyCode: 'EUR',
        openingBalance: null,
      });
    }
  });

  it('drops unknown fields', () => {
    expect(
      validateFinancialAccountInput({
        name: 'Depot',
        accountType: 'bank',
        primaryCurrencyCode: 'EUR',
        openingBalance: { amount: '1.00', date: '2026-12-01', note: 'x' },
        status: 'x',
      }),
    ).toEqual({
      name: 'Depot',
      accountType: 'bank',
      primaryCurrencyCode: 'EUR',
      openingBalance: { amount: '1.00', date: '2026-12-01' },
    });
  });

  it.each([
    ['null', null],
    ['a string', 'Depot'],
    ['a missing name', { accountType: 'bank', primaryCurrencyCode: 'EUR', openingBalance: null }],
    [
      'an unknown account type',
      { name: 'Depot', accountType: 'savings', primaryCurrencyCode: 'EUR', openingBalance: null },
    ],
    ['a non-string currency', { name: 'Depot', accountType: 'bank', primaryCurrencyCode: 978, openingBalance: null }],
    // Without this check an outdated page would silently remove the opening balance.
    ['a missing opening balance', { name: 'Depot', accountType: 'bank', primaryCurrencyCode: 'EUR' }],
    [
      'a numeric opening amount',
      {
        name: 'Depot',
        accountType: 'bank',
        primaryCurrencyCode: 'EUR',
        openingBalance: { amount: 1, date: '2026-12-01' },
      },
    ],
    [
      'a malformed opening date',
      {
        name: 'Depot',
        accountType: 'bank',
        primaryCurrencyCode: 'EUR',
        openingBalance: { amount: '1', date: '01.12.2026' },
      },
    ],
  ])('rejects %s', (_label, input) => {
    expect(() => validateFinancialAccountInput(input)).toThrow('Invalid financial account payload.');
  });
});

describe('validateUpdateFinancialAccountInput', () => {
  const account = { name: 'Depot', accountType: 'investment', primaryCurrencyCode: 'EUR', openingBalance: null };

  it('accepts an id with a valid account', () => {
    expect(validateUpdateFinancialAccountInput({ id: 'depot', account })).toEqual({ id: 'depot', account });
  });

  it.each([
    ['null', null],
    ['a missing id', { account }],
    ['an empty id', { id: '', account }],
    ['an invalid account', { id: 'depot', account: { ...account, accountType: 'savings' } }],
  ])('rejects %s', (_label, input) => {
    expect(() => validateUpdateFinancialAccountInput(input)).toThrow('Invalid financial account payload.');
  });
});

describe('validateFinancialAccountIdInput', () => {
  it('keeps only the id', () => {
    expect(validateFinancialAccountIdInput({ id: 'depot', extra: true })).toEqual({ id: 'depot' });
  });

  it.each([
    ['null', null],
    ['a missing id', {}],
    ['an empty id', { id: '' }],
    ['a numeric id', { id: 42 }],
  ])('rejects %s', (_label, input) => {
    expect(() => validateFinancialAccountIdInput(input)).toThrow('Invalid financial account payload.');
  });
});

describe('moveAccountId', () => {
  it('moves an id down to the position of another', () => {
    expect(moveAccountId(['a', 'b', 'c'], 'a', 'c')).toEqual(['b', 'c', 'a']);
  });

  it('moves an id up to the position of another', () => {
    expect(moveAccountId(['a', 'b', 'c'], 'c', 'a')).toEqual(['c', 'a', 'b']);
  });

  it('keeps the order for unknown or identical ids', () => {
    expect(moveAccountId(['a', 'b'], 'a', 'a')).toEqual(['a', 'b']);
    expect(moveAccountId(['a', 'b'], 'x', 'a')).toEqual(['a', 'b']);
  });
});

describe('validateReorderFinancialAccountsInput', () => {
  it('accepts a list of ids', () => {
    expect(validateReorderFinancialAccountsInput({ accountIds: ['b', 'a'] })).toEqual({ accountIds: ['b', 'a'] });
  });

  it.each([
    ['null', null],
    ['missing ids', {}],
    ['non-string ids', { accountIds: ['a', 1] }],
  ])('rejects %s', (_label, input) => {
    expect(() => validateReorderFinancialAccountsInput(input)).toThrow('Invalid financial account payload.');
  });
});
