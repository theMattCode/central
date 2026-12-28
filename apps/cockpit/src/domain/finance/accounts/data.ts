import {
  action,
  affects,
  createMemo,
  createOptimisticStore,
  refresh,
  untrack,
  type Accessor,
  type Store,
} from 'solid-js';
import type { FinancialAccountInput, FinancialAccountWithBalance } from '@/domain/finance/accounts/model.ts';
import { useFinanceClient } from '@/domain/finance/FinanceClientContext.tsx';
import { getLogger } from '@/domain/finance/log.ts';
import { toAsyncResult, unwrapResult, type AsyncResult } from '@/utils/asyncResult.ts';
import { getCurrentDate } from '@/utils/datetime/datetime.ts';

export interface AccountsData {
  accounts: FinancialAccountWithBalance[];
}

/**
 * The mutations reject if the write fails. If only the following refresh fails, they resolve and the failure is available
 * as `error`.
 */
export interface AccountsResource {
  archive: (id: string) => Promise<void>;
  create: (input: FinancialAccountInput) => Promise<void>;
  /** Reading a property throws the error of a failed request. */
  data: Store<AccountsData>;
  /** Error of the latest request for the accounts. */
  error: Accessor<Error | undefined>;
  /** Shows the new order of the active accounts right away; it snaps back if the backend rejects it. */
  reorder: (accountIds: string[]) => Promise<void>;
  restore: (id: string) => Promise<void>;
  update: (id: string, input: FinancialAccountInput) => Promise<void>;
}

/** Accounts with their balances of the current day in the given time zone. */
export function useAccounts(timeZone: Accessor<string>): AccountsResource {
  const financeClient = useFinanceClient();
  const today = createMemo(() => getCurrentDate(timeZone()));
  const [result, setResult] = createOptimisticStore<AsyncResult<AccountsData>>(
    () => {
      // Requests again only if the time zone changes the day, but a refresh after midnight uses the new day.
      today();
      const date = getCurrentDate(untrack(timeZone));
      return toAsyncResult(
        async () => ({ accounts: await financeClient.getAccounts(date) }),
        (error) => getLogger().error('accounts-refresh-failed', {}, error),
      );
    },
    { value: { accounts: [] }, error: undefined },
    { name: 'accounts' },
  );
  const data: Store<AccountsData> = {
    get accounts() {
      return unwrapResult(result).accounts;
    },
  };

  const create = action(function* (input: FinancialAccountInput) {
    affects(result);
    yield financeClient.createAccount(input);
    yield refresh(result);
  });

  const update = action(function* (id: string, input: FinancialAccountInput) {
    affects(result);
    yield financeClient.updateAccount(id, input);
    yield refresh(result);
  });

  const archive = action(function* (id: string) {
    affects(result);
    yield financeClient.archiveAccount(id);
    yield refresh(result);
  });

  const restore = action(function* (id: string) {
    affects(result);
    yield financeClient.restoreAccount(id);
    yield refresh(result);
  });

  const reorder = action(function* (accountIds: string[]) {
    affects(result);
    setResult((current) => {
      if (!current.value) return;
      const active = current.value.accounts.filter((account) => account.status === 'active');
      const archived = current.value.accounts.filter((account) => account.status === 'archived');
      const reordered = accountIds.flatMap((id) => active.filter((account) => account.id === id));
      current.value.accounts = [...reordered, ...archived];
    });
    yield financeClient.reorderAccounts(accountIds);
    yield refresh(result);
  });

  return {
    archive: async (id) => void (await archive(id)),
    create: async (input) => void (await create(input)),
    data,
    error: () => result.error,
    reorder: async (accountIds) => void (await reorder(accountIds)),
    restore: async (id) => void (await restore(id)),
    update: async (id, input) => void (await update(id, input)),
  };
}
