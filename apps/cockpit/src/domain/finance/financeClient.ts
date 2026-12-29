import { createServerFn } from '@tanstack/solid-start';
import { fetchJson, resolveBackendBaseUrl } from '@/utils/backend.ts';
import type { LedgerEntry, Summary } from '@/domain/finance/transactions/model.ts';
import {
  type FinancialAccount,
  type FinancialAccountInput,
  type FinancialAccountWithBalance,
  validateFinancialAccountIdInput,
  validateFinancialAccountInput,
  validateReorderFinancialAccountsInput,
  validateUpdateFinancialAccountInput,
} from '@/domain/finance/accounts/model.ts';
import { isIsoDate, isIsoDateRange, type IsoDate, type IsoDateRange } from '@/utils/datetime/datetime.ts';

export interface FinanceClient {
  getLedgerEntries(input: IsoDateRange, options?: { signal?: AbortSignal }): Promise<LedgerEntriesResponse>;
  /** Names of all categories, regardless of any dates. */
  getCategories(options?: { signal?: AbortSignal }): Promise<string[]>;
  /** All accounts with their balance on `date`. */
  getAccounts(date: IsoDate, options?: { signal?: AbortSignal }): Promise<FinancialAccountWithBalance[]>;
  createAccount(input: FinancialAccountInput): Promise<FinancialAccount>;
  updateAccount(id: string, input: FinancialAccountInput): Promise<FinancialAccount>;
  archiveAccount(id: string): Promise<FinancialAccount>;
  restoreAccount(id: string): Promise<FinancialAccount>;
  reorderAccounts(accountIds: string[]): Promise<FinancialAccount[]>;
}

// TODO remove export (once api.ts is migrated to finance client)
export function getLedgerEntriesURL(): URL {
  return new URL('api/v1/finance/ledger-entries', resolveBackendBaseUrl());
}

function getAccountsURL(path = ''): URL {
  return new URL(`api/v1/finance/accounts${path}`, resolveBackendBaseUrl());
}

export interface LedgerEntriesResponse extends IsoDateRange {
  summary: Summary;
  entries: LedgerEntry[];
}

async function requestLedgerEntries(from: string, to: string): Promise<LedgerEntriesResponse> {
  const url = getLedgerEntriesURL();
  url.searchParams.set('from', from);
  url.searchParams.set('to', to);
  return fetchJson<LedgerEntriesResponse>(url);
}

function validateLedgerEntriesParameters(input: unknown): IsoDateRange {
  if (!isIsoDateRange(input)) {
    throw new Error(`invalid ledger entries parameters: ${input}`);
  }
  return input;
}

const fetchLedgerEntries = createServerFn({ method: 'GET' })
  .validator(validateLedgerEntriesParameters)
  .handler(async ({ data }) => requestLedgerEntries(data.from, data.to));

const fetchCategories = createServerFn({ method: 'GET' }).handler(async () => {
  const response = await fetchJson<{ categories: string[] }>(
    new URL('api/v1/finance/categories', resolveBackendBaseUrl()),
  );
  return response.categories;
});

export function validateBalanceDate(input: unknown): IsoDate {
  if (!isIsoDate(input)) {
    throw new Error('Invalid balance date.');
  }
  return input;
}

export function getAccountsListURL(date: IsoDate): URL {
  const url = getAccountsURL();
  url.searchParams.set('date', date);
  return url;
}

const fetchAccounts = createServerFn({ method: 'GET' })
  .validator(validateBalanceDate)
  .handler(async ({ data }) => {
    const response = await fetchJson<{ accounts: FinancialAccountWithBalance[] }>(getAccountsListURL(data));
    return response.accounts;
  });

const postAccount = createServerFn({ method: 'POST' })
  .validator(validateFinancialAccountInput)
  .handler(async ({ data }) =>
    fetchJson<FinancialAccount>(getAccountsURL(), { method: 'POST', body: JSON.stringify(data) }),
  );

const putAccount = createServerFn({ method: 'POST' })
  .validator(validateUpdateFinancialAccountInput)
  .handler(async ({ data }) =>
    fetchJson<FinancialAccount>(getAccountsURL(`/${encodeURIComponent(data.id)}`), {
      method: 'PUT',
      body: JSON.stringify(data.account),
    }),
  );

const postArchiveAccount = createServerFn({ method: 'POST' })
  .validator(validateFinancialAccountIdInput)
  .handler(async ({ data }) =>
    fetchJson<FinancialAccount>(getAccountsURL(`/${encodeURIComponent(data.id)}/archive`), { method: 'POST' }),
  );

const postRestoreAccount = createServerFn({ method: 'POST' })
  .validator(validateFinancialAccountIdInput)
  .handler(async ({ data }) =>
    fetchJson<FinancialAccount>(getAccountsURL(`/${encodeURIComponent(data.id)}/restore`), { method: 'POST' }),
  );

const putAccountOrder = createServerFn({ method: 'POST' })
  .validator(validateReorderFinancialAccountsInput)
  .handler(async ({ data }) => {
    const response = await fetchJson<{ accounts: FinancialAccount[] }>(getAccountsURL('/order'), {
      method: 'PUT',
      body: JSON.stringify(data),
    });
    return response.accounts;
  });

export const DEFAULT_FINANCE_CLIENT: FinanceClient = {
  getLedgerEntries: ({ from, to }, { signal } = {}) => fetchLedgerEntries({ data: { from, to }, signal }),
  getCategories: ({ signal } = {}) => fetchCategories({ signal }),
  getAccounts: (date, { signal } = {}) => fetchAccounts({ data: date, signal }),
  createAccount: (input) => postAccount({ data: input }),
  updateAccount: (id, account) => putAccount({ data: { id, account } }),
  archiveAccount: (id) => postArchiveAccount({ data: { id } }),
  restoreAccount: (id) => postRestoreAccount({ data: { id } }),
  reorderAccounts: (accountIds) => putAccountOrder({ data: { accountIds } }),
};
