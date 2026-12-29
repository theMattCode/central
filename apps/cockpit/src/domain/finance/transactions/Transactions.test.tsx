/* @vitest-environment jsdom */

import { cleanup, fireEvent, render, screen, waitFor } from '@solidjs/testing-library';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { FinancialAccountWithBalance } from '@/domain/finance/accounts/model.ts';
import type { FinanceClient, LedgerEntriesResponse } from '@/domain/finance/financeClient.ts';
import { FinanceClientProvider } from '@/domain/finance/FinanceClientContext.tsx';
import { Transactions } from '@/domain/finance/transactions/Transactions.tsx';
import { createLedgerEntry, deleteLedgerEntry, updateLedgerEntry } from '@/domain/finance/transactions/api.ts';
import type { LedgerEntry } from '@/domain/finance/transactions/model.ts';

vi.mock('@/domain/finance/transactions/api.ts', () => ({
  createLedgerEntry: vi.fn(),
  deleteLedgerEntry: vi.fn(),
  updateLedgerEntry: vi.fn(),
}));

const EUR = (amount: string) => ({ amount, currencyCode: 'EUR' });
const RESPONSE: LedgerEntriesResponse = {
  from: '2026-05-01',
  to: '2026-05-31',
  summary: { incomeTotal: EUR('100.00'), expenseTotal: EUR('25.00'), netTotal: EUR('75.00') },
  entries: [],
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
const SAVINGS: FinancialAccountWithBalance = { ...GIRO, id: 'savings', name: 'Tagesgeld', displayOrder: 1 };
const OLD: FinancialAccountWithBalance = {
  ...GIRO,
  id: 'old',
  name: 'Altkonto',
  displayOrder: 2,
  status: 'archived',
  archivedAt: '2026-05-01T10:00:00Z',
};
const RENT: LedgerEntry = {
  id: 'rent',
  entryKind: 'expense',
  transactionDate: '2026-05-02',
  amount: '900.00',
  currencyCode: 'EUR',
  description: 'Rent',
  category: null,
  note: null,
  financialAccountId: 'giro',
  financialAccountName: 'Girokonto',
  transferAccountId: null,
  transferAccountName: null,
  relatedLedgerEntry: null,
  createdAt: '2026-05-02T10:00:00Z',
  updatedAt: '2026-05-02T10:00:00Z',
};

const TRANSFER: LedgerEntry = {
  ...RENT,
  id: 'transfer',
  entryKind: 'transfer',
  description: null,
  transferAccountId: 'savings',
  transferAccountName: 'Tagesgeld',
};

const getLedgerEntries = vi.fn<FinanceClient['getLedgerEntries']>();
const getAccounts = vi.fn<FinanceClient['getAccounts']>();
const getCategories = vi.fn<FinanceClient['getCategories']>();
const client = { getAccounts, getCategories, getLedgerEntries } as Partial<FinanceClient> as FinanceClient;

describe('Transactions', () => {
  beforeEach(() => {
    getLedgerEntries.mockReset();
    getAccounts.mockReset();
    getAccounts.mockResolvedValue([GIRO, SAVINGS, OLD]);
    getCategories.mockReset();
    getCategories.mockResolvedValue([]);
    for (const write of [createLedgerEntry, updateLedgerEntry, deleteLedgerEntry]) vi.mocked(write).mockReset();
    // jsdom does not implement scrolling.
    Element.prototype.scrollIntoView = vi.fn();
    vi.spyOn(console, 'error').mockImplementation(() => {});
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
  });

  it('requests the transactions again on retry', async () => {
    getLedgerEntries.mockRejectedValueOnce(new Error('transactions failed')).mockResolvedValue(RESPONSE);
    renderPage();
    expect(await screen.findByText('transactions failed')).toBeDefined();

    await userEvent.click(screen.getByRole('button', { name: 'Retry' }));

    expect(await screen.findByText('Income')).toBeDefined();
    expect(screen.queryByText('transactions failed')).toBeNull();
    expect(getLedgerEntries).toHaveBeenCalledTimes(2);
  });

  it('shows the latest error if the retry fails differently', async () => {
    getLedgerEntries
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
    getLedgerEntries.mockResolvedValue({
      ...RESPONSE,
      summary: { incomeTotal: EUR('1100.00'), expenseTotal: EUR('900.00'), netTotal: EUR('200.00') },
      entries: [RENT, { ...RENT, id: 'salary', entryKind: 'income', transactionDate: '2026-05-03', amount: '1100.00' }],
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
    getLedgerEntries.mockResolvedValue(RESPONSE);
    vi.mocked(createLedgerEntry).mockResolvedValue(RENT);
    renderPage();
    await selectGiro();
    fireEvent.input(screen.getByLabelText('Date'), { target: { value: '2020-01-15' } });
    await userEvent.type(screen.getByLabelText('Category'), 'Home');

    await userEvent.type(screen.getByLabelText('Amount'), '5{Enter}');

    expect((await screen.findByRole('status')).textContent).toMatch(
      /^Saved\. The list does not show 15\.01\.2020, only \p{L}+ \d{4}\.$/u,
    );

    await selectGiro();
    await userEvent.type(screen.getByLabelText('Category'), 'Home');
    await userEvent.type(screen.getByLabelText('Amount'), '5{Enter}');

    // The form is cleared after deciding on the notice.
    await waitFor(() => expect(screen.getByLabelText<HTMLInputElement>('Amount').value).toBe(''));
    expect(createLedgerEntry).toHaveBeenCalledTimes(2);
    expect(screen.queryByRole('status')).toBeNull();
  });

  it('keeps the type when its label is clicked', async () => {
    getLedgerEntries.mockResolvedValue(RESPONSE);
    renderPage();
    const income = await screen.findByRole('radio', { name: 'Einnahme' });
    await userEvent.click(income);

    await userEvent.click(screen.getByText('Type'));

    expect(income.getAttribute('aria-checked')).toBe('true');
    expect(screen.getByRole('radiogroup', { name: 'Type' })).toBeDefined();
    expect(screen.getByRole('radio', { name: 'Ausgabe' })).toBeDefined();
  });

  describe('while a new transaction is being saved', () => {
    let finishSaving: () => void;

    beforeEach(async () => {
      getLedgerEntries.mockResolvedValue({ ...RESPONSE, entries: [RENT] });
      vi.mocked(createLedgerEntry).mockReturnValue(new Promise((resolve) => (finishSaving = () => resolve(RENT))));
      renderPage();
      await selectGiro();
      await userEvent.type(screen.getByLabelText('Description'), 'Lunch');
      await userEvent.type(screen.getByLabelText('Category'), 'Food');
      await userEvent.type(screen.getByLabelText('Amount'), '5{Enter}');
    });

    it('locks the fields, then clears them and returns the focus', async () => {
      const amount = screen.getByLabelText<HTMLInputElement>('Amount');
      expect(amount.matches(':disabled')).toBe(true);
      expect(screen.getByLabelText('Account').matches(':disabled')).toBe(true);
      // Browsers take the focus from a disabled field. jsdom does not, not even with `blur()`, so move it away.
      const editButton = screen.getAllByRole('button', { name: 'Edit transaction' }).at(-1)!;
      editButton.focus();
      editButton.blur();
      expect(document.activeElement).toBe(document.body);

      finishSaving();

      await waitFor(() => expect(amount.value).toBe(''));
      expect(amount.matches(':disabled')).toBe(false);
      expect(document.activeElement).toBe(amount);
    });

    it('offers no actions for it until it is saved', () => {
      for (const name of ['Refund transaction', 'Edit transaction', 'Delete transaction']) {
        const [ofNewEntry, ofSavedEntry] = screen.getAllByRole<HTMLButtonElement>('button', { name });
        expect([ofNewEntry.disabled, ofSavedEntry.disabled], name).toEqual([true, false]);
      }
    });

    it('keeps a transaction that was opened for editing in the meantime', async () => {
      await userEvent.click(screen.getAllByRole('button', { name: 'Edit transaction' }).at(-1)!);

      finishSaving();

      // The list was requested on load and again after saving; the submit button is unlocked when that is done.
      await waitFor(() => expect(getLedgerEntries).toHaveBeenCalledTimes(2));
      await waitFor(() => expect(document.querySelector<HTMLButtonElement>('[type=submit]')?.disabled).toBe(false));
      expect(screen.getByLabelText<HTMLInputElement>('Description').value).toBe('Rent');
      expect(screen.getByRole('button', { name: 'Cancel edit' })).toBeDefined();
    });

    it('keeps a refund that was opened in the meantime', async () => {
      await userEvent.click(screen.getAllByRole('button', { name: 'Refund transaction' }).at(-1)!);

      finishSaving();

      await waitFor(() => expect(getLedgerEntries).toHaveBeenCalledTimes(2));
      await waitFor(() => expect(document.querySelector<HTMLButtonElement>('[type=submit]')?.disabled).toBe(false));
      expect(screen.getByText(/^Refund of Rent, /)).toBeDefined();
      expect(screen.getByLabelText<HTMLInputElement>('Amount').value).toBe('900.00');
    });
  });

  it('names the transaction that was not saved if editing was cancelled meanwhile', async () => {
    let failSaving = () => {};
    getLedgerEntries.mockResolvedValue({ ...RESPONSE, entries: [RENT] });
    vi.mocked(updateLedgerEntry).mockReturnValue(
      new Promise((_resolve, reject) => (failSaving = () => reject(new Error('backend says no')))),
    );
    renderPage();
    await userEvent.click((await screen.findAllByRole('button', { name: 'Edit transaction' }))[0]);
    await userEvent.type(screen.getByLabelText('Note'), 'May{Enter}');
    await userEvent.click(screen.getByRole('button', { name: 'Cancel edit' }));

    failSaving();

    expect(await screen.findByText('"Rent" was not saved: backend says no')).toBeDefined();
  });

  it('names the transaction that was not saved if another form is open', async () => {
    let failSaving = () => {};
    getLedgerEntries.mockResolvedValue({ ...RESPONSE, entries: [RENT] });
    vi.mocked(createLedgerEntry).mockReturnValue(
      new Promise((_resolve, reject) => (failSaving = () => reject(new Error('backend says no')))),
    );
    renderPage();
    await selectGiro();
    await userEvent.type(screen.getByLabelText('Description'), 'Lunch');
    await userEvent.type(screen.getByLabelText('Category'), 'Food');
    await userEvent.type(screen.getByLabelText('Amount'), '5{Enter}');
    await userEvent.click(screen.getAllByRole('button', { name: 'Refund transaction' }).at(-1)!);

    failSaving();

    expect(await screen.findByText('"Lunch" was not saved: backend says no')).toBeDefined();
    expect(screen.getByText(/^Refund of Rent, /)).toBeDefined();
  });

  it.each<[string, Partial<LedgerEntry>]>([
    ['Ausgabe', {}],
    ['Einnahme', { entryKind: 'income' }],
    ['Umbuchung', { entryKind: 'transfer', transferAccountId: 'savings', category: null }],
    ['Erstattung', { entryKind: 'expense_reversal' }],
  ])('fills in every field when editing an entry of type %s', async (type, partial) => {
    const entry: LedgerEntry = { ...RENT, category: 'Home', note: 'May', ...partial };
    getLedgerEntries.mockResolvedValue({ ...RESPONSE, entries: [entry] });
    renderPage();
    await screen.findByRole('option', { name: 'Tagesgeld' });
    await userEvent.click(screen.getAllByRole('button', { name: 'Edit transaction' })[0]);

    const value = (label: string) => screen.getByLabelText<HTMLInputElement | HTMLSelectElement>(label).value;
    expect(screen.getByRole('radio', { name: type }).getAttribute('aria-checked')).toBe('true');
    expect(['Date', 'Amount', 'Description', 'Note'].map(value)).toEqual(['2026-05-02', '900.00', 'Rent', 'May']);
    if (entry.entryKind === 'transfer') {
      expect(['From account', 'To account'].map(value)).toEqual(['giro', 'savings']);
    } else {
      expect(['Account', 'Category'].map(value)).toEqual(['giro', 'Home']);
    }
  });

  describe('transfers', () => {
    it('are created with two accounts and without the fields of other types', async () => {
      getLedgerEntries.mockResolvedValue(RESPONSE);
      vi.mocked(createLedgerEntry).mockResolvedValue(TRANSFER);
      renderPage();
      await userEvent.type(await screen.findByLabelText('Category'), 'left over');
      await userEvent.click(screen.getByRole('radio', { name: 'Umbuchung' }));
      expect(screen.queryByLabelText('Category')).toBeNull();
      expect(screen.queryByLabelText('Account')).toBeNull();
      fireEvent.input(screen.getByLabelText('Date'), { target: { value: '2026-05-04' } });
      await userEvent.selectOptions(await screen.findByLabelText('From account'), 'Girokonto');
      await userEvent.selectOptions(screen.getByLabelText('To account'), 'Girokonto');

      await userEvent.type(screen.getByLabelText('Amount'), '900{Enter}');
      expect(await screen.findByText('Select two different accounts.')).toBeDefined();
      expect(createLedgerEntry).not.toHaveBeenCalled();

      await userEvent.selectOptions(screen.getByLabelText('To account'), 'Tagesgeld');
      await userEvent.type(screen.getByLabelText('Amount'), '{Enter}');
      await waitFor(() => expect(createLedgerEntry).toHaveBeenCalledTimes(1));
      expect(sentData(createLedgerEntry)).toEqual({
        entryKind: 'transfer',
        transactionDate: '2026-05-04',
        amount: '900',
        financialAccountId: 'giro',
        transferAccountId: 'savings',
      });
    });

    it('are listed with both accounts and a neutral amount', async () => {
      vi.spyOn(navigator, 'language', 'get').mockReturnValue('de-DE');
      getLedgerEntries.mockResolvedValue({
        ...RESPONSE,
        entries: [TRANSFER, { ...TRANSFER, id: 'named', description: 'Vacation' }],
      });
      renderPage();
      await screen.findByText('Income');

      expect(rowTexts()).toEqual([
        '02.05.2026-Girokonto → Tagesgeld-900,00 €',
        '02.05.2026VacationGirokonto → Tagesgeld-900,00 €',
      ]);
      const text = pageText();
      expect(text).toContain('Girokonto → Tagesgeld02.05.2026900,00 €');
      expect(text).toContain('Vacation02.05.2026 - Girokonto → Tagesgeld900,00 €');
      const amount = screen.getAllByText((content) => content.startsWith('900,00'))[0];
      expect(amount.className).not.toMatch(/emerald|rose/);
    });

    it('keep an archived destination when they are edited', async () => {
      getLedgerEntries.mockResolvedValue({
        ...RESPONSE,
        entries: [{ ...TRANSFER, transferAccountId: 'old', transferAccountName: 'Altkonto' }],
      });
      renderPage();
      await userEvent.click((await screen.findAllByRole('button', { name: 'Edit transaction' }))[0]);

      expect(screen.getByRole('radio', { name: 'Umbuchung' }).getAttribute('aria-checked')).toBe('true');
      expect(screen.getByLabelText<HTMLSelectElement>('From account').value).toBe('giro');
      const destination = screen.getByLabelText<HTMLSelectElement>('To account');
      expect(destination.value).toBe('old');
      expect(destination.selectedOptions[0].textContent).toBe('Altkonto (archived)');
      expect(screen.getByLabelText<HTMLInputElement>('Amount').value).toBe('900.00');
    });

    it('can replace an expense', async () => {
      getLedgerEntries.mockResolvedValue({ ...RESPONSE, entries: [{ ...RENT, category: 'Home' }] });
      vi.mocked(updateLedgerEntry).mockResolvedValue(TRANSFER);
      renderPage();
      await userEvent.click((await screen.findAllByRole('button', { name: 'Edit transaction' }))[0]);
      expect(screen.getByLabelText<HTMLInputElement>('Category').value).toBe('Home');
      expect(Element.prototype.scrollIntoView).toHaveBeenCalled();

      await userEvent.click(screen.getByRole('radio', { name: 'Umbuchung' }));
      await userEvent.selectOptions(screen.getByLabelText('To account'), 'Tagesgeld');
      await userEvent.click(screen.getByRole('button', { name: 'Save' }));

      await waitFor(() => expect(updateLedgerEntry).toHaveBeenCalledTimes(1));
      expect(sentData(updateLedgerEntry)).toEqual({
        id: 'rent',
        entryKind: 'transfer',
        transactionDate: '2026-05-02',
        amount: '900.00',
        description: 'Rent',
        financialAccountId: 'giro',
        transferAccountId: 'savings',
      });
    });
  });

  describe('refunds', () => {
    const REFUND: LedgerEntry = {
      ...RENT,
      id: 'refund',
      entryKind: 'expense_reversal',
      amount: '50.00',
      description: 'Too much rent',
      relatedLedgerEntry: { id: 'rent', description: 'Rent', transactionDate: '2026-04-02' },
    };

    async function openRefund(expense: LedgerEntry) {
      getLedgerEntries.mockResolvedValue({ ...RESPONSE, entries: [expense] });
      vi.mocked(createLedgerEntry).mockResolvedValue(REFUND);
      renderPage();
      // Wait for the accounts, so that the account can be taken over.
      await screen.findByLabelText('Account');
      await screen.findByRole('option', { name: 'Tagesgeld' });
      await userEvent.click(screen.getAllByRole('button', { name: 'Refund transaction' })[0]);
    }

    it('are prefilled from the expense and linked to it', async () => {
      await openRefund({ ...RENT, category: 'Home', note: 'May' });

      expect(screen.getByRole('radio', { name: 'Erstattung' }).getAttribute('aria-checked')).toBe('true');
      expect(screen.getByText(/^Refund of Rent, /)).toBeDefined();
      expect(screen.getByLabelText<HTMLInputElement>('Description').value).toBe('Rent');
      expect(screen.getByLabelText<HTMLInputElement>('Category').value).toBe('Home');
      expect(screen.getByLabelText<HTMLInputElement>('Note').value).toBe('');
      expect(screen.getByLabelText<HTMLSelectElement>('Account').value).toBe('giro');
      const today = new Date().toLocaleDateString('sv-SE');
      expect(screen.getByLabelText<HTMLInputElement>('Date').value).toBe(today);

      const amount = screen.getByLabelText('Amount');
      await userEvent.clear(amount);
      await userEvent.type(amount, '50{Enter}');

      await waitFor(() => expect(createLedgerEntry).toHaveBeenCalledTimes(1));
      expect(sentData(createLedgerEntry)).toEqual({
        entryKind: 'expense_reversal',
        transactionDate: today,
        amount: '50',
        description: 'Rent',
        category: 'Home',
        financialAccountId: 'giro',
        relatedLedgerEntryId: 'rent',
      });
    });

    it('can be saved without the link', async () => {
      await openRefund(RENT);

      await userEvent.click(screen.getByRole('button', { name: 'Remove link' }));
      expect(screen.queryByText(/^Refund of Rent, /)).toBeNull();
      await userEvent.type(screen.getByLabelText('Amount'), '{Enter}');

      await waitFor(() => expect(createLedgerEntry).toHaveBeenCalledTimes(1));
      expect(sentData(createLedgerEntry)).not.toHaveProperty('relatedLedgerEntryId');
    });

    it('lose the link when the expense is deleted meanwhile', async () => {
      await openRefund(RENT);
      vi.mocked(deleteLedgerEntry).mockResolvedValue(undefined);
      vi.spyOn(window, 'confirm').mockReturnValue(true);

      await userEvent.click(screen.getAllByRole('button', { name: 'Delete transaction' })[0]);

      await waitFor(() => expect(screen.queryByText(/^Refund of Rent, /)).toBeNull());
      expect(screen.getByLabelText<HTMLInputElement>('Description').value).toBe('Rent');
      await userEvent.type(screen.getByLabelText('Amount'), '{Enter}');
      await waitFor(() => expect(createLedgerEntry).toHaveBeenCalledTimes(1));
      expect(sentData(createLedgerEntry)).not.toHaveProperty('relatedLedgerEntryId');
    });

    it('do not take over an archived account', async () => {
      await openRefund({ ...RENT, financialAccountId: 'old', financialAccountName: 'Altkonto' });

      expect(screen.getByLabelText<HTMLSelectElement>('Account').value).toBe('');
      expect(screen.queryByRole('option', { name: /Altkonto/ })).toBeNull();
    });

    it.each([
      ['takes over an active account', 'giro', 'giro'],
      ['does not take over an archived account', 'old', ''],
    ])('%s once the accounts are loaded', async (_label, financialAccountId, expected) => {
      let finishLoading: (accounts: FinancialAccountWithBalance[]) => void = () => {};
      getAccounts.mockReturnValue(new Promise((resolve) => (finishLoading = resolve)));
      getLedgerEntries.mockResolvedValue({ ...RESPONSE, entries: [{ ...RENT, financialAccountId }] });
      renderPage();
      await userEvent.click((await screen.findAllByRole('button', { name: 'Refund transaction' }))[0]);

      finishLoading([GIRO, SAVINGS, OLD]);

      await screen.findByRole('option', { name: 'Tagesgeld' });
      await waitFor(() => expect(screen.getByLabelText<HTMLSelectElement>('Account').value).toBe(expected));
    });

    it('are listed with their expense and only offered for expenses', async () => {
      vi.spyOn(navigator, 'language', 'get').mockReturnValue('de-DE');
      getLedgerEntries.mockResolvedValue({
        ...RESPONSE,
        entries: [
          REFUND,
          { ...REFUND, id: 'standalone', relatedLedgerEntry: null },
          { ...RENT, id: 'salary', entryKind: 'income' },
          TRANSFER,
        ],
      });
      renderPage();
      await screen.findByText('Income');

      expect(rowTexts().slice(0, 2)).toEqual([
        '02.05.2026Too much rentRefund of Rent, 02.04.2026Girokonto-+50,00 €',
        '02.05.2026Too much rentGirokonto-+50,00 €',
      ]);
      expect(screen.queryByRole('button', { name: 'Refund transaction' })).toBeNull();
    });

    it('keep their link when they are edited', async () => {
      getLedgerEntries.mockResolvedValue({ ...RESPONSE, entries: [REFUND] });
      vi.mocked(updateLedgerEntry).mockResolvedValue(REFUND);
      renderPage();
      await userEvent.click((await screen.findAllByRole('button', { name: 'Edit transaction' }))[0]);

      await userEvent.click(screen.getByRole('button', { name: 'Save' }));

      await waitFor(() => expect(updateLedgerEntry).toHaveBeenCalledTimes(1));
      expect(sentData(updateLedgerEntry)).toMatchObject({ id: 'refund', relatedLedgerEntryId: 'rent' });
    });
  });

  describe('category suggestions', () => {
    async function suggestions() {
      await userEvent.click(screen.getByLabelText('Category'));
      const listbox = screen.queryByRole('listbox');
      return listbox ? Array.from(listbox.children, (option) => option.textContent) : [];
    }

    it('do not depend on the shown month and include a new category after saving', async () => {
      getLedgerEntries.mockResolvedValue(RESPONSE);
      getCategories.mockResolvedValueOnce(['Food', 'Home']).mockResolvedValue(['Food', 'Gifts', 'Home']);
      vi.mocked(createLedgerEntry).mockResolvedValue(RENT);
      renderPage();
      await waitFor(async () => expect(await suggestions()).toEqual(['Food', 'Home']));

      await selectGiro();
      await userEvent.type(screen.getByLabelText('Category'), 'Gifts');
      await userEvent.type(screen.getByLabelText('Amount'), '5{Enter}');

      await waitFor(async () => expect(await suggestions()).toEqual(['Food', 'Gifts', 'Home']));
      expect(screen.getByLabelText<HTMLInputElement>('Category').value).toBe('');
    });

    it('are closed when the transaction is saved with Enter', async () => {
      getLedgerEntries.mockResolvedValue(RESPONSE);
      getCategories.mockResolvedValue(['Food', 'Home']);
      vi.mocked(createLedgerEntry).mockResolvedValue(RENT);
      renderPage();
      await waitFor(async () => expect(await suggestions()).toEqual(['Food', 'Home']));
      await selectGiro();
      await userEvent.type(screen.getByLabelText('Amount'), '5');

      await userEvent.type(screen.getByLabelText('Category'), 'Foo{Enter}');

      await waitFor(() => expect(screen.getByLabelText<HTMLInputElement>('Category').value).toBe(''));
      expect(createLedgerEntry).toHaveBeenCalledOnce();
      expect(screen.queryByRole('listbox')).toBeNull();
    });

    it('do not block the page while they are loading or after they failed', async () => {
      let failLoading: (error: Error) => void = () => {};
      getLedgerEntries.mockResolvedValue({ ...RESPONSE, entries: [RENT] });
      getCategories.mockReturnValue(new Promise((_resolve, reject) => (failLoading = reject)));
      renderPage();
      expect((await screen.findAllByText('Rent')).length).toBeGreaterThan(0);
      await userEvent.type(screen.getByLabelText('Category'), 'Food');

      failLoading(new Error('categories failed'));

      await waitFor(() => expect(console.error).toHaveBeenCalled());
      expect(screen.getByLabelText<HTMLInputElement>('Category').value).toBe('Food');
      expect(await suggestions()).toEqual([]);
      expect(rowTexts()).toHaveLength(1);
    });
  });

  describe('month selection', () => {
    beforeEach(() => {
      vi.useFakeTimers({ toFake: ['Date'], now: new Date('2027-01-15T12:00:00Z') });
      getLedgerEntries.mockImplementation(async ({ from, to }) => ({
        ...RESPONSE,
        from,
        to,
        entries: [{ ...RENT, id: from, description: `Entry of ${from}`, transactionDate: to }],
      }));
    });

    afterEach(() => {
      vi.useRealTimers();
    });

    it.each([
      ['de-DE', 'Januar 2027', 'Dezember 2026'],
      ['en-US', 'January 2027', 'December 2026'],
    ])('shows whole months for %s', async (locale, january, december) => {
      vi.spyOn(navigator, 'language', 'get').mockReturnValue(locale);
      renderPage();
      // Dated after today.
      expect((await screen.findAllByText('Entry of 2027-01-01')).length).toBeGreaterThan(0);
      expect(getLedgerEntries).toHaveBeenLastCalledWith({ from: '2027-01-01', to: '2027-01-31' });
      expect(screen.getByRole('heading', { name: january })).toBeDefined();

      await userEvent.click(screen.getByRole('button', { name: 'Previous month' }));

      expect((await screen.findAllByText('Entry of 2026-12-01')).length).toBeGreaterThan(0);
      expect(getLedgerEntries).toHaveBeenLastCalledWith({ from: '2026-12-01', to: '2026-12-31' });
      expect(screen.getByRole('heading', { name: december })).toBeDefined();

      await userEvent.click(screen.getByRole('button', { name: 'Next month' }));
      expect((await screen.findAllByText('Entry of 2027-01-01')).length).toBeGreaterThan(0);
    });

    it('follows the form, which does not depend on the month', async () => {
      renderPage();
      const form = (await screen.findByLabelText('Description')).closest('form')!;
      const previousMonth = screen.getByRole('button', { name: 'Previous month' });

      expect(form.compareDocumentPosition(previousMonth)).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
    });

    it('keeps the form and removes the notice', async () => {
      vi.mocked(createLedgerEntry).mockResolvedValue(RENT);
      renderPage();
      await selectGiro();
      fireEvent.input(screen.getByLabelText('Date'), { target: { value: '2026-12-24' } });
      await userEvent.type(screen.getByLabelText('Category'), 'Gifts');
      await userEvent.type(screen.getByLabelText('Amount'), '5{Enter}');
      expect(await screen.findByRole('status')).toBeDefined();
      await waitFor(() => expect(screen.getByLabelText<HTMLInputElement>('Amount').value).toBe(''));
      await userEvent.type(screen.getByLabelText('Description'), 'Half done');

      await userEvent.click(screen.getByRole('button', { name: 'Previous month' }));

      await screen.findAllByText('Entry of 2026-12-01');
      expect(screen.queryByRole('status')).toBeNull();
      expect(screen.getByLabelText<HTMLInputElement>('Description').value).toBe('Half done');
    });

    it('starts with the month of the local date', async () => {
      // Already December in Berlin, still November in UTC.
      vi.stubEnv('TZ', 'Europe/Berlin');
      vi.setSystemTime(new Date('2026-11-30T23:30:00Z'));
      renderPage();

      expect((await screen.findAllByText('Entry of 2026-12-01')).length).toBeGreaterThan(0);
      expect(getLedgerEntries).toHaveBeenLastCalledWith({ from: '2026-12-01', to: '2026-12-31' });
    });

    it.each(['Edit transaction', 'Refund transaction', 'Delete transaction'])(
      'removes the notice on "%s"',
      async (action) => {
        vi.mocked(createLedgerEntry).mockResolvedValue(RENT);
        vi.mocked(deleteLedgerEntry).mockResolvedValue(undefined);
        vi.spyOn(window, 'confirm').mockReturnValue(true);
        renderPage();
        await selectGiro();
        fireEvent.input(screen.getByLabelText('Date'), { target: { value: '2026-12-24' } });
        await userEvent.type(screen.getByLabelText('Category'), 'Gifts');
        await userEvent.type(screen.getByLabelText('Amount'), '5{Enter}');
        expect(await screen.findByRole('status')).toBeDefined();

        await userEvent.click((await screen.findAllByRole('button', { name: action }))[0]);

        await waitFor(() => expect(screen.queryByRole('status')).toBeNull());
      },
    );

    it('can be left when a month fails to load', async () => {
      getLedgerEntries.mockRejectedValueOnce(new Error('January failed'));
      renderPage();
      expect(await screen.findByText('January failed')).toBeDefined();

      await userEvent.click(screen.getByRole('button', { name: 'Previous month' }));

      expect((await screen.findAllByText('Entry of 2026-12-01')).length).toBeGreaterThan(0);
      expect(screen.queryByText('January failed')).toBeNull();
    });

    it('keeps the input when a month fails to load', async () => {
      renderPage();
      await userEvent.type(await screen.findByLabelText('Description'), 'Half done');
      getLedgerEntries.mockRejectedValueOnce(new Error('December failed'));

      await userEvent.click(screen.getByRole('button', { name: 'Previous month' }));
      expect(await screen.findByText('December failed')).toBeDefined();
      expect(screen.getByLabelText<HTMLInputElement>('Description').value).toBe('Half done');
      await userEvent.click(screen.getByRole('button', { name: 'Next month' }));

      expect((await screen.findByLabelText<HTMLInputElement>('Description')).value).toBe('Half done');
    });
  });

  it('keeps the input and shows the message when saving fails', async () => {
    getLedgerEntries.mockResolvedValue(RESPONSE);
    vi.mocked(createLedgerEntry).mockRejectedValue(new Error('backend says no'));
    renderPage();
    await selectGiro();
    await userEvent.type(screen.getByLabelText('Category'), 'Food');
    await userEvent.type(screen.getByLabelText('Amount'), '5{Enter}');

    expect(await screen.findByText('backend says no')).toBeDefined();
    expect(screen.getByLabelText<HTMLInputElement>('Amount').value).toBe('5');
  });

  it('keeps editing and the input when saving a change fails', async () => {
    getLedgerEntries.mockResolvedValue({ ...RESPONSE, entries: [RENT] });
    vi.mocked(updateLedgerEntry).mockRejectedValue(new Error('backend says no'));
    renderPage();
    await userEvent.click((await screen.findAllByRole('button', { name: 'Edit transaction' }))[0]);
    await userEvent.type(screen.getByLabelText('Note'), 'May{Enter}');

    expect(await screen.findByText('backend says no')).toBeDefined();
    expect(screen.getByLabelText<HTMLInputElement>('Note').value).toBe('May');
    expect(screen.getByRole('button', { name: 'Cancel edit' })).toBeDefined();
  });

  it('names a transfer when asking to delete it and shows why deleting failed', async () => {
    getLedgerEntries.mockResolvedValue({ ...RESPONSE, entries: [TRANSFER] });
    vi.mocked(deleteLedgerEntry).mockRejectedValue(new Error('still needed'));
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(true);
    renderPage();

    await userEvent.click((await screen.findAllByRole('button', { name: 'Delete transaction' }))[0]);

    expect(confirm).toHaveBeenCalledWith('Delete "Girokonto → Tagesgeld"?');
    const message = '"Girokonto → Tagesgeld" was not deleted: still needed';
    expect((await screen.findByRole('alert')).textContent).toBe(message);
    expect(Element.prototype.scrollIntoView).toHaveBeenCalled();
    expect(rowTexts()).toHaveLength(1);

    vi.mocked(deleteLedgerEntry).mockResolvedValue(undefined);
    await userEvent.click(screen.getAllByRole('button', { name: 'Delete transaction' })[0]);
    await waitFor(() => expect(deleteLedgerEntry).toHaveBeenCalledTimes(2));
    await waitFor(() => expect(screen.queryByRole('alert')).toBeNull());
  });
});

function renderPage() {
  render(() => (
    <FinanceClientProvider client={client}>
      <Transactions />
    </FinanceClientProvider>
  ));
}

/** Waits for the accounts, which load after the form is shown. */
async function selectGiro() {
  await screen.findByRole('option', { name: 'Girokonto' });
  await userEvent.selectOptions(screen.getByLabelText('Account'), 'Girokonto');
}

/** What a server function was called with, without the fields that are not sent. */
function sentData(write: unknown): unknown {
  return JSON.parse(JSON.stringify(vi.mocked(write as (options: { data: unknown }) => void).mock.lastCall?.[0].data));
}

function pageText(): string {
  return document.body.textContent.replaceAll('\u00a0', ' ');
}

/** The rows of the table for large screens without its header. */
function rowTexts(): string[] {
  return screen
    .getAllByRole('row')
    .slice(1)
    .map((row) => row.textContent.replaceAll('\u00a0', ' '));
}
