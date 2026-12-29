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
import type {
  LedgerEntry,
  LedgerEntryInput,
  RelatedLedgerEntry,
  Summary,
} from '@/domain/finance/transactions/model.ts';
import { useFinanceClient } from '@/domain/finance/FinanceClientContext.tsx';
import { createLedgerEntry, deleteLedgerEntry, updateLedgerEntry } from '@/domain/finance/transactions/api.ts';
import { getLogger } from '@/domain/finance/log.ts';
import { isInDateRange, type IsoDateRange } from '@/utils/datetime/datetime.ts';
import { toAsyncResult, unwrapResult, type AsyncResult } from '@/utils/asyncResult.ts';

export interface TransactionsData {
  categories: string[];
  summary: Summary;
  entries: LedgerEntry[];
}

/**
 * The mutations reject if the write fails. If only the following refresh fails, they resolve and the failure is available
 * as `error`.
 */
export interface TransactionsResource {
  create: (input: LedgerEntryInput) => Promise<void>;
  /** Reading a property throws the error of a failed request. */
  data: Store<TransactionsData>;
  delete: (entry: LedgerEntry) => Promise<void>;
  /** Error of the latest request for the transactions. */
  error: Accessor<Error | undefined>;
  isMutating: Accessor<boolean>;
  isRefreshing: Accessor<boolean>;
  /** Resolves even if the request fails; the failure is available as `error`. */
  reload: () => Promise<void>;
  update: (id: string, input: LedgerEntryInput) => Promise<void>;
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
          const response = await financeClient.getLedgerEntries(range);
          return {
            entries: response.entries,
            summary: response.summary,
            categories: extractCategories(response.entries),
          };
        },
        (error) => getLogger().error('transactions-refresh-failed', range, error),
      );
    },
    { value: { entries: [], summary: EMPTY_SUMMARY, categories: [] }, error: undefined },
    { name: 'transactions' },
  );
  const data: Store<TransactionsData> = {
    get categories() {
      return unwrapResult(result).categories;
    },
    get summary() {
      return unwrapResult(result).summary;
    },
    get entries() {
      return unwrapResult(result).entries;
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

  const create = action(function* (input: LedgerEntryInput) {
    setIsMutating(true);
    affects(result);
    setData((current) => {
      if (!isInDateRange(input.transactionDate, dateRange)) return;
      current.entries.unshift(toOptimisticEntry(input, current));
      updateDerivedData(current);
    });
    yield createLedgerEntry({ data: input });
    yield refresh(result);
  });

  const update = action(function* (id: string, input: LedgerEntryInput) {
    setIsMutating(true);
    affects(result);
    setData((current) => {
      const index = current.entries.findIndex((entry) => entry.id === id);
      if (index < 0) return;
      const updated = toOptimisticEntry(input, current, current.entries[index]);
      if (isInDateRange(input.transactionDate, dateRange)) {
        current.entries[index] = updated;
      } else {
        current.entries.splice(index, 1);
      }
      updateLinks(current, id, updated.entryKind === 'expense' ? toRelatedEntry(updated) : null);
      updateDerivedData(current);
    });
    yield updateLedgerEntry({ data: { id, ...input } });
    yield refresh(result);
  });

  const remove = action(function* (entry: LedgerEntry) {
    setIsMutating(true);
    affects(result);
    setData((current) => {
      current.entries = current.entries.filter((candidate) => candidate.id !== entry.id);
      updateLinks(current, entry.id, null);
      updateDerivedData(current);
    });
    yield deleteLedgerEntry({ data: { id: entry.id } });
    yield refresh(result);
  });

  return {
    create: async (input) => void (await create(input)),
    data,
    delete: async (entry) => void (await remove(entry)),
    error: () => result.error,
    isMutating,
    isRefreshing: () => isPending(() => data.entries),
    reload: async () => void (await reload()),
    update: async (id, input) => void (await update(id, input)),
  };
}

function toRelatedEntry(expense: LedgerEntry): RelatedLedgerEntry {
  return { id: expense.id, description: expense.description, transactionDate: expense.transactionDate };
}

/** Shows a changed expense in its refunds. `null` removes the links, like the backend does. */
function updateLinks(data: TransactionsData, expenseId: string, expense: RelatedLedgerEntry | null): void {
  data.entries = data.entries.map((entry) =>
    entry.relatedLedgerEntry?.id === expenseId ? { ...entry, relatedLedgerEntry: expense } : entry,
  );
}

/** The entry as it is shown until the server data arrives. Names of newly picked accounts are only known then. */
function toOptimisticEntry(input: LedgerEntryInput, data: TransactionsData, previous?: LedgerEntry): LedgerEntry {
  const now = new Date().toISOString();
  const expense = data.entries.find((entry) => entry.id === input.relatedLedgerEntryId);
  // The expense of an edited refund may belong to another month.
  const previousExpense = previous?.relatedLedgerEntry;
  const keepsExpense = previousExpense && previousExpense.id === input.relatedLedgerEntryId;

  return {
    id: previous?.id ?? `optimistic-${crypto.randomUUID()}`,
    entryKind: input.entryKind,
    transactionDate: input.transactionDate,
    amount: input.amount,
    currencyCode: data.summary.netTotal.currencyCode,
    description: input.description ?? null,
    category: input.category ?? null,
    note: input.note ?? null,
    financialAccountId: input.financialAccountId,
    financialAccountName:
      previous?.financialAccountId === input.financialAccountId ? previous.financialAccountName : '…',
    transferAccountId: input.transferAccountId ?? null,
    transferAccountName:
      previous && previous.transferAccountId === input.transferAccountId ? previous.transferAccountName : '…',
    relatedLedgerEntry: expense ? toRelatedEntry(expense) : keepsExpense ? previousExpense : null,
    createdAt: previous?.createdAt ?? now,
    updatedAt: now,
  };
}

function updateDerivedData(data: TransactionsData): void {
  data.categories = extractCategories(data.entries);
  data.summary = calculateSummary(data.entries, data.summary.netTotal.currencyCode);
}

function calculateSummary(entries: LedgerEntry[], currencyCode: string): Summary {
  let incomeTotal = 0n;
  let expenseTotal = 0n;

  for (const entry of entries) {
    const amount = toMinorUnits(entry.amount);
    if (amount === undefined) continue;
    if (entry.entryKind === 'income') incomeTotal += amount;
    else if (entry.entryKind === 'expense') expenseTotal += amount;
    else if (entry.entryKind === 'expense_reversal') expenseTotal -= amount;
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

function extractCategories(entries: LedgerEntry[]): string[] {
  return Array.from(new Set(entries.map((entry) => entry.category).filter(Boolean) as string[])).sort((left, right) =>
    left.localeCompare(right),
  );
}
