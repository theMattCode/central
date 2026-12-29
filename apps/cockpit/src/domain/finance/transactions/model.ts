import { toDecimalString, type MoneyAmount } from '@/domain/finance/amount.ts';
import { formatDate, type IsoDate } from '@/utils/datetime/datetime.ts';

export const LEDGER_ENTRY_KINDS = ['expense', 'income', 'transfer', 'expense_reversal'] as const;

export type LedgerEntryKind = (typeof LEDGER_ENTRY_KINDS)[number];

/** Entries are booked in EUR only; only EUR accounts can be picked. */
export const LEDGER_CURRENCY_CODE = 'EUR';

export type RelatedLedgerEntry = Readonly<{
  id: string;
  description: string | null;
  transactionDate: IsoDate;
}>;

export type LedgerEntry = Readonly<{
  id: string;
  entryKind: LedgerEntryKind;
  transactionDate: IsoDate;
  amount: string;
  currencyCode: string;
  /** Only transfers can have none. */
  description: string | null;
  category: string | null;
  note: string | null;
  /** The source account of a transfer. */
  financialAccountId: string;
  financialAccountName: string;
  /** The destination account of a transfer. */
  transferAccountId: string | null;
  transferAccountName: string | null;
  /** The expense an expense reversal refers to. */
  relatedLedgerEntry: RelatedLedgerEntry | null;
  createdAt: string;
  updatedAt: string;
}>;

export type LedgerEntryInput = Readonly<{
  entryKind: LedgerEntryKind;
  transactionDate: IsoDate;
  amount: string;
  description?: string;
  category?: string;
  note?: string;
  financialAccountId: string;
  transferAccountId?: string;
  relatedLedgerEntryId?: string;
}>;

export type Summary = Readonly<{
  incomeTotal: MoneyAmount;
  /** Expenses minus their reversals. */
  expenseTotal: MoneyAmount;
  netTotal: MoneyAmount;
}>;

/** Holds the values of all kinds, so switching the kind does not lose any. Only the fields of the kind are sent. */
export type LedgerEntryFormState = {
  entryKind: LedgerEntryKind;
  transactionDate: string;
  amount: string;
  description: string;
  category: string;
  note: string;
  financialAccountId: string;
  transferAccountId: string;
  relatedLedgerEntry: RelatedLedgerEntry | null;
};

export function createEmptyLedgerEntryFormState(transactionDate: string): LedgerEntryFormState {
  return {
    entryKind: 'expense',
    transactionDate,
    amount: '',
    description: '',
    category: '',
    note: '',
    financialAccountId: '',
    transferAccountId: '',
    relatedLedgerEntry: null,
  };
}

export function toLedgerEntryFormState(entry: LedgerEntry): LedgerEntryFormState {
  return {
    entryKind: entry.entryKind,
    transactionDate: entry.transactionDate,
    amount: entry.amount,
    description: entry.description ?? '',
    category: entry.category ?? '',
    note: entry.note ?? '',
    financialAccountId: entry.financialAccountId,
    transferAccountId: entry.transferAccountId ?? '',
    relatedLedgerEntry: entry.relatedLedgerEntry,
  };
}

/** A new reversal of the whole expense. */
export function createRefundFormState(expense: LedgerEntry, transactionDate: string): LedgerEntryFormState {
  return {
    ...toLedgerEntryFormState(expense),
    entryKind: 'expense_reversal',
    transactionDate,
    note: '',
    relatedLedgerEntry: {
      id: expense.id,
      description: expense.description,
      transactionDate: expense.transactionDate,
    },
  };
}

export function toLedgerEntryInput(form: LedgerEntryFormState, options: { isNew: boolean }): LedgerEntryInput {
  const isTransfer = form.entryKind === 'transfer';
  const category = form.category.trim() || undefined;
  if (!form.financialAccountId) {
    throw new Error(isTransfer ? 'Select the account the money comes from.' : 'Select an account.');
  }
  if (isTransfer && !form.transferAccountId) {
    throw new Error('Select the account the money goes to.');
  }
  if (isTransfer && form.transferAccountId === form.financialAccountId) {
    throw new Error('Select two different accounts.');
  }
  // Entries from before this rule stay editable without a category.
  if (options.isNew && !category && (form.entryKind === 'income' || form.entryKind === 'expense')) {
    throw new Error('Enter a category.');
  }

  return {
    entryKind: form.entryKind,
    transactionDate: form.transactionDate,
    amount: toDecimalString(form.amount),
    description: form.description.trim() || undefined,
    category: isTransfer ? undefined : category,
    note: form.note.trim() || undefined,
    financialAccountId: form.financialAccountId,
    transferAccountId: isTransfer ? form.transferAccountId : undefined,
    relatedLedgerEntryId: form.entryKind === 'expense_reversal' ? form.relatedLedgerEntry?.id : undefined,
  };
}

/** The account, or both accounts of a transfer. */
export function formatAccounts(entry: LedgerEntry): string {
  return entry.entryKind === 'transfer'
    ? `${entry.financialAccountName} → ${entry.transferAccountName}`
    : entry.financialAccountName;
}

/** Names an entry; transfers without a description are named after their accounts. */
export function getEntryTitle(entry: LedgerEntry): string {
  return entry.description ?? formatAccounts(entry);
}

/** Tells which expense a reversal refers to, e.g. `Refund of Shoes, 30.09.2026`. */
export function formatRefundedExpense(expense: RelatedLedgerEntry, locale: string): string {
  return `Refund of ${expense.description}, ${formatDate(expense.transactionDate, locale)}`;
}

const TEMPORARY_ID_PREFIX = 'optimistic-';

/** Id of a new entry that is shown before the backend has saved it. */
export function createTemporaryId(): string {
  return `${TEMPORARY_ID_PREFIX}${crypto.randomUUID()}`;
}

/** The backend does not know the id of such an entry, so it can't be changed, deleted or refunded yet. */
export function isBeingCreated(entry: LedgerEntry): boolean {
  return entry.id.startsWith(TEMPORARY_ID_PREFIX);
}
