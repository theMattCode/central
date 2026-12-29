/* @vitest-environment jsdom */

import { cleanup, render, screen, waitFor } from '@solidjs/testing-library';
import { createStore, Errored, flush, Loading } from 'solid-js';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { LedgerEntry, LedgerEntryInput, Summary } from '@/domain/finance/transactions/model.ts';
import { useTransactions, type TransactionsResource } from '@/domain/finance/transactions/data.ts';
import { type FinanceClient, type LedgerEntriesResponse } from '@/domain/finance/financeClient.ts';
import { FinanceClientProvider } from '@/domain/finance/FinanceClientContext.tsx';
import type { IsoDateRange } from '@/utils/datetime/datetime.ts';
import { createLedgerEntry, deleteLedgerEntry, updateLedgerEntry } from '@/domain/finance/transactions/api.ts';

vi.mock('@/domain/finance/transactions/api.ts', () => ({
  createLedgerEntry: vi.fn(),
  deleteLedgerEntry: vi.fn(),
  updateLedgerEntry: vi.fn(),
}));

const TEST_SUMMARY: Summary = {
  incomeTotal: { amount: '100.00', currencyCode: 'EUR' },
  expenseTotal: { amount: '25.00', currencyCode: 'EUR' },
  netTotal: { amount: '75.00', currencyCode: 'EUR' },
};

const getLedgerEntriesMock = vi.fn<FinanceClient['getLedgerEntries']>();

describe('useTransactions', () => {
  const createLedgerEntryMock = vi.mocked(createLedgerEntry);

  beforeEach(() => {
    getLedgerEntriesMock.mockReset();
    createLedgerEntryMock.mockReset();
    getLedgerEntriesMock.mockResolvedValue(response([]));
  });

  afterEach(cleanup);

  it('loads and derives transaction categories through a loading boundary', async () => {
    const transactions = [
      createEntry({ id: 'groceries', category: 'Groceries' }),
      createEntry({ id: 'salary', entryKind: 'income', category: 'Salary' }),
      createEntry({ id: 'repeat-groceries', category: 'Groceries' }),
    ];
    getLedgerEntriesMock.mockResolvedValueOnce(response(transactions));

    renderTransactions({ from: '2026-05-01', to: '2026-05-31' });

    expect(screen.getByText('Loading transactions...')).toBeDefined();
    expect(await screen.findByText('groceries,salary,repeat-groceries')).toBeDefined();
    expect(screen.getByTestId('categories').textContent).toBe('Groceries,Salary');
    expect(getLedgerEntriesMock).toHaveBeenCalledWith({ from: '2026-05-01', to: '2026-05-31' });
  });

  it('reloads the current date range', async () => {
    getLedgerEntriesMock
      .mockResolvedValueOnce(response([createEntry({ id: 'initial' })]))
      .mockResolvedValueOnce(response([createEntry({ id: 'reloaded' })]));
    const resource = renderTransactions({ from: '2026-05-01', to: '2026-05-31' });
    expect(await screen.findByText('initial')).toBeDefined();

    await resource().reload();

    expect(await screen.findByText('reloaded')).toBeDefined();
    expect(getLedgerEntriesMock).toHaveBeenCalledTimes(2);
  });

  it('fetches again when the date range changes', async () => {
    const [dateRange, setDateRange] = createStore({ from: '2026-05-01', to: '2026-05-31' });
    renderTransactions(dateRange);
    await waitFor(() => expect(getLedgerEntriesMock).toHaveBeenCalledTimes(1));

    setDateRange((current) => {
      current.from = '2026-06-01';
      current.to = '2026-06-30';
    });
    flush();

    await waitFor(() => expect(getLedgerEntriesMock).toHaveBeenCalledTimes(2));
    expect(getLedgerEntriesMock).toHaveBeenLastCalledWith({ from: '2026-06-01', to: '2026-06-30' });
  });

  it('routes load failures to an error boundary', async () => {
    getLedgerEntriesMock.mockRejectedValueOnce(new Error('transactions unavailable'));
    renderTransactions({ from: '2026-05-01', to: '2026-05-31' });

    expect(await screen.findByText('transactions unavailable')).toBeDefined();
  });

  it('shows an optimistic create and reconciles it with refreshed server data', async () => {
    const saved = createEntry({ id: 'saved', description: 'Lunch' });
    getLedgerEntriesMock.mockResolvedValueOnce(response([])).mockResolvedValueOnce(response([saved]));
    let resolveCreate: (() => void) | undefined;
    createLedgerEntryMock.mockReturnValueOnce(new Promise((resolve) => (resolveCreate = () => resolve(saved))));
    const resource = renderTransactions({ from: '2026-05-01', to: '2026-05-31' });
    await screen.findByTestId('transactions');

    const createPromise = resource().create(entryInput({ description: 'Lunch' }));
    flush();

    expect(screen.getByTestId('transactions').textContent).toContain('optimistic-');
    expect(resource().isMutating()).toBe(true);

    resolveCreate?.();
    await createPromise;

    expect(screen.getByTestId('transactions').textContent).toBe('saved');
    expect(resource().isMutating()).toBe(false);
  });

  it('does not show an optimistic create outside of the date range', async () => {
    getLedgerEntriesMock.mockResolvedValue(response([createEntry({ id: 'first' })]));
    const resource = renderTransactions({ from: '2026-05-01', to: '2026-05-31' });
    await screen.findByText('first');

    const createPromise = resource().create(entryInput({ transactionDate: '2026-04-30' }));
    flush();

    expect(resource().isMutating()).toBe(true);
    expect(screen.getByTestId('transactions').textContent).toBe('first');
    await createPromise;
  });

  it('removes a transaction at once when it is moved out of the date range', async () => {
    getLedgerEntriesMock.mockResolvedValue(response([createEntry({ id: 'first' })]));
    vi.mocked(updateLedgerEntry).mockReturnValueOnce(new Promise(() => {}));
    const resource = renderTransactions({ from: '2026-05-01', to: '2026-05-31' });
    await screen.findByText('first');

    void resource().update('first', entryInput({ transactionDate: '2026-06-01' }));
    flush();

    expect(screen.getByTestId('transactions').textContent).toBe('');
  });

  it('calculates optimistic totals without floating-point rounding errors', async () => {
    getLedgerEntriesMock.mockResolvedValueOnce(
      response([
        createEntry({ id: 'first', amount: '0.10', entryKind: 'income' }),
        createEntry({ id: 'second', amount: '0.20', entryKind: 'income' }),
      ]),
    );
    const resource = renderTransactions({ from: '2026-05-01', to: '2026-05-31' });
    await screen.findByText('first,second');

    const createPromise = resource().create(entryInput({ amount: '0.10' }));
    flush();

    expect(resource().data.summary.incomeTotal.amount).toBe('0.30');
    expect(resource().data.summary.expenseTotal.amount).toBe('0.10');
    expect(resource().data.summary.netTotal.amount).toBe('0.20');

    await createPromise;
  });

  describe('with every kind of entry', () => {
    const ENTRIES = [
      createEntry({ id: 'income', entryKind: 'income', amount: '100.10' }),
      createEntry({ id: 'expense', amount: '30.20' }),
      createEntry({ id: 'reversal', entryKind: 'expense_reversal', amount: '10.10' }),
      createEntry({ id: 'transfer', entryKind: 'transfer', amount: '500.00', transferAccountId: 'savings' }),
    ];
    const transferInput = entryInput({ entryKind: 'transfer', description: undefined, transferAccountId: 'savings' });

    async function load() {
      getLedgerEntriesMock.mockResolvedValue(response(ENTRIES));
      for (const write of [createLedgerEntry, updateLedgerEntry, deleteLedgerEntry]) {
        vi.mocked(write as () => Promise<unknown>).mockReturnValue(new Promise(() => {}));
      }
      const resource = renderTransactions({ from: '2026-05-01', to: '2026-05-31' });
      await screen.findByText('income,expense,reversal,transfer');
      return resource;
    }

    function totals(resource: TransactionsResource) {
      const { incomeTotal, expenseTotal, netTotal } = resource.data.summary;
      return [incomeTotal.amount, expenseTotal.amount, netTotal.amount];
    }

    it.each([
      ['income', entryInput({ entryKind: 'income' }), ['110.10', '20.10', '90.00']],
      ['an expense', entryInput(), ['100.10', '30.10', '70.00']],
      ['a reversal', entryInput({ entryKind: 'expense_reversal', amount: '50' }), ['100.10', '-29.90', '130.00']],
      ['a transfer', transferInput, ['100.10', '20.10', '80.00']],
    ])('updates the totals at once when creating %s', async (_label, input, expected) => {
      const resource = await load();

      void resource().create(input);
      flush();

      expect(totals(resource())).toEqual(expected);
    });

    it.each([
      ['income', entryInput({ entryKind: 'income', amount: '200' }), ['200.00', '20.10', '179.90']],
      ['expense', entryInput({ amount: '40' }), ['100.10', '29.90', '70.20']],
      ['reversal', entryInput({ entryKind: 'expense_reversal', amount: '5' }), ['100.10', '25.20', '74.90']],
      ['transfer', { ...transferInput, amount: '1' }, ['100.10', '20.10', '80.00']],
    ])('updates the totals at once when changing the amount of the %s', async (id, input, expected) => {
      const resource = await load();

      void resource().update(id, input);
      flush();

      expect(totals(resource())).toEqual(expected);
    });

    it('updates the totals at once when an expense becomes a transfer', async () => {
      const resource = await load();

      void resource().update('expense', transferInput);
      flush();

      expect(totals(resource())).toEqual(['100.10', '-10.10', '110.20']);
      expect(resource().data.entries[1]).toMatchObject({
        id: 'expense',
        entryKind: 'transfer',
        description: null,
        category: null,
        transferAccountId: 'savings',
      });
    });

    it.each([
      [0, ['0.00', '20.10', '-20.10']],
      [1, ['100.10', '-10.10', '110.20']],
      [2, ['100.10', '30.20', '69.90']],
      [3, ['100.10', '20.10', '80.00']],
    ])('updates the totals at once when deleting entry %i', async (index, expected) => {
      const resource = await load();

      void resource().delete(ENTRIES[index]);
      flush();

      expect(totals(resource())).toEqual(expected);
    });
  });
});

describe('links of refunds before the server data arrives', () => {
  const link = (id: string) => ({ id, description: 'Test transaction', transactionDate: '2026-05-12' });
  const ENTRIES = [
    createEntry({ id: 'expense' }),
    createEntry({ id: 'refund', entryKind: 'expense_reversal', relatedLedgerEntry: link('expense') }),
    createEntry({ id: 'late-refund', entryKind: 'expense_reversal', relatedLedgerEntry: link('earlier-expense') }),
  ];

  async function load() {
    getLedgerEntriesMock.mockReset();
    getLedgerEntriesMock.mockResolvedValue(response(ENTRIES));
    for (const write of [updateLedgerEntry, deleteLedgerEntry]) {
      vi.mocked(write as () => Promise<unknown>).mockReturnValue(new Promise(() => {}));
    }
    const resource = renderTransactions({ from: '2026-05-01', to: '2026-05-31' });
    await screen.findByText('expense,refund,late-refund');
    return resource;
  }

  function linkOf(resource: TransactionsResource, id: string) {
    return resource.data.entries.find((entry) => entry.id === id)?.relatedLedgerEntry;
  }

  afterEach(cleanup);

  it('stay when a refund of an expense in another month is edited', async () => {
    const resource = await load();

    void resource().update(
      'late-refund',
      entryInput({ entryKind: 'expense_reversal', amount: '5', relatedLedgerEntryId: 'earlier-expense' }),
    );
    flush();

    expect(linkOf(resource(), 'late-refund')).toEqual(link('earlier-expense'));
  });

  it('are removed when the expense is deleted', async () => {
    const resource = await load();

    void resource().delete(ENTRIES[0]);
    flush();

    expect(linkOf(resource(), 'refund')).toBeNull();
    expect(linkOf(resource(), 'late-refund')).toEqual(link('earlier-expense'));
  });

  it.each([
    ['are removed when the expense becomes income', { entryKind: 'income' as const }, null],
    ['follow a changed expense', { description: 'Shoes' }, { ...link('expense'), description: 'Shoes' }],
    [
      'follow an expense that moves to another month',
      { transactionDate: '2026-04-30' },
      { ...link('expense'), transactionDate: '2026-04-30' },
    ],
  ])('%s', async (_label, change, expected) => {
    const resource = await load();

    void resource().update('expense', entryInput(change));
    flush();

    expect(linkOf(resource(), 'refund')).toEqual(expected);
  });
});

function renderTransactions(dateRange: IsoDateRange): () => TransactionsResource {
  let resource: TransactionsResource | undefined;
  const financeClient: FinanceClient = {
    getLedgerEntries: getLedgerEntriesMock,
    getAccounts: () => Promise.reject(new Error('not used by transactions')),
    createAccount: () => Promise.reject(new Error('not used by transactions')),
    updateAccount: () => Promise.reject(new Error('not used by transactions')),
    archiveAccount: () => Promise.reject(new Error('not used by transactions')),
    restoreAccount: () => Promise.reject(new Error('not used by transactions')),
    reorderAccounts: () => Promise.reject(new Error('not used by transactions')),
  };

  render(() => (
    <FinanceClientProvider client={financeClient}>
      <TransactionsHarness dateRange={dateRange} onResource={(value) => (resource = value)} />
    </FinanceClientProvider>
  ));

  return () => {
    if (!resource) throw new Error('Transactions resource is not initialized.');
    return resource;
  };
}

function TransactionsHarness(props: { dateRange: IsoDateRange; onResource: (value: TransactionsResource) => void }) {
  const resource = useTransactions(props.dateRange);
  props.onResource(resource);
  return (
    <Errored fallback={(error) => <span>{String((error() as Error).message)}</span>}>
      <Loading fallback={<span>Loading transactions...</span>}>
        <span data-testid="transactions">{resource.data.entries.map((entry) => entry.id).join(',')}</span>
        <span data-testid="categories">{resource.data.categories.join(',')}</span>
      </Loading>
    </Errored>
  );
}

function response(entries: LedgerEntry[]): LedgerEntriesResponse {
  return { from: '2026-05-01', to: '2026-05-31', summary: TEST_SUMMARY, entries };
}

function createEntry(partial: Partial<LedgerEntry> & Pick<LedgerEntry, 'id'>): LedgerEntry {
  return {
    entryKind: 'expense',
    transactionDate: '2026-05-12',
    amount: '10.00',
    currencyCode: 'EUR',
    description: 'Test transaction',
    category: null,
    note: null,
    financialAccountId: 'giro',
    financialAccountName: 'Girokonto',
    transferAccountId: null,
    transferAccountName: null,
    relatedLedgerEntry: null,
    createdAt: '2026-05-12T10:00:00Z',
    updatedAt: '2026-05-12T10:00:00Z',
    ...partial,
  };
}

function entryInput(partial: Partial<LedgerEntryInput> = {}): LedgerEntryInput {
  return {
    entryKind: 'expense',
    transactionDate: '2026-05-12',
    amount: '10.00',
    description: 'Test transaction',
    financialAccountId: 'giro',
    ...partial,
  };
}
