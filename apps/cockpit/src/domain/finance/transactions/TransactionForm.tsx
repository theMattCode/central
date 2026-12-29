import { Loading, Show } from 'solid-js';
import {
  MdFillAdd as AddIcon,
  MdFillClose as CancelIcon,
  MdFillSave as SaveIcon,
  MdFillSwap_horiz as TransferIcon,
  MdFillUndo as RefundIcon,
} from 'solid-icons/md';
import { Button } from '@/components/Button/Button.tsx';
import { ButtonGroup, type Option as ButtonGroupOption } from '@/components/ButtonGroup/ButtonGroup.tsx';
import { Combobox } from '@/components/Combobox/Combobox.tsx';
import { FormFields } from '@/components/FormFields/FormFields.tsx';
import { PayMoneyIcon, ReceiveMoneyIcon } from '@/components/Icon/OriginalIcons.tsx';
import { Input } from '@/components/Input/Input.tsx';
import { ResultBoundary } from '@/components/ResultBoundary/ResultBoundary.tsx';
import { Section } from '@/components/Section/Section.tsx';
import { AccountPicker } from '@/domain/finance/accounts/AccountPicker.tsx';
import type { FinancialAccount } from '@/domain/finance/accounts/model.ts';
import {
  formatRefundedExpense,
  LEDGER_CURRENCY_CODE,
  type LedgerEntryFormState,
  type LedgerEntryKind,
} from '@/domain/finance/transactions/model.ts';
import { toErrorMessage } from '@/utils/errors.ts';
import { useLocale } from '@/utils/useLocale.ts';

type Props = {
  /** Read under the form's own boundaries, so loading or failing accounts never blocks the form. */
  accounts: FinancialAccount[];
  accountsError: Error | undefined;
  /** Suggestions; new names can be entered as well. */
  categories: string[];
  editing: boolean;
  error: string | null;
  form: LedgerEntryFormState;
  isSubmitting: boolean;
  onCancel: () => void;
  onChange: (form: LedgerEntryFormState) => void;
  onSubmit: () => void;
};

const KIND_OPTIONS: (ButtonGroupOption & { id: LedgerEntryKind })[] = [
  {
    id: 'expense',
    text: 'Ausgabe',
    style: { optionColor: 'var(--color-sem-negative)' },
    icon: PayMoneyIcon,
  },
  {
    id: 'income',
    text: 'Einnahme',
    style: { optionColor: 'var(--color-sem-positive)' },
    icon: ReceiveMoneyIcon,
  },
  {
    id: 'transfer',
    text: 'Umbuchung',
    style: { optionColor: 'var(--color-pri)' },
    icon: TransferIcon,
  },
  {
    id: 'expense_reversal',
    text: 'Erstattung',
    style: { optionColor: 'var(--color-sem-positive)' },
    icon: RefundIcon,
  },
];

export function TransactionForm(props: Props) {
  const updateForm = (patch: Partial<LedgerEntryFormState>) => props.onChange({ ...props.form, ...patch });
  const locale = useLocale();
  const isTransfer = () => props.form.entryKind === 'transfer';

  return (
    <Section>
      <form
        class="w-full flex flex-col gap-4"
        onSubmit={(event) => {
          event.preventDefault();
          void props.onSubmit();
        }}
      >
        <FormFields
          class="w-full grid grid-cols-1 @md:grid-cols-2 @4xl:grid-cols-4 gap-4"
          disabled={props.isSubmitting}
        >
          <div class="col-span-full flex flex-col gap-1 text-sm text-(--color-txt-sec)">
            <span id="transaction-kind-label">Type</span>
            <ButtonGroup
              aria-labelledby="transaction-kind-label"
              defaultValue={KIND_OPTIONS[0]}
              value={KIND_OPTIONS.find((option) => option.id === props.form.entryKind)}
              options={KIND_OPTIONS}
              onChanged={(option) => updateForm({ entryKind: option.id as LedgerEntryKind })}
            />
          </div>
          <Show when={props.form.entryKind === 'expense_reversal' && props.form.relatedLedgerEntry}>
            {(expense) => (
              <p class="col-span-full flex flex-wrap gap-x-2 text-sm text-(--color-txt-sec)">
                <span>{formatRefundedExpense(expense(), locale())}</span>
                <button
                  type="button"
                  class="text-(--color-pri) underline"
                  onClick={() => updateForm({ relatedLedgerEntry: null })}
                >
                  Remove link
                </button>
              </p>
            )}
          </Show>
          <label class="w-full flex flex-col gap-1 text-sm text-(--color-txt-sec)">
            Date
            <Input
              type="date"
              value={props.form.transactionDate}
              onInput={(event) => updateForm({ transactionDate: event.currentTarget.value })}
            />
          </label>
          <label class="w-full flex flex-col gap-1 text-sm text-(--color-txt-sec)">
            Amount
            <Input
              inputmode="decimal"
              value={props.form.amount}
              placeholder="0.00"
              onInput={(event) => updateForm({ amount: event.currentTarget.value })}
            />
          </label>
          <Loading
            fallback={
              <AccountPicker accounts={null} currencyCode={LEDGER_CURRENCY_CODE} value="" onChange={() => {}} />
            }
          >
            <ResultBoundary
              error={props.accountsError}
              fallback={(error) => (
                <AccountPicker
                  accounts={null}
                  error={toErrorMessage(error())}
                  currencyCode={LEDGER_CURRENCY_CODE}
                  value=""
                  onChange={() => {}}
                />
              )}
            >
              <AccountPicker
                accounts={props.accounts}
                label={isTransfer() ? 'From account' : 'Account'}
                rejectArchived={!props.editing}
                currencyCode={LEDGER_CURRENCY_CODE}
                value={props.form.financialAccountId}
                onChange={(financialAccountId) => updateForm({ financialAccountId })}
              />
              <Show when={isTransfer()}>
                <AccountPicker
                  accounts={props.accounts}
                  label="To account"
                  currencyCode={LEDGER_CURRENCY_CODE}
                  value={props.form.transferAccountId}
                  onChange={(transferAccountId) => updateForm({ transferAccountId })}
                />
              </Show>
            </ResultBoundary>
          </Loading>
          <label class="flex flex-col gap-1 text-sm text-(--color-txt-sec)">
            Description
            <Input
              value={props.form.description}
              onInput={(event) => updateForm({ description: event.currentTarget.value })}
            />
          </label>
          <Show when={!isTransfer()}>
            <div class="flex flex-col gap-1 text-sm text-(--color-txt-sec)">
              <label for="transaction-category">Category</label>
              <Combobox
                id="transaction-category"
                options={props.categories}
                placeholder="Select or enter a new one"
                value={props.form.category}
                onChange={(category) => updateForm({ category })}
              />
            </div>
          </Show>
          <label class="flex flex-col gap-1 text-sm text-(--color-txt-sec)">
            Note
            <Input value={props.form.note} onInput={(event) => updateForm({ note: event.currentTarget.value })} />
          </label>
        </FormFields>
        <div class="flex gap-4 justify-end">
          <Show when={props.editing}>
            <Button
              type="button"
              aria-label="Cancel edit"
              title="Cancel"
              onClick={props.onCancel}
              icon={CancelIcon}
              text="Cancel"
            />
          </Show>
          <Button
            type="submit"
            name={props.editing ? 'Save Transaction' : 'Add transaction'}
            text={props.editing ? 'Save' : 'Add'}
            icon={props.editing ? SaveIcon : AddIcon}
            disabled={props.isSubmitting}
          />
        </div>
        <Show when={props.error}>
          <div class="rounded-md border border-red-500/40 bg-red-500/10 px-3 py-2 text-sm text-red-600 dark:text-red-300">
            {props.error}
          </div>
        </Show>
      </form>
    </Section>
  );
}
