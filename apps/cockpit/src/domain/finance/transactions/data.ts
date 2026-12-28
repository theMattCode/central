import {
  action,
  affects,
  createOptimistic,
  createOptimisticStore,
  isPending,
  refresh,
  type Accessor,
  type Store,
} from 'solid-js';
import type { Summary, Transaction, TransactionInput } from '@/domain/finance/transactions/model.ts';
import { useFinanceClient } from '@/domain/finance/FinanceClientContext.tsx';
import {
  createCashTransaction,
  deleteCashTransaction,
  updateCashTransaction,
} from '@/domain/finance/transactions/api.ts';
import { getLogger } from '@/domain/finance/log.ts';
import { isInDateRange, type IsoDateRange } from '@/utils/datetime/datetime.ts';
import { toAsyncResult, unwrapResult, type AsyncResult } from '@/utils/asyncResult.ts';

export interface TransactionsData {
  categories: string[];
  summary: Summary;
  transactions: Transaction[];
}

/**
 * The mutations reject if the write fails. If only the following refresh fails, they resolve and the failure is available
 * as `error`.
 */
export interface TransactionsResource {
  create: (input: TransactionInput) => Promise<void>;
  /** Reading a property throws the error of a failed request. */
  data: Store<TransactionsData>;
  delete: (transaction: Transaction) => Promise<void>;
  /** Error of the latest request for the transactions. */
  error: Accessor<Error | undefined>;
  isMutating: Accessor<boolean>;
  isRefreshing: Accessor<boolean>;
  /** Resolves even if the request fails; the failure is available as `error`. */
  reload: () => Promise<void>;
  update: (id: string, input: TransactionInput) => Promise<void>;
}

const EMPTY_SUMMARY: Summary = {
  incomeTotal: { amount: '0.00', currencyCode: 'EUR' },
  expenseTotal: { amount: '0.00', currencyCode: 'EUR' },
  netTotal: { amount: '0.00', currencyCode: 'EUR' },
};

export function useTransactions(dateRange: IsoDateRange): TransactionsResource {
  const financeClient = useFinanceClient();
  const [result, setResult] = createOptimisticStore<AsyncResult<TransactionsData>>(
    () => {
      const range = { from: dateRange.from, to: dateRange.to };
      return toAsyncResult(
        async () => {
          const response = await financeClient.getTransactions(range);
          return {
            transactions: response.transactions,
            summary: response.summary,
            categories: extractCategories(response.transactions),
          };
        },
        (error) => getLogger().error('transactions-refresh-failed', range, error),
      );
    },
    { value: { transactions: [], summary: EMPTY_SUMMARY, categories: [] }, error: undefined },
    { name: 'transactions' },
  );
  const data: Store<TransactionsData> = {
    get categories() {
      return unwrapResult(result).categories;
    },
    get summary() {
      return unwrapResult(result).summary;
    },
    get transactions() {
      return unwrapResult(result).transactions;
    },
  };
  const setData = (change: (current: TransactionsData) => void) =>
    setResult((current) => {
      if (current.value) change(current.value);
    });
  const [isMutating, setIsMutating] = createOptimistic(false);

  const reload = action(function* () {
    affects(result);
    yield refresh(result);
  });

  const create = action(function* (input: TransactionInput) {
    setIsMutating(true);
    affects(result);
    const now = new Date().toISOString();
    const optimisticTransaction: Transaction = {
      ...input,
      id: `optimistic-${crypto.randomUUID()}`,
      currencyCode: data.summary.netTotal.currencyCode,
      // The account name arrives with the refreshed server data.
      financialAccountName: '',
      createdAt: now,
      updatedAt: now,
    };
    setData((current) => {
      if (!isInDateRange(input.transactionDate, dateRange)) return;
      current.transactions.unshift(optimisticTransaction);
      updateDerivedData(current);
    });
    yield createCashTransaction({ data: input });
    yield refresh(result);
  });

  const update = action(function* (id: string, input: TransactionInput) {
    setIsMutating(true);
    affects(result);
    setData((current) => {
      const index = current.transactions.findIndex((transaction) => transaction.id === id);
      if (index < 0) return;
      if (isInDateRange(input.transactionDate, dateRange)) {
        current.transactions[index] = {
          ...current.transactions[index],
          ...input,
          updatedAt: new Date().toISOString(),
        };
      } else {
        current.transactions.splice(index, 1);
      }
      updateDerivedData(current);
    });
    yield updateCashTransaction({ data: { id, ...input } });
    yield refresh(result);
  });

  const remove = action(function* (transaction: Transaction) {
    setIsMutating(true);
    affects(result);
    setData((current) => {
      current.transactions = current.transactions.filter((candidate) => candidate.id !== transaction.id);
      updateDerivedData(current);
    });
    yield deleteCashTransaction({ data: { id: transaction.id } });
    yield refresh(result);
  });

  return {
    create: async (input) => void (await create(input)),
    data,
    delete: async (transaction) => void (await remove(transaction)),
    error: () => result.error,
    isMutating,
    isRefreshing: () => isPending(() => data.transactions),
    reload: async () => void (await reload()),
    update: async (id, input) => void (await update(id, input)),
  };
}

function updateDerivedData(data: TransactionsData): void {
  data.categories = extractCategories(data.transactions);
  data.summary = calculateSummary(data.transactions, data.summary.netTotal.currencyCode);
}

function calculateSummary(transactions: Transaction[], currencyCode: string): Summary {
  let incomeTotal = 0n;
  let expenseTotal = 0n;

  for (const transaction of transactions) {
    const amount = toMinorUnits(transaction.amount);
    if (amount === undefined) continue;
    if (transaction.direction === 'income') incomeTotal += amount;
    else expenseTotal += amount;
  }

  return {
    incomeTotal: { amount: formatMinorUnits(incomeTotal), currencyCode },
    expenseTotal: { amount: formatMinorUnits(expenseTotal), currencyCode },
    netTotal: { amount: formatMinorUnits(incomeTotal - expenseTotal), currencyCode },
  };
}

function toMinorUnits(value: string): bigint | undefined {
  const match = /^(-?)(\d+)(?:\.(\d{1,2}))?$/.exec(value.trim());
  if (!match) return undefined;

  const [, sign, whole, fraction = ''] = match;
  const amount = BigInt(whole) * 100n + BigInt(fraction.padEnd(2, '0'));
  return sign === '-' ? -amount : amount;
}

function formatMinorUnits(value: bigint): string {
  const sign = value < 0n ? '-' : '';
  const absolute = value < 0n ? -value : value;
  return `${sign}${absolute / 100n}.${String(absolute % 100n).padStart(2, '0')}`;
}

function extractCategories(transactions: Transaction[]): string[] {
  return Array.from(new Set(transactions.map((transaction) => transaction.category).filter(Boolean) as string[])).sort(
    (left, right) => left.localeCompare(right),
  );
}
