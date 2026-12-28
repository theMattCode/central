/* @vitest-environment jsdom */

import { cleanup, fireEvent, render, screen, waitFor } from '@solidjs/testing-library';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { FinancialAccountWithBalance } from '@/domain/finance/accounts/model.ts';
import type { FinanceClient, TransactionsResponse } from '@/domain/finance/financeClient.ts';
import { FinanceClientProvider } from '@/domain/finance/FinanceClientContext.tsx';
import { Transactions } from '@/domain/finance/transactions/Transactions.tsx';
import { createCashTransaction } from '@/domain/finance/transactions/api.ts';
import type { Transaction } from '@/domain/finance/transactions/model.ts';

vi.mock('@/domain/finance/transactions/api.ts', () => ({
  createCashTransaction: vi.fn(),
  deleteCashTransaction: vi.fn(),
  updateCashTransaction: vi.fn(),
}));

const EUR = (amount: string) => ({ amount, currencyCode: 'EUR' });
const RESPONSE: TransactionsResponse = {
  from: '2026-05-01',
  to: '2026-05-31',
  summary: { incomeTotal: EUR('100.00'), expenseTotal: EUR('25.00'), netTotal: EUR('75.00') },
  transactions: [],
};
const GIRO: FinancialAccountWithBalance = {
  id: 'giro',
  name: 'Girokonto',
  accountType: 'bank',
  primaryCurrencyCode: 'EUR',
  displayOrder: 0,
  status: 'active',
  archivedAt: null,
  openingBalance: null,
  balance: null,
  createdAt: '2026-05-01T10:00:00Z',
  updatedAt: '2026-05-01T10:00:00Z',
};
const RENT: Transaction = {
  id: 'rent',
  direction: 'expense',
  transactionDate: '2026-05-02',
  amount: '900.00',
  currencyCode: 'EUR',
  description: 'Rent',
  financialAccountId: 'giro',
  financialAccountName: 'Girokonto',
  createdAt: '2026-05-02T10:00:00Z',
  updatedAt: '2026-05-02T10:00:00Z',
};

const getTransactions = vi.fn<FinanceClient['getTransactions']>();
const getAccounts = vi.fn<FinanceClient['getAccounts']>();
const client = { getAccounts, getTransactions } as Partial<FinanceClient> as FinanceClient;

describe('Transactions', () => {
  beforeEach(() => {
    getTransactions.mockReset();
    getAccounts.mockReset();
    getAccounts.mockResolvedValue([GIRO]);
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

  it.each([
    ['de-DE', ['1.100,00 €', '900,00 €', '200,00 €'], '02.05.2026', '-900,00 €', '03.05.2026', '+1.100,00 €'],
    ['en-US', ['€1,100.00', '€900.00', '€200.00'], 'May 2, 2026', '-€900.00', 'May 3, 2026', '+€1,100.00'],
  ])('formats amounts and dates for %s', async (locale, totals, rentDate, rent, salaryDate, salary) => {
    vi.spyOn(navigator, 'language', 'get').mockReturnValue(locale);
    getTransactions.mockResolvedValue({
      ...RESPONSE,
      summary: { incomeTotal: EUR('1100.00'), expenseTotal: EUR('900.00'), netTotal: EUR('200.00') },
      transactions: [
        RENT,
        { ...RENT, id: 'salary', direction: 'income', transactionDate: '2026-05-03', amount: '1100.00' },
      ],
    });
    renderPage();
    await screen.findByText('Income');

    const text = document.body.textContent.replaceAll('\u00a0', ' ');
    for (const total of totals) expect(text).toContain(total);
    const rows = screen.getAllByRole('row').map((row) => row.textContent.replaceAll('\u00a0', ' '));
    expect(rows.slice(1)).toEqual([`${rentDate}RentGirokonto-${rent}`, `${salaryDate}RentGirokonto-${salary}`]);
    // The cards for small screens.
    expect(text).toContain(`Rent${rentDate} - Girokonto${rent}`);
    expect(text).toContain(`Rent${salaryDate} - Girokonto${salary}`);
  });

  it('tells that a saved transaction is outside of the shown dates', async () => {
    vi.spyOn(navigator, 'language', 'get').mockReturnValue('de-DE');
    getTransactions.mockResolvedValue(RESPONSE);
    vi.mocked(createCashTransaction).mockResolvedValue(RENT);
    renderPage();
    await userEvent.selectOptions(await screen.findByLabelText('Account'), 'Girokonto');
    fireEvent.input(screen.getByLabelText('Date'), { target: { value: '2020-01-15' } });

    await userEvent.type(screen.getByLabelText('Amount'), '5{Enter}');

    expect((await screen.findByRole('status')).textContent).toMatch(
      /^Saved\. The list does not show 15\.01\.2020, only \d{2}\.\d{2}\.\d{4} to \d{2}\.\d{2}\.\d{4}\.$/,
    );

    await userEvent.selectOptions(screen.getByLabelText('Account'), 'Girokonto');
    await userEvent.type(screen.getByLabelText('Amount'), '5{Enter}');

    await waitFor(() => expect(screen.queryByRole('status')).toBeNull());
  });

  it('keeps the direction when its label is clicked', async () => {
    getTransactions.mockResolvedValue(RESPONSE);
    renderPage();
    const income = await screen.findByRole('radio', { name: 'Einnahme' });
    await userEvent.click(income);

    await userEvent.click(screen.getByText('Direction'));

    expect(income.getAttribute('aria-checked')).toBe('true');
    expect(screen.getByRole('radiogroup', { name: 'Direction' })).toBeDefined();
    expect(screen.getByRole('radio', { name: 'Ausgabe' })).toBeDefined();
  });

  describe('while a new transaction is being saved', () => {
    let finishSaving: () => void;

    beforeEach(async () => {
      getTransactions.mockResolvedValue({ ...RESPONSE, transactions: [RENT] });
      vi.mocked(createCashTransaction).mockReturnValue(new Promise((resolve) => (finishSaving = () => resolve(RENT))));
      renderPage();
      await userEvent.selectOptions(await screen.findByLabelText('Account'), 'Girokonto');
      await userEvent.type(screen.getByLabelText('Description'), 'Lunch');
      await userEvent.type(screen.getByLabelText('Amount'), '5{Enter}');
    });

    it('locks the fields, then clears them and returns the focus', async () => {
      const amount = screen.getByLabelText<HTMLInputElement>('Amount');
      expect(amount.matches(':disabled')).toBe(true);
      expect(screen.getByLabelText('Account').matches(':disabled')).toBe(true);
      // Browsers take the focus from a disabled field. jsdom does not, not even with `blur()`, so move it away.
      const editButton = screen.getAllByRole('button', { name: 'Edit transaction' })[0];
      editButton.focus();
      editButton.blur();
      expect(document.activeElement).toBe(document.body);

      finishSaving();

      await waitFor(() => expect(amount.value).toBe(''));
      expect(amount.matches(':disabled')).toBe(false);
      expect(document.activeElement).toBe(amount);
    });

    it('keeps a transaction that was opened for editing in the meantime', async () => {
      await userEvent.click(screen.getAllByRole('button', { name: 'Edit transaction' }).at(-1)!);

      finishSaving();

      // The list was requested on load and again after saving; the submit button is unlocked when that is done.
      await waitFor(() => expect(getTransactions).toHaveBeenCalledTimes(2));
      await waitFor(() => expect(document.querySelector<HTMLButtonElement>('[type=submit]')?.disabled).toBe(false));
      expect(screen.getByLabelText<HTMLInputElement>('Description').value).toBe('Rent');
      expect(screen.getByRole('button', { name: 'Cancel edit' })).toBeDefined();
    });
  });
});

function renderPage() {
  render(() => (
    <FinanceClientProvider client={client}>
      <Transactions />
    </FinanceClientProvider>
  ));
}
