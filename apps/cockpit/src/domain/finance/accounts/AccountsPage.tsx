import { createMemo, createSignal, flush, Loading, Show } from 'solid-js';
import { MdFillAdd as AddIcon } from 'solid-icons/md';
import { ResultBoundary } from '@/components/ResultBoundary/ResultBoundary.tsx';
import { Section } from '@/components/Section/Section.tsx';
import { AccountEditor } from '@/domain/finance/accounts/AccountEditor.tsx';
import { ArchivedAccounts } from '@/domain/finance/accounts/ArchivedAccounts.tsx';
import { useAccounts } from '@/domain/finance/accounts/data.ts';
import { ErrorMessage } from '@/domain/finance/accounts/ErrorMessage.tsx';
import { createEmptyFinancialAccountInput } from '@/domain/finance/accounts/model.ts';
import { SortableAccountList } from '@/domain/finance/accounts/SortableAccountList.tsx';
import { getCurrentDate } from '@/utils/datetime/datetime.ts';
import { useTimeZone } from '@/utils/datetime/useTimeZone.ts';
import { toErrorMessage } from '@/utils/errors.ts';

export function AccountsPage() {
  const timeZone = useTimeZone();
  // A memo, so the forms submit the date they show even if the page stays open past midnight.
  const today = createMemo(() => getCurrentDate(timeZone()));
  const accounts = useAccounts(timeZone);
  const [actionError, setActionError] = createSignal<string | null>(null);
  const [isChangingStatus, setIsChangingStatus] = createSignal(false);

  const activeAccounts = createMemo(() => accounts.data.accounts.filter((account) => account.status === 'active'));
  const archivedAccounts = createMemo(() => accounts.data.accounts.filter((account) => account.status === 'archived'));

  const runAccountAction = async (accountAction: () => Promise<void>) => {
    setActionError(null);
    // Without this, Solid holds the writes back until the action is done.
    flush();
    try {
      await accountAction();
    } catch (error) {
      setActionError(toErrorMessage(error));
    }
  };

  /** Archives or restores an account; one at a time, so a double click does not send the request twice. */
  const changeStatus = async (statusAction: () => Promise<void>) => {
    if (isChangingStatus()) return;
    setIsChangingStatus(true);
    await runAccountAction(statusAction);
    setIsChangingStatus(false);
  };

  return (
    <>
      <Section>
        <AccountEditor
          label="New account"
          initialValue={createEmptyFinancialAccountInput()}
          today={today()}
          submitLabel="Add account"
          submitText="Add"
          submitIcon={AddIcon}
          resetOnSuccess
          onSubmit={accounts.create}
        />
      </Section>
      <Show when={actionError()}>{(message) => <ErrorMessage message={message()} />}</Show>
      <Loading fallback={<p class="text-sm text-(--color-txt-sec)">Loading accounts...</p>}>
        <ResultBoundary
          error={accounts.error()}
          fallback={(error) => <ErrorMessage message={toErrorMessage(error())} />}
        >
          <SortableAccountList
            accounts={activeAccounts()}
            today={today()}
            emptyMessage={archivedAccounts().length > 0 ? 'No active accounts.' : 'No accounts yet.'}
            isChangingStatus={isChangingStatus()}
            onUpdate={accounts.update}
            onArchive={(account) => void changeStatus(() => accounts.archive(account.id))}
            onReorder={(accountIds) => void runAccountAction(() => accounts.reorder(accountIds))}
          />
          <Show when={archivedAccounts().length > 0}>
            <ArchivedAccounts
              accounts={archivedAccounts()}
              isChangingStatus={isChangingStatus()}
              onRestore={(account) => void changeStatus(() => accounts.restore(account.id))}
            />
          </Show>
        </ResultBoundary>
      </Loading>
    </>
  );
}
