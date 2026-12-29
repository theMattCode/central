import { describe, expect, it } from 'vitest';
import {
  createEmptyLedgerEntryFormState,
  createRefundFormState,
  toLedgerEntryInput,
  type LedgerEntry,
  type LedgerEntryFormState,
} from '@/domain/finance/transactions/model.ts';
import { getLedgerEntryURL, validateLedgerEntryInput } from '@/domain/finance/transactions/api.ts';

const EXPENSE_REFERENCE = { id: 'shoes', description: 'Shoes', transactionDate: '2026-09-30' };

/** Every field has a value, like after switching between the kinds. */
const FILLED_FORM: LedgerEntryFormState = {
  entryKind: 'expense',
  transactionDate: '2026-10-17',
  amount: ' 12,50 ',
  description: ' Groceries ',
  category: ' Food ',
  note: ' weekly ',
  financialAccountId: 'giro',
  transferAccountId: 'savings',
  relatedLedgerEntry: EXPENSE_REFERENCE,
};

describe('toLedgerEntryInput', () => {
  const common = { transactionDate: '2026-10-17', amount: '12.50', note: 'weekly', financialAccountId: 'giro' };

  it.each([
    ['income', { description: 'Groceries', category: 'Food' }],
    ['expense', { description: 'Groceries', category: 'Food' }],
    ['expense_reversal', { description: 'Groceries', category: 'Food', relatedLedgerEntryId: 'shoes' }],
    ['transfer', { description: 'Groceries', transferAccountId: 'savings' }],
  ] as const)('sends only the fields of kind %s', (entryKind, fields) => {
    const input = toLedgerEntryInput({ ...FILLED_FORM, entryKind }, { isNew: true });

    expect(JSON.parse(JSON.stringify(input))).toEqual({ entryKind, ...common, ...fields });
  });

  it('leaves out empty optional fields', () => {
    const form = { ...FILLED_FORM, entryKind: 'transfer', description: ' ', note: '' } as const;

    const input = toLedgerEntryInput(form, { isNew: true });

    expect(input.description).toBeUndefined();
    expect(input.note).toBeUndefined();
  });

  it.each([
    ['12,50', '12.50'],
    ['12,5', '12.5'],
    ['1234,50', '1234.50'],
    ['12.50', '12.50'],
    ['12', '12'],
  ])('turns the amount %s into %s', (amount, expected) => {
    expect(toLedgerEntryInput({ ...FILLED_FORM, amount }, { isNew: true }).amount).toBe(expected);
  });

  it.each<[string, Partial<LedgerEntryFormState>]>([
    ['Select an account.', { financialAccountId: '' }],
    ['Select the account the money comes from.', { entryKind: 'transfer', financialAccountId: '' }],
    ['Select the account the money goes to.', { entryKind: 'transfer', transferAccountId: '' }],
    ['Select two different accounts.', { entryKind: 'transfer', transferAccountId: 'giro' }],
    ['Enter a category.', { entryKind: 'expense', category: ' ' }],
    ['Enter a category.', { entryKind: 'income', category: '' }],
  ])('asks: %s', (message, change) => {
    expect(() => toLedgerEntryInput({ ...FILLED_FORM, ...change }, { isNew: true })).toThrow(message);
  });

  it('requires a category neither for reversals nor when editing', () => {
    const reversal = { ...FILLED_FORM, entryKind: 'expense_reversal', category: '' } as const;

    expect(toLedgerEntryInput(reversal, { isNew: true }).category).toBeUndefined();
    expect(toLedgerEntryInput({ ...FILLED_FORM, category: '' }, { isNew: false }).category).toBeUndefined();
  });
});

describe('createRefundFormState', () => {
  const expense: LedgerEntry = {
    id: 'shoes',
    entryKind: 'expense',
    transactionDate: '2026-09-30',
    amount: '50.00',
    currencyCode: 'EUR',
    description: 'Shoes',
    category: 'Clothes',
    note: 'Sale',
    financialAccountId: 'giro',
    financialAccountName: 'Girokonto',
    transferAccountId: null,
    transferAccountName: null,
    relatedLedgerEntry: null,
    createdAt: '2026-09-30T10:00:00Z',
    updatedAt: '2026-09-30T10:00:00Z',
  };

  it('takes over the values of the expense and links to it', () => {
    expect(createRefundFormState(expense, '2026-10-17')).toEqual({
      ...createEmptyLedgerEntryFormState('2026-10-17'),
      entryKind: 'expense_reversal',
      amount: '50.00',
      description: 'Shoes',
      category: 'Clothes',
      financialAccountId: 'giro',
      relatedLedgerEntry: EXPENSE_REFERENCE,
    });
  });
});

describe('validateLedgerEntryInput', () => {
  const income = {
    entryKind: 'income',
    transactionDate: '2026-10-17',
    amount: '10.00',
    description: 'Salary',
    category: 'Work',
    financialAccountId: 'giro',
  };
  const transfer = {
    entryKind: 'transfer',
    transactionDate: '2026-10-17',
    amount: '10.00',
    financialAccountId: 'giro',
    transferAccountId: 'savings',
  };

  it.each([
    ['income', income],
    ['expense', { ...income, entryKind: 'expense', note: 'x' }],
    ['a linked reversal', { ...income, entryKind: 'expense_reversal', relatedLedgerEntryId: 'shoes' }],
    ['a transfer', transfer],
  ])('keeps %s and drops unknown fields', (_label, input) => {
    expect(JSON.parse(JSON.stringify(validateLedgerEntryInput({ ...input, unknown: 1 })))).toEqual(input);
  });

  it.each([
    ['nothing', undefined],
    ['an unknown kind', { ...income, entryKind: 'gift' }],
    ['a missing account', { ...income, financialAccountId: undefined }],
    ['an empty account', { ...income, financialAccountId: '' }],
    ['a transfer without destination', { ...transfer, transferAccountId: undefined }],
    ['a transfer with an empty destination', { ...transfer, transferAccountId: '' }],
    ['a numeric amount', { ...income, amount: 10 }],
    ['a numeric link', { ...income, entryKind: 'expense_reversal', relatedLedgerEntryId: 1 }],
  ])('rejects %s', (_label, input) => {
    expect(() => validateLedgerEntryInput(input)).toThrow('Invalid ledger entry payload.');
  });
});

describe('getLedgerEntryURL', () => {
  it('addresses a single ledger entry by id', () => {
    expect(getLedgerEntryURL('0193 abc').pathname).toBe('/api/v1/finance/ledger-entries/0193%20abc');
  });
});
