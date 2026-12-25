import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { FinancialAccount } from '@/domain/finance/accounts/model.ts';
import { AccountsPage } from '@/domain/finance/accounts/AccountsPage.tsx';
import type { FinanceClient, TransactionsResponse } from '@/domain/finance/financeClient.ts';
import { FinanceClientProvider } from '@/domain/finance/FinanceClientContext.tsx';
import { Transactions } from '@/domain/finance/transactions/Transactions.tsx';
import { renderWithBlockedShell } from '@/testing/renderOnServer.tsx';

const ZERO = { amount: '0.00', currencyCode: 'EUR' };
const NO_TRANSACTIONS: TransactionsResponse = {
  from: '2026-05-01',
  to: '2026-05-31',
  summary: { incomeTotal: ZERO, expenseTotal: ZERO, netTotal: ZERO },
  transactions: [],
};

const getAccounts = vi.fn<FinanceClient['getAccounts']>();
const getTransactions = vi.fn<FinanceClient['getTransactions']>();
const client = { getAccounts, getTransactions } as Partial<FinanceClient> as FinanceClient;

describe('finance pages on the server', () => {
  beforeEach(() => {
    getAccounts.mockReset();
    getTransactions.mockReset();
  });

  afterEach(() => {
    vi.clearAllMocks();
  });

  it('renders the transactions error while the accounts are pending', async () => {
    let resolveAccounts: (accounts: FinancialAccount[]) => void = () => {};
    getTransactions.mockRejectedValue(new Error('transactions failed'));
    getAccounts.mockReturnValue(new Promise((resolve) => (resolveAccounts = resolve)));

    const { html, unhandledRejections } = await renderWithBlockedShell(renderTransactions, () => resolveAccounts([]));

    expect(unhandledRejections).toEqual([]);
    expect(html).toContain('transactions failed</span>');
    expect(html).toContain('Retry');
  });

  it('renders the transactions while the accounts failed', async () => {
    let resolveTransactions: (response: TransactionsResponse) => void = () => {};
    getTransactions.mockReturnValue(new Promise((resolve) => (resolveTransactions = resolve)));
    getAccounts.mockRejectedValue(new Error('accounts failed'));

    const { html, unhandledRejections } = await renderWithBlockedShell(renderTransactions, () =>
      resolveTransactions(NO_TRANSACTIONS),
    );

    expect(unhandledRejections).toEqual([]);
    expect(html).toContain('accounts failed');
    expect(html).toContain('Income');
  });

  it('completes the transactions page if both requests fail', async () => {
    getTransactions.mockRejectedValue(new Error('transactions failed'));
    getAccounts.mockRejectedValue(new Error('accounts failed'));

    const { html, unhandledRejections } = await renderWithBlockedShell(renderTransactions);

    expect(unhandledRejections).toEqual([]);
    expect(html).toContain('transactions failed</span>');
  });

  it('renders the accounts error', async () => {
    getAccounts.mockRejectedValue(new Error('accounts failed'));

    const { html, unhandledRejections } = await renderWithBlockedShell(() => (
      <FinanceClientProvider client={client}>
        <AccountsPage />
      </FinanceClientProvider>
    ));

    expect(unhandledRejections).toEqual([]);
    expect(html).toMatch(/>accounts failed</);
  });
});

function renderTransactions() {
  return (
    <FinanceClientProvider client={client}>
      <Transactions />
    </FinanceClientProvider>
  );
}
