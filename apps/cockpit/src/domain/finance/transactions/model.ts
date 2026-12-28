export type TransactionDirection = 'income' | 'expense';

/** The transaction flow books in EUR only; only EUR accounts can be picked. */
export const TRANSACTION_CURRENCY_CODE = 'EUR';

export type MoneyAmount = Readonly<{
  amount: string;
  currencyCode: string;
}>;

export type Transaction = Readonly<{
  id: string;
  direction: TransactionDirection;
  transactionDate: string;
  amount: string;
  currencyCode: string;
  description: string;
  category?: string;
  note?: string;
  financialAccountId: string;
  financialAccountName: string;
  createdAt: string;
  updatedAt: string;
}>;

export type TransactionInput = Readonly<{
  direction: TransactionDirection;
  transactionDate: string;
  amount: string;
  description: string;
  category?: string;
  note?: string;
  financialAccountId: string;
}>;

export type Summary = Readonly<{
  incomeTotal: MoneyAmount;
  expenseTotal: MoneyAmount;
  netTotal: MoneyAmount;
}>;

export type TransactionFormState = {
  direction: TransactionDirection;
  transactionDate: string;
  amount: string;
  description: string;
  category: string;
  note: string;
  financialAccountId: string;
};

export function createEmptyTransactionFormState(transactionDate: string): TransactionFormState {
  return {
    direction: 'expense',
    transactionDate,
    amount: '',
    description: '',
    category: '',
    note: '',
    financialAccountId: '',
  };
}

const GERMAN_AMOUNT = /^(\d+|\d{1,3}(\.\d{3})+),\d{1,2}$/;

/** Accepts `12,50` and `1.234,50`. Everything else is left as it is for the backend to validate. */
function toDecimalString(amount: string): string {
  const trimmed = amount.trim();
  return GERMAN_AMOUNT.test(trimmed) ? trimmed.replaceAll('.', '').replace(',', '.') : trimmed;
}

export function toCashTransactionInput(form: TransactionFormState): TransactionInput {
  if (!form.financialAccountId) {
    throw new Error('Select an account.');
  }

  return {
    direction: form.direction,
    transactionDate: form.transactionDate,
    amount: toDecimalString(form.amount),
    description: form.description.trim(),
    category: form.category.trim() || undefined,
    note: form.note.trim() || undefined,
    financialAccountId: form.financialAccountId,
  };
}
