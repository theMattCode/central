import { createEffect, createStore, Loading, Show, untrack } from 'solid-js';
import { MdFillChevron_left as PreviousIcon, MdFillChevron_right as NextIcon } from 'solid-icons/md';
import { Button } from '@/components/Button/Button.tsx';
import { ResultBoundary } from '@/components/ResultBoundary/ResultBoundary.tsx';
import { useAccounts } from '@/domain/finance/accounts/data.ts';
import { useCategories } from '@/domain/finance/transactions/categories.ts';
import { useTransactions } from '@/domain/finance/transactions/data.ts';
import {
  createEmptyLedgerEntryFormState,
  createRefundFormState,
  getEntryTitle,
  toLedgerEntryFormState,
  toLedgerEntryInput,
  type LedgerEntry,
} from '@/domain/finance/transactions/model.ts';
import { SummaryStrip } from '@/domain/finance/transactions/SummaryStrip.tsx';
import { TransactionForm } from '@/domain/finance/transactions/TransactionForm.tsx';
import { TransactionList } from '@/domain/finance/transactions/TransactionList.tsx';
import { formatDate, formatMonth, getCurrentDate, isInDateRange } from '@/utils/datetime/datetime.ts';
import { useMonthRange } from '@/utils/datetime/useMonthRange.ts';
import { useTimeZone } from '@/utils/datetime/useTimeZone.ts';
import { toErrorMessage } from '@/utils/errors.ts';
import { useLocale } from '@/utils/useLocale.ts';

export function Transactions() {
  const timeZone = useTimeZone();
  const locale = useLocale();
  const { dateRange, moveByMonths } = useMonthRange(timeZone);
  const transactions = useTransactions(dateRange);
  const accounts = useAccounts(timeZone);
  const categories = useCategories();

  let formContainer: HTMLDivElement | undefined;
  let monthNavigation: HTMLDivElement | undefined;
  /** Counts how often the form got other content or was cancelled, to notice that while an entry is being saved. */
  let openedForms = 0;

  const [state, setState] = createStore({
    form: createEmptyLedgerEntryFormState(untrack(() => getCurrentDate(timeZone()))),
    editingEntryId: null as string | null,
    formError: null as string | null,
    /** Shown above the list, because it does not concern the content of the form. */
    deleteError: null as string | null,
    /** Tells that a saved transaction is missing in the list on purpose. */
    notice: null as string | null,
  });

  // The date suggested by the server is replaced by the date of the browser, unless another one was picked.
  createEffect(
    () => getCurrentDate(timeZone()),
    (today, previous) => {
      setState((current) => {
        if (!current.editingEntryId && current.form.transactionDate === previous) {
          current.form.transactionDate = today;
        }
      });
    },
  );

  const resetForm = () => {
    setState((current) => {
      current.editingEntryId = null;
      current.form = createEmptyLedgerEntryFormState(getCurrentDate(timeZone()));
      current.formError = null;
    });
  };

  /** The entries are below the form, which may be out of view. */
  const showForm = () => formContainer?.scrollIntoView({ behavior: 'smooth', block: 'start' });

  const cancelForm = () => {
    openedForms++;
    resetForm();
  };

  const startEdit = (entry: LedgerEntry) => {
    openedForms++;
    setState((current) => {
      current.editingEntryId = entry.id;
      current.form = toLedgerEntryFormState(entry);
      current.formError = null;
      current.deleteError = null;
      current.notice = null;
    });
    showForm();
  };

  const startRefund = (expense: LedgerEntry) => {
    openedForms++;
    setState((current) => {
      current.editingEntryId = null;
      current.form = createRefundFormState(expense, getCurrentDate(timeZone()));
      current.formError = null;
      current.deleteError = null;
      current.notice = null;
    });
    showForm();
  };

  const showMonth = (months: number) => {
    setState((current) => {
      current.deleteError = null;
      current.notice = null;
    });
    moveByMonths(months);
  };

  const submitForm = async () => {
    setState((current) => {
      current.formError = null;
      current.deleteError = null;
      current.notice = null;
    });
    const submittedId = state.editingEntryId;
    const submittedForm = openedForms;
    const submittedTitle = state.form.description.trim() || 'Transaction';

    try {
      const input = toLedgerEntryInput(state.form, { isNew: !submittedId });
      if (submittedId) {
        await transactions.update(submittedId, input);
      } else {
        await transactions.create(input);
      }
      if (!isInDateRange(input.transactionDate, dateRange)) {
        const notice = `Saved. The list does not show ${formatDate(input.transactionDate, locale())}, only ${formatMonth(dateRange.from, locale())}.`;
        setState((current) => void (current.notice = notice));
      }
      // Keep the form if another transaction or a refund was opened in the meantime.
      if (openedForms === submittedForm) resetForm();
      // The transaction may have introduced a category.
      if (input.category) void categories.reload();
    } catch (error) {
      const message = toErrorMessage(error);
      setState((current) => {
        current.formError = openedForms === submittedForm ? message : `"${submittedTitle}" was not saved: ${message}`;
      });
    }
  };

  const deleteTransaction = async (entry: LedgerEntry) => {
    if (!window.confirm(`Delete "${getEntryTitle(entry)}"?`)) {
      return;
    }
    setState((current) => {
      current.formError = null;
      current.deleteError = null;
      current.notice = null;
    });

    try {
      await transactions.delete(entry);
      if (state.editingEntryId === entry.id) {
        resetForm();
      } else if (state.form.relatedLedgerEntry?.id === entry.id) {
        // The open refund stays as a refund without a link, like the saved ones.
        setState((current) => void (current.form.relatedLedgerEntry = null));
      }
    } catch (error) {
      const message = `"${getEntryTitle(entry)}" was not deleted: ${toErrorMessage(error)}`;
      setState((current) => void (current.deleteError = message));
      monthNavigation?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  };

  return (
    <>
      {/* Above the panels below, which the category suggestions may overlap. */}
      <div ref={formContainer} class="relative z-10 w-full">
        <TransactionForm
          accounts={accounts.data.accounts}
          accountsError={accounts.error()}
          categories={categories.names()}
          editing={Boolean(state.editingEntryId)}
          error={state.formError}
          form={state.form}
          isSubmitting={transactions.isMutating()}
          onCancel={cancelForm}
          onChange={(form) => setState((current) => void (current.form = form))}
          onSubmit={submitForm}
        />
      </div>
      <Show when={state.notice}>
        <p class="text-sm text-(--color-txt-sec)" role="status">
          {state.notice}
        </p>
      </Show>
      <div ref={monthNavigation} class="w-full flex items-center justify-between gap-2">
        <Button
          type="button"
          aria-label="Previous month"
          title="Previous month"
          icon={PreviousIcon}
          onClick={() => showMonth(-1)}
        />
        <h2 class="text-lg font-semibold">{formatMonth(dateRange.from, locale())}</h2>
        <Button type="button" aria-label="Next month" title="Next month" icon={NextIcon} onClick={() => showMonth(1)} />
      </div>
      <Show when={state.deleteError}>
        <p
          class="w-full rounded-md border border-red-500/40 bg-red-500/10 px-3 py-2 text-sm text-red-600 dark:text-red-300"
          role="alert"
        >
          {state.deleteError}
        </p>
      </Show>
      <Loading fallback={<p class="text-sm text-(--color-txt-sec)">Loading transactions...</p>}>
        <ResultBoundary
          error={transactions.error()}
          fallback={(error, reset) => (
            <TransactionsError error={error()} onRetry={() => void transactions.reload().then(reset)} />
          )}
        >
          <SummaryStrip summary={transactions.data.summary} />
          <Show when={transactions.isRefreshing()}>
            <p class="text-sm text-(--color-txt-sec)">Updating transactions...</p>
          </Show>
          <TransactionList
            entries={transactions.data.entries}
            onDelete={deleteTransaction}
            onEdit={startEdit}
            onRefund={startRefund}
          />
        </ResultBoundary>
      </Loading>
    </>
  );
}

function TransactionsError(props: { error: unknown; onRetry: () => void }) {
  return (
    <div class="flex flex-col gap-2 rounded-md border border-red-500/40 bg-red-500/10 px-3 py-2 text-sm text-red-600 dark:text-red-300">
      <span>{toErrorMessage(props.error)}</span>
      <button class="self-start underline" onClick={props.onRetry} type="button">
        Retry
      </button>
    </div>
  );
}
