/* @vitest-environment jsdom */
import type { ParentProps } from 'solid-js';
import { fireEvent, render, screen, waitFor, within } from '@solidjs/testing-library';
import { userEvent } from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { FinancialAccountWithBalance } from '@/domain/finance/accounts/model.ts';
import { AccountsPage } from '@/domain/finance/accounts/AccountsPage.tsx';
import type { FinanceClient } from '@/domain/finance/financeClient.ts';
import { FinanceClientProvider } from '@/domain/finance/FinanceClientContext.tsx';

// jsdom lacks the observers and the Web Animations API, which @dnd-kit/dom uses to measure and animate items.
vi.hoisted(() => {
  class NoopObserver {
    observe(_target: Element) {}
    unobserve() {}
    disconnect() {}
    takeRecords() {
      return [];
    }
  }
  // Reports every observed element as fully visible, which is when dnd-kit measures it.
  class VisibleIntersectionObserver extends NoopObserver {
    constructor(private readonly callback: IntersectionObserverCallback) {
      super();
    }

    override observe(target: Element) {
      queueMicrotask(() => {
        const rect = target.getBoundingClientRect();
        const entry = {
          target,
          isIntersecting: true,
          intersectionRatio: 1,
          boundingClientRect: rect,
          intersectionRect: rect,
        };
        this.callback([entry as IntersectionObserverEntry], this as unknown as IntersectionObserver);
      });
    }
  }
  globalThis.ResizeObserver ??= NoopObserver as unknown as typeof ResizeObserver;
  globalThis.IntersectionObserver ??= VisibleIntersectionObserver as unknown as typeof IntersectionObserver;
  window.matchMedia ??= (query: string) =>
    ({
      matches: false,
      media: query,
      addEventListener() {},
      removeEventListener() {},
    }) as unknown as MediaQueryList;
  document.getAnimations ??= () => [];
  Element.prototype.getAnimations ??= () => [];
  Element.prototype.animate ??= () =>
    ({ finished: Promise.resolve(), cancel() {}, finish() {}, addEventListener() {} }) as unknown as Animation;
});

function createAccount(
  partial: Partial<FinancialAccountWithBalance> & Pick<FinancialAccountWithBalance, 'id' | 'name'>,
): FinancialAccountWithBalance {
  return {
    id: partial.id,
    name: partial.name,
    accountType: partial.accountType ?? 'bank',
    primaryCurrencyCode: partial.primaryCurrencyCode ?? 'EUR',
    displayOrder: partial.displayOrder ?? 0,
    status: partial.status ?? 'active',
    archivedAt: partial.archivedAt ?? null,
    openingBalance: partial.openingBalance ?? null,
    balance: partial.balance ?? null,
    createdAt: partial.createdAt ?? '2026-10-17T10:00:00Z',
    updatedAt: partial.updatedAt ?? '2026-10-17T10:00:00Z',
  };
}

describe('AccountsPage', () => {
  const user = userEvent.setup();
  const getAccountsMock = vi.fn<FinanceClient['getAccounts']>();
  const createAccountMock = vi.fn<FinanceClient['createAccount']>();
  const updateAccountMock = vi.fn<FinanceClient['updateAccount']>();
  const archiveAccountMock = vi.fn<FinanceClient['archiveAccount']>();
  const restoreAccountMock = vi.fn<FinanceClient['restoreAccount']>();
  const reorderAccountsMock = vi.fn<FinanceClient['reorderAccounts']>();

  const financeClientMock: FinanceClient = {
    getCategories: () => Promise.reject(new Error('not used by accounts')),
    getLedgerEntries: () => Promise.reject(new Error('not used by accounts')),
    getAccounts: (date, options) => getAccountsMock(date, options),
    createAccount: (input) => createAccountMock(input),
    updateAccount: (id, input) => updateAccountMock(id, input),
    archiveAccount: (id) => archiveAccountMock(id),
    restoreAccount: (id) => restoreAccountMock(id),
    reorderAccounts: (ids) => reorderAccountsMock(ids),
  };

  function TestWrapper(props: ParentProps) {
    return <FinanceClientProvider client={financeClientMock}>{props.children}</FinanceClientProvider>;
  }

  beforeEach(() => {
    getAccountsMock.mockReset();
    createAccountMock.mockReset();
    updateAccountMock.mockReset();
    archiveAccountMock.mockReset();
    restoreAccountMock.mockReset();
    reorderAccountsMock.mockReset();
    getAccountsMock.mockResolvedValue([]);
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
    vi.useRealTimers();
  });

  it('shows the accounts again once a request succeeds after a failed one', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const created = createAccount({ id: 'giro', name: 'Girokonto' });
    getAccountsMock.mockRejectedValueOnce(new Error('accounts failed')).mockResolvedValue([created]);
    createAccountMock.mockResolvedValue(created);
    render(() => <AccountsPage />, { wrapper: TestWrapper });
    expect(await screen.findByText('accounts failed')).toBeDefined();

    await user.type(screen.getByLabelText('Name'), 'Girokonto');
    await user.click(screen.getByRole('button', { name: 'Add account' }));

    expect(await screen.findByText('Girokonto')).toBeDefined();
    expect(screen.queryByText('accounts failed')).toBeNull();
    expect(createAccountMock).toHaveBeenCalledTimes(1);
  });

  it('treats an account as saved if only the following refresh fails', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const giro = createAccount({ id: 'giro', name: 'Girokonto' });
    const cash = createAccount({ id: 'cash', name: 'Bargeld' });
    getAccountsMock
      .mockResolvedValueOnce([])
      .mockRejectedValueOnce(new Error('refresh failed'))
      .mockResolvedValue([giro, cash]);
    createAccountMock.mockResolvedValue(giro);
    render(() => <AccountsPage />, { wrapper: TestWrapper });
    expect(await screen.findByText('No accounts yet.')).toBeDefined();
    const name = screen.getByLabelText<HTMLInputElement>('Name');

    await user.type(name, 'Girokonto');
    await user.click(screen.getByRole('button', { name: 'Add account' }));

    expect(await screen.findByText('refresh failed')).toBeDefined();
    await waitFor(() => expect(name.value).toBe(''));
    expect(screen.getAllByRole('alert')).toHaveLength(1);

    await user.type(name, 'Bargeld');
    await user.click(screen.getByRole('button', { name: 'Add account' }));

    expect(await screen.findByText('Girokonto')).toBeDefined();
    expect(screen.getByText('Bargeld')).toBeDefined();
    expect(screen.queryByText('refresh failed')).toBeNull();
    expect(createAccountMock).toHaveBeenCalledTimes(2);
  });

  it('lists accounts with their type and currency', async () => {
    getAccountsMock.mockResolvedValue([
      createAccount({ id: 'giro', name: 'Girokonto', accountType: 'bank' }),
      createAccount({ id: 'depot', name: 'Depot', accountType: 'investment', primaryCurrencyCode: 'USD' }),
    ]);

    render(() => <AccountsPage />, { wrapper: TestWrapper });

    const list = await screen.findByRole('list', { name: 'Accounts' });
    const items = within(list).getAllByRole('listitem');
    expect(items.map((item) => item.textContent)).toEqual(['GirokontoBank · EUR–', 'DepotInvestment · USD–']);
  });

  it('shows an empty state when there are no accounts', async () => {
    render(() => <AccountsPage />, { wrapper: TestWrapper });

    expect(await screen.findByText('No accounts yet.')).toBeDefined();
  });

  it('offers every account type', async () => {
    render(() => <AccountsPage />, { wrapper: TestWrapper });

    const options = within(screen.getByLabelText('Type')).getAllByRole('option');
    expect(options.map((option) => option.textContent)).toEqual(['Cash', 'Bank', 'Credit', 'Loan', 'Investment']);
  });

  it('creates an account and shows it after reloading', async () => {
    const created = createAccount({ id: 'depot', name: 'Depot', accountType: 'investment' });
    createAccountMock.mockResolvedValue(created);
    getAccountsMock.mockResolvedValueOnce([]).mockResolvedValue([created]);
    render(() => <AccountsPage />, { wrapper: TestWrapper });

    await user.type(screen.getByLabelText('Name'), '  Depot ');
    await user.selectOptions(screen.getByLabelText('Type'), 'investment');
    await user.click(screen.getByRole('button', { name: 'Add account' }));

    expect(createAccountMock).toHaveBeenCalledWith({
      name: 'Depot',
      accountType: 'investment',
      primaryCurrencyCode: 'EUR',
      openingBalance: null,
    });
    const list = await screen.findByRole('list', { name: 'Accounts' });
    expect(within(list).getByText('Depot')).toBeDefined();
    expect((screen.getByLabelText('Name') as HTMLInputElement).value).toBe('');
  });

  it('upper-cases the currency while typing', async () => {
    render(() => <AccountsPage />, { wrapper: TestWrapper });
    const currency = screen.getByLabelText('Currency') as HTMLInputElement;

    await user.clear(currency);
    await user.type(currency, 'usd');

    expect(currency.value).toBe('USD');
  });

  it('keeps the form and shows the backend error when creating fails', async () => {
    createAccountMock.mockRejectedValue(new Error('Field primaryCurrencyCode must be an ISO 4217 code like EUR'));
    render(() => <AccountsPage />, { wrapper: TestWrapper });

    await user.type(screen.getByLabelText('Name'), 'Wallet');
    await user.click(screen.getByRole('button', { name: 'Add account' }));

    expect(await screen.findByRole('alert')).toHaveProperty(
      'textContent',
      'Field primaryCurrencyCode must be an ISO 4217 code like EUR',
    );
    expect((screen.getByLabelText('Name') as HTMLInputElement).value).toBe('Wallet');
    await waitFor(() => expect(getAccountsMock).toHaveBeenCalledTimes(1));
  });

  it('edits an account and shows the change after reloading', async () => {
    const giro = createAccount({ id: 'giro', name: 'Girokonto', accountType: 'bank' });
    const renamed = { ...giro, name: 'Main account', primaryCurrencyCode: 'CHF' };
    updateAccountMock.mockResolvedValue(renamed);
    getAccountsMock.mockResolvedValueOnce([giro]).mockResolvedValue([renamed]);
    render(() => <AccountsPage />, { wrapper: TestWrapper });

    await user.click(await screen.findByRole('button', { name: 'Edit Girokonto' }));
    const editor = screen.getByRole('form', { name: 'Edit Girokonto' });
    expect((within(editor).getByLabelText('Name') as HTMLInputElement).value).toBe('Girokonto');
    expect((within(editor).getByLabelText('Type') as HTMLSelectElement).value).toBe('bank');
    await user.clear(within(editor).getByLabelText('Name'));
    await user.type(within(editor).getByLabelText('Name'), 'Main account ');
    await user.clear(within(editor).getByLabelText('Currency'));
    await user.type(within(editor).getByLabelText('Currency'), 'chf');
    await user.click(within(editor).getByRole('button', { name: 'Save account' }));

    expect(updateAccountMock).toHaveBeenCalledWith('giro', {
      name: 'Main account',
      accountType: 'bank',
      primaryCurrencyCode: 'CHF',
      openingBalance: null,
    });
    const list = await screen.findByRole('list', { name: 'Accounts' });
    expect(await within(list).findByText('Main account')).toBeDefined();
    expect(screen.queryByRole('form', { name: 'Edit Girokonto' })).toBeNull();
  });

  it('closes the editor without saving on cancel', async () => {
    getAccountsMock.mockResolvedValue([createAccount({ id: 'giro', name: 'Girokonto' })]);
    render(() => <AccountsPage />, { wrapper: TestWrapper });

    await user.click(await screen.findByRole('button', { name: 'Edit Girokonto' }));
    await user.click(screen.getByRole('button', { name: 'Cancel editing' }));

    expect(screen.queryByRole('form', { name: 'Edit Girokonto' })).toBeNull();
    expect(updateAccountMock).not.toHaveBeenCalled();
  });

  it('keeps the editor open and shows the backend error when saving fails', async () => {
    getAccountsMock.mockResolvedValue([createAccount({ id: 'giro', name: 'Girokonto' })]);
    updateAccountMock.mockRejectedValue(new Error("The currency of a financial account with entries can't be changed"));
    render(() => <AccountsPage />, { wrapper: TestWrapper });

    await user.click(await screen.findByRole('button', { name: 'Edit Girokonto' }));
    const editor = screen.getByRole('form', { name: 'Edit Girokonto' });
    await user.clear(within(editor).getByLabelText('Currency'));
    await user.type(within(editor).getByLabelText('Currency'), 'USD');
    await user.click(within(editor).getByRole('button', { name: 'Save account' }));

    expect(await within(editor).findByRole('alert')).toHaveProperty(
      'textContent',
      "The currency of a financial account with entries can't be changed",
    );
    expect(screen.getByRole('form', { name: 'Edit Girokonto' })).toBeDefined();
  });

  it('shows archived accounts in a collapsed section without edit actions', async () => {
    getAccountsMock.mockResolvedValue([
      createAccount({ id: 'giro', name: 'Girokonto' }),
      createAccount({
        id: 'old',
        name: 'Old wallet',
        accountType: 'cash',
        status: 'archived',
        archivedAt: '2026-10-01T10:00:00Z',
      }),
    ]);
    render(() => <AccountsPage />, { wrapper: TestWrapper });

    const active = await screen.findByRole('list', { name: 'Accounts' });
    expect(
      within(active)
        .getAllByRole('listitem')
        .map((item) => item.textContent),
    ).toEqual(['GirokontoBank · EUR–']);
    const toggle = screen.getByRole('button', { name: 'Archived (1)' });
    expect(toggle.getAttribute('aria-expanded')).toBe('false');
    expect(screen.queryByRole('list', { name: 'Archived accounts' })).toBeNull();

    await user.click(toggle);

    const archived = screen.getByRole('list', { name: 'Archived accounts' });
    expect(
      within(archived)
        .getAllByRole('listitem')
        .map((item) => item.textContent),
    ).toEqual(['Old walletCash · EUR–']);
    expect(within(archived).queryByRole('button', { name: 'Edit Old wallet' })).toBeNull();
    expect(toggle.getAttribute('aria-expanded')).toBe('true');
  });

  it('hides the archived section when nothing is archived', async () => {
    getAccountsMock.mockResolvedValue([createAccount({ id: 'giro', name: 'Girokonto' })]);
    render(() => <AccountsPage />, { wrapper: TestWrapper });

    await screen.findByRole('list', { name: 'Accounts' });

    expect(screen.queryByRole('button', { name: /Archived/ })).toBeNull();
  });

  it('archives an account and shows it as archived after reloading', async () => {
    const giro = createAccount({ id: 'giro', name: 'Girokonto' });
    const archivedGiro = { ...giro, status: 'archived' as const, archivedAt: '2026-10-17T12:00:00Z' };
    archiveAccountMock.mockResolvedValue(archivedGiro);
    getAccountsMock.mockResolvedValueOnce([giro]).mockResolvedValue([archivedGiro]);
    render(() => <AccountsPage />, { wrapper: TestWrapper });

    await user.click(await screen.findByRole('button', { name: 'Archive Girokonto' }));

    expect(archiveAccountMock).toHaveBeenCalledWith('giro');
    expect(await screen.findByRole('button', { name: 'Archived (1)' })).toBeDefined();
    expect(screen.getByText('No active accounts.')).toBeDefined();
  });

  it('restores an archived account', async () => {
    const old = createAccount({
      id: 'old',
      name: 'Old wallet',
      status: 'archived',
      archivedAt: '2026-10-01T10:00:00Z',
    });
    const restored = { ...old, status: 'active' as const, archivedAt: null };
    restoreAccountMock.mockResolvedValue(restored);
    getAccountsMock.mockResolvedValueOnce([old]).mockResolvedValue([restored]);
    render(() => <AccountsPage />, { wrapper: TestWrapper });

    await user.click(await screen.findByRole('button', { name: 'Archived (1)' }));
    await user.click(screen.getByRole('button', { name: 'Restore Old wallet' }));

    expect(restoreAccountMock).toHaveBeenCalledWith('old');
    const active = await screen.findByRole('list', { name: 'Accounts' });
    expect(within(active).getByText('Old wallet')).toBeDefined();
    expect(screen.queryByRole('button', { name: /Archived/ })).toBeNull();
  });

  it('shows the backend error when archiving fails', async () => {
    getAccountsMock.mockResolvedValue([createAccount({ id: 'giro', name: 'Girokonto' })]);
    archiveAccountMock.mockRejectedValue(new Error('Financial account giro was not found'));
    render(() => <AccountsPage />, { wrapper: TestWrapper });

    await user.click(await screen.findByRole('button', { name: 'Archive Girokonto' }));

    expect(await screen.findByRole('alert')).toHaveProperty('textContent', 'Financial account giro was not found');
  });

  it('creates an account only once when the form is submitted twice', async () => {
    const created = createAccount({ id: 'giro', name: 'Girokonto' });
    let resolveCreate: (account: FinancialAccountWithBalance) => void = () => {};
    createAccountMock.mockReturnValue(new Promise((resolve) => (resolveCreate = resolve)));
    getAccountsMock.mockResolvedValueOnce([]).mockResolvedValue([created]);
    render(() => <AccountsPage />, { wrapper: TestWrapper });
    await screen.findByText('No accounts yet.');
    const submit = screen.getByRole<HTMLButtonElement>('button', { name: 'Add account' });

    await user.type(screen.getByLabelText('Name'), 'Girokonto{Enter}{Enter}');

    expect(createAccountMock).toHaveBeenCalledTimes(1);
    expect(submit.disabled).toBe(true);

    resolveCreate(created);

    expect(await screen.findByText('Girokonto')).toBeDefined();
    await waitFor(() => expect(submit.disabled).toBe(false));
  });

  it('archives an account only once on a double click', async () => {
    const giro = createAccount({ id: 'giro', name: 'Girokonto' });
    let rejectArchive: (error: Error) => void = () => {};
    archiveAccountMock.mockReturnValue(new Promise((_, reject) => (rejectArchive = reject)));
    getAccountsMock.mockResolvedValue([giro]);
    render(() => <AccountsPage />, { wrapper: TestWrapper });
    const archive = await screen.findByRole<HTMLButtonElement>('button', { name: 'Archive Girokonto' });

    await user.dblClick(archive);

    expect(archiveAccountMock).toHaveBeenCalledTimes(1);
    expect(archive.disabled).toBe(true);

    rejectArchive(new Error('archive failed'));

    expect(await screen.findByText('archive failed')).toBeDefined();
    await waitFor(() => expect(archive.disabled).toBe(false));
  });

  it('restores an account only once on a double click', async () => {
    const old = createAccount({ id: 'old', name: 'Old wallet', status: 'archived' });
    restoreAccountMock.mockReturnValue(new Promise(() => {}));
    getAccountsMock.mockResolvedValue([old]);
    render(() => <AccountsPage />, { wrapper: TestWrapper });
    await user.click(await screen.findByRole('button', { name: 'Archived (1)' }));
    const restore = screen.getByRole<HTMLButtonElement>('button', { name: 'Restore Old wallet' });

    await user.dblClick(restore);

    expect(restoreAccountMock).toHaveBeenCalledTimes(1);
    expect(restore.disabled).toBe(true);
  });

  describe('opening balance', () => {
    // The local day in Berlin is already the 28th while it is still the 27th in UTC.
    beforeEach(() => {
      vi.stubEnv('TZ', 'Europe/Berlin');
      vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-12-27T23:30:00Z') });
    });

    it('creates an account with an opening balance on the local date', async () => {
      createAccountMock.mockResolvedValue(createAccount({ id: 'loan', name: 'Loan' }));
      render(() => <AccountsPage />, { wrapper: TestWrapper });

      await user.type(screen.getByLabelText('Name'), 'Loan');
      await user.type(screen.getByLabelText('Opening balance'), '-1234,50');
      expect(screen.getByLabelText<HTMLInputElement>('Opening date').value).toBe('2026-12-28');
      await user.click(screen.getByRole('button', { name: 'Add account' }));

      expect(createAccountMock).toHaveBeenCalledWith({
        name: 'Loan',
        accountType: 'bank',
        primaryCurrencyCode: 'EUR',
        openingBalance: { amount: '-1234.50', date: '2026-12-28' },
      });
      await waitFor(() => expect(screen.getByLabelText<HTMLInputElement>('Opening balance').value).toBe(''));
    });

    it('keeps the input and shows the backend error for an invalid amount', async () => {
      createAccountMock.mockRejectedValue(new Error('Field openingBalance.amount must be between'));
      render(() => <AccountsPage />, { wrapper: TestWrapper });

      await user.type(screen.getByLabelText('Name'), 'Giro');
      await user.type(screen.getByLabelText('Opening balance'), 'abc');
      fireEvent.input(screen.getByLabelText('Opening date'), { target: { value: '2026-12-01' } });
      await user.click(screen.getByRole('button', { name: 'Add account' }));

      expect((await screen.findByRole('alert')).textContent).toContain('openingBalance.amount');
      expect(screen.getByLabelText<HTMLInputElement>('Opening balance').value).toBe('abc');
      expect(screen.getByLabelText<HTMLInputElement>('Opening date').value).toBe('2026-12-01');
    });

    it('requires a date only together with an amount', async () => {
      render(() => <AccountsPage />, { wrapper: TestWrapper });
      const date = screen.getByLabelText<HTMLInputElement>('Opening date');
      fireEvent.input(date, { target: { value: '' } });
      expect(date.required).toBe(false);

      await user.type(screen.getByLabelText('Opening balance'), '1');

      expect(date.value).toBe('');
      expect(date.required).toBe(true);
    });

    it('saves the shown date past midnight and then uses the new day', async () => {
      createAccountMock.mockResolvedValue(createAccount({ id: 'giro', name: 'Girokonto' }));
      render(() => <AccountsPage />, { wrapper: TestWrapper });
      await user.type(screen.getByLabelText('Name'), 'Girokonto');
      await user.type(screen.getByLabelText('Opening balance'), '1');

      vi.setSystemTime(new Date('2026-12-28T23:30:00Z'));
      const shownDate = screen.getByLabelText<HTMLInputElement>('Opening date').value;
      await user.click(screen.getByRole('button', { name: 'Add account' }));

      expect(shownDate).toBe('2026-12-28');
      expect(createAccountMock.mock.calls[0][0].openingBalance?.date).toBe(shownDate);
      await waitFor(() => expect(getAccountsMock).toHaveBeenLastCalledWith('2026-12-29', undefined));
      await waitFor(() => expect(screen.getByLabelText<HTMLInputElement>('Opening date').value).toBe('2026-12-29'));
    });

    it('suggests the day on which an editor is opened', async () => {
      getAccountsMock.mockResolvedValue([createAccount({ id: 'giro', name: 'Girokonto' })]);
      render(() => <AccountsPage />, { wrapper: TestWrapper });
      const edit = await screen.findByRole('button', { name: 'Edit Girokonto' });

      vi.setSystemTime(new Date('2026-12-30T12:00:00Z'));
      await user.click(edit);

      const editor = within(screen.getByRole('form', { name: 'Edit Girokonto' }));
      expect(editor.getByLabelText<HTMLInputElement>('Opening date').value).toBe('2026-12-30');
    });

    it('changes and shows a stored opening balance', async () => {
      vi.spyOn(navigator, 'language', 'get').mockReturnValue('de-DE');
      const giro = createAccount({
        id: 'giro',
        name: 'Girokonto',
        openingBalance: { amount: '100.00', date: '2026-12-01' },
        balance: { current: { amount: '100.00', currencyCode: 'EUR' }, monthEndForecast: null },
      });
      const changed = createAccount({
        ...giro,
        balance: { current: { amount: '250.00', currencyCode: 'EUR' }, monthEndForecast: null },
      });
      updateAccountMock.mockResolvedValue(changed);
      getAccountsMock.mockResolvedValueOnce([giro]).mockResolvedValue([changed]);
      render(() => <AccountsPage />, { wrapper: TestWrapper });

      await user.click(await screen.findByRole('button', { name: 'Edit Girokonto' }));
      const editor = within(screen.getByRole('form', { name: 'Edit Girokonto' }));
      const amount = editor.getByLabelText<HTMLInputElement>('Opening balance');
      expect(amount.value).toBe('100.00');
      expect(editor.getByLabelText<HTMLInputElement>('Opening date').value).toBe('2026-12-01');
      await user.clear(amount);
      await user.type(amount, '250');
      await user.click(editor.getByRole('button', { name: 'Save account' }));

      expect(updateAccountMock).toHaveBeenCalledWith('giro', {
        name: 'Girokonto',
        accountType: 'bank',
        primaryCurrencyCode: 'EUR',
        openingBalance: { amount: '250', date: '2026-12-01' },
      });
      expect(await screen.findByText('250,00 €')).toBeDefined();
    });

    it('removes the opening balance when its amount is cleared', async () => {
      const giro = createAccount({
        id: 'giro',
        name: 'Girokonto',
        openingBalance: { amount: '100.00', date: '2026-12-01' },
      });
      updateAccountMock.mockResolvedValue(giro);
      getAccountsMock.mockResolvedValue([giro]);
      render(() => <AccountsPage />, { wrapper: TestWrapper });

      await user.click(await screen.findByRole('button', { name: 'Edit Girokonto' }));
      const editor = within(screen.getByRole('form', { name: 'Edit Girokonto' }));
      await user.clear(editor.getByLabelText('Opening balance'));
      await user.click(editor.getByRole('button', { name: 'Save account' }));

      expect(updateAccountMock).toHaveBeenCalledWith('giro', expect.objectContaining({ openingBalance: null }));
    });

    it('suggests today for an existing account without an opening balance', async () => {
      getAccountsMock.mockResolvedValue([createAccount({ id: 'giro', name: 'Girokonto' })]);
      render(() => <AccountsPage />, { wrapper: TestWrapper });

      await user.click(await screen.findByRole('button', { name: 'Edit Girokonto' }));

      const editor = within(screen.getByRole('form', { name: 'Edit Girokonto' }));
      expect(editor.getByLabelText<HTMLInputElement>('Opening balance').value).toBe('');
      expect(editor.getByLabelText<HTMLInputElement>('Opening date').value).toBe('2026-12-28');
    });

    it('requests the balances for the local date', async () => {
      render(() => <AccountsPage />, { wrapper: TestWrapper });

      await screen.findByText('No accounts yet.');

      expect(getAccountsMock.mock.calls.map(([date]) => date)).toEqual(['2026-12-28']);
    });

    it.each([
      ['de-DE', ['1.000,00 €31.12.2026: -800,00 €', '10,00 $', '5,00 €']],
      ['en-US', ['€1,000.00Dec 31, 2026: -€800.00', '$10.00', '€5.00']],
    ])('shows balances with a forecast only if there is one in %s', async (locale, [giro, dollars, old]) => {
      vi.spyOn(navigator, 'language', 'get').mockReturnValue(locale);
      const money = (amount: string, currencyCode = 'EUR') => ({ amount, currencyCode });
      getAccountsMock.mockResolvedValue([
        createAccount({
          id: 'giro',
          name: 'Giro',
          balance: { current: money('1000.00'), monthEndForecast: { ...money('-800.00'), date: '2026-12-31' } },
        }),
        createAccount({
          id: 'usd',
          name: 'Dollars',
          primaryCurrencyCode: 'USD',
          balance: { current: money('10.00', 'USD'), monthEndForecast: null },
        }),
        createAccount({ id: 'new', name: 'New' }),
        createAccount({
          id: 'old',
          name: 'Old',
          status: 'archived',
          balance: { current: money('5.00'), monthEndForecast: null },
        }),
      ]);
      render(() => <AccountsPage />, { wrapper: TestWrapper });

      const texts = (name: string) =>
        within(screen.getByRole('list', { name }))
          .getAllByRole('listitem')
          .map((item) => item.textContent?.replaceAll('\u00a0', ' '));
      await screen.findByRole('list', { name: 'Accounts' });
      expect(texts('Accounts')).toEqual([`GiroBank · EUR${giro}`, `DollarsBank · USD${dollars}`, 'NewBank · EUR–']);

      await user.click(screen.getByRole('button', { name: 'Archived (1)' }));
      expect(texts('Archived accounts')).toEqual([`OldBank · EUR${old}`]);
    });
  });

  describe('reordering', () => {
    const accounts = [
      createAccount({ id: 'a', name: 'A', displayOrder: 0 }),
      createAccount({ id: 'b', name: 'B', displayOrder: 1 }),
      createAccount({ id: 'c', name: 'C', displayOrder: 2 }),
    ];

    // jsdom has no layout; give each list item its own row so dnd-kit can measure positions. Everything else
    // fills the viewport, so dnd-kit does not clip the rows as hidden by their scroll container.
    beforeEach(() => {
      vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
        const item = this.closest('li');
        if (!item?.parentElement) {
          return {
            x: 0,
            y: 0,
            top: 0,
            left: 0,
            right: 1024,
            bottom: 768,
            width: 1024,
            height: 768,
            toJSON: () => ({}),
          };
        }
        const top = Array.from(item.parentElement.children).indexOf(item) * 50;
        return { x: 0, y: top, top, left: 0, right: 300, bottom: top + 40, width: 300, height: 40, toJSON: () => ({}) };
      });
    });

    function activeNames() {
      return within(screen.getByRole('list', { name: 'Accounts' }))
        .getAllByRole('listitem')
        .map((item) => item.textContent);
    }

    it('moves an account down with the keyboard and saves the new order', async () => {
      const reordered = [accounts[1], accounts[0], accounts[2]];
      getAccountsMock.mockResolvedValueOnce(accounts).mockResolvedValue(reordered);
      reorderAccountsMock.mockResolvedValue(reordered);
      render(() => <AccountsPage />, { wrapper: TestWrapper });

      const handle = await screen.findByRole('button', { name: 'Reorder A' });
      handle.focus();
      await user.keyboard(' ');
      await user.keyboard('{ArrowDown}');
      await user.keyboard(' ');

      await waitFor(() => expect(reorderAccountsMock).toHaveBeenCalledWith(['b', 'a', 'c']));
      expect(activeNames()).toEqual(['BBank · EUR–', 'ABank · EUR–', 'CBank · EUR–']);
    });

    it('snaps back and shows the error when saving the order fails', async () => {
      getAccountsMock.mockResolvedValue(accounts);
      reorderAccountsMock.mockRejectedValue(
        new Error('Field accountIds must contain every active financial account exactly once'),
      );
      render(() => <AccountsPage />, { wrapper: TestWrapper });

      const handle = await screen.findByRole('button', { name: 'Reorder A' });
      handle.focus();
      await user.keyboard(' ');
      await user.keyboard('{ArrowDown}');
      await user.keyboard(' ');

      expect(await screen.findByRole('alert')).toHaveProperty(
        'textContent',
        'Field accountIds must contain every active financial account exactly once',
      );
      expect(activeNames()).toEqual(['ABank · EUR–', 'BBank · EUR–', 'CBank · EUR–']);
    });

    it('does not offer reordering for archived accounts', async () => {
      getAccountsMock.mockResolvedValue([
        accounts[0],
        createAccount({ id: 'old', name: 'Old', status: 'archived', archivedAt: '2026-10-01T10:00:00Z' }),
      ]);
      render(() => <AccountsPage />, { wrapper: TestWrapper });

      await user.click(await screen.findByRole('button', { name: 'Archived (1)' }));

      expect(screen.queryByRole('button', { name: 'Reorder Old' })).toBeNull();
    });
  });
});
