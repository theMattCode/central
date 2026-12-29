import { afterEach, beforeEach, describe, expect, it, vi, type MockInstance } from 'vitest';
import type { FinancialAccountWithBalance } from '@/domain/finance/accounts/model.ts';
import { AccountsPage } from '@/domain/finance/accounts/AccountsPage.tsx';
import type { FinanceClient, LedgerEntriesResponse } from '@/domain/finance/financeClient.ts';
import { FinanceClientProvider } from '@/domain/finance/FinanceClientContext.tsx';
import { Transactions } from '@/domain/finance/transactions/Transactions.tsx';
import { renderWithBlockedShell } from '@/testing/renderOnServer.tsx';

const ZERO = { amount: '0.00', currencyCode: 'EUR' };
const NO_ENTRIES: LedgerEntriesResponse = {
  from: '2026-05-01',
  to: '2026-05-31',
  summary: { incomeTotal: ZERO, expenseTotal: ZERO, netTotal: ZERO },
  entries: [],
};

/** The message inside of the picker's alert; the serialized data for hydration contains it as well. */
const ACCOUNT_PICKER_ERROR = /role="alert"[^>]*>(?:<!--[^>]*-->|[^<])*accounts failed(?:<!--[^>]*-->)*<\/span>/;

const getAccounts = vi.fn<FinanceClient['getAccounts']>();
const getLedgerEntries = vi.fn<FinanceClient['getLedgerEntries']>();
const client = { getAccounts, getLedgerEntries } as Partial<FinanceClient> as FinanceClient;

describe('finance pages on the server', () => {
  let consoleError: MockInstance<typeof console.error>;

  beforeEach(() => {
    getAccounts.mockReset();
    getLedgerEntries.mockReset();
    consoleError = vi.spyOn(console, 'error').mockImplementation(() => {});
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('renders the transactions error while the accounts are pending', async () => {
    let resolveAccounts: (accounts: FinancialAccountWithBalance[]) => void = () => {};
    getLedgerEntries.mockRejectedValue(new Error('transactions failed'));
    getAccounts.mockReturnValue(new Promise((resolve) => (resolveAccounts = resolve)));

    const { html, unhandledRejections } = await renderWithBlockedShell(renderTransactions, () => resolveAccounts([]));

    expect(unhandledRejections).toEqual([]);
    expect(html).toContain('transactions failed</span>');
    expect(html).toContain('Retry');
  });

  it('renders the transactions while the accounts failed', async () => {
    let resolveTransactions: (response: LedgerEntriesResponse) => void = () => {};
    getLedgerEntries.mockReturnValue(new Promise((resolve) => (resolveTransactions = resolve)));
    getAccounts.mockRejectedValue(new Error('accounts failed'));

    const { html, unhandledRejections } = await renderWithBlockedShell(renderTransactions, () =>
      resolveTransactions(NO_ENTRIES),
    );

    expect(unhandledRejections).toEqual([]);
    expect(html).toMatch(ACCOUNT_PICKER_ERROR);
    expect(html).toContain('Income');
  });

  it('completes the transactions page if both requests fail', async () => {
    getLedgerEntries.mockRejectedValue(new Error('transactions failed'));
    getAccounts.mockRejectedValue(new Error('accounts failed'));

    const { html, unhandledRejections } = await renderWithBlockedShell(renderTransactions);

    expect(unhandledRejections).toEqual([]);
    expect(html).toContain('transactions failed</span>');
    // The error replaces the form, so the account picker has no place to show its own.
    expect(html).not.toMatch(ACCOUNT_PICKER_ERROR);
    expect(consoleError).toHaveBeenCalledTimes(2);
    expect(consoleError).toHaveBeenCalledWith(
      expect.stringMatching(/transactions-refresh-failed[^]*transactions failed/),
    );
    expect(consoleError).toHaveBeenCalledWith(expect.stringMatching(/accounts-refresh-failed[^]*accounts failed/));
  });

  it('keeps the details of a failed connection out of the page', async () => {
    // Shaped like the error of Node's `fetch` when the backend refuses the connection.
    const cause = Object.assign(new Error('connect ECONNREFUSED 10.0.0.5:8080'), { address: '10.0.0.5', port: 8080 });
    const connectionError = new TypeError('fetch failed', { cause });
    getLedgerEntries.mockRejectedValue(connectionError);
    getAccounts.mockRejectedValue(connectionError);

    const { html } = await renderWithBlockedShell(renderTransactions);

    expect(html).toContain('fetch failed</span>');
    expect(html).not.toContain('10.0.0.5');
    expect(consoleError).toHaveBeenCalledWith(expect.stringContaining('10.0.0.5'));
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
