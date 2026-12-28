/* @vitest-environment jsdom */

import { cleanup, render, screen } from '@solidjs/testing-library';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { FinanceClient, TransactionsResponse } from '@/domain/finance/financeClient.ts';
import { FinanceClientProvider } from '@/domain/finance/FinanceClientContext.tsx';
import { Transactions } from '@/domain/finance/transactions/Transactions.tsx';

const EUR = (amount: string) => ({ amount, currencyCode: 'EUR' });
const RESPONSE: TransactionsResponse = {
  from: '2026-05-01',
  to: '2026-05-31',
  summary: { incomeTotal: EUR('100.00'), expenseTotal: EUR('25.00'), netTotal: EUR('75.00') },
  transactions: [],
};

const getTransactions = vi.fn<FinanceClient['getTransactions']>();
const getAccounts = vi.fn<FinanceClient['getAccounts']>();
const client = { getAccounts, getTransactions } as Partial<FinanceClient> as FinanceClient;

describe('Transactions', () => {
  beforeEach(() => {
    getTransactions.mockReset();
    getAccounts.mockReset();
    getAccounts.mockResolvedValue([]);
    vi.spyOn(console, 'error').mockImplementation(() => {});
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it('requests the transactions again on retry', async () => {
    getTransactions.mockRejectedValueOnce(new Error('transactions failed')).mockResolvedValue(RESPONSE);
    renderPage();
    expect(await screen.findByText('transactions failed')).toBeDefined();

    await userEvent.click(screen.getByRole('button', { name: 'Retry' }));

    expect(await screen.findByText('Income')).toBeDefined();
    expect(screen.queryByText('transactions failed')).toBeNull();
    expect(getTransactions).toHaveBeenCalledTimes(2);
  });

  it('shows the latest error if the retry fails differently', async () => {
    getTransactions
      .mockRejectedValueOnce(new Error('first failure'))
      .mockRejectedValueOnce(new Error('second failure'))
      .mockResolvedValue(RESPONSE);
    renderPage();
    expect(await screen.findByText('first failure')).toBeDefined();

    await userEvent.click(screen.getByRole('button', { name: 'Retry' }));
    expect(await screen.findByText('second failure')).toBeDefined();
    expect(screen.queryByText('first failure')).toBeNull();

    await userEvent.click(screen.getByRole('button', { name: 'Retry' }));
    expect(await screen.findByText('Income')).toBeDefined();
  });
});

function renderPage() {
  render(() => (
    <FinanceClientProvider client={client}>
      <Transactions />
    </FinanceClientProvider>
  ));
}
