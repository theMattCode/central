import { For, Show } from 'solid-js';
import type { JSX } from '@solidjs/web';
import { MdFillDelete_outline as DeleteIcon, MdFillEdit as EditIcon, MdFillUndo as RefundIcon } from 'solid-icons/md';
import { Icon } from '@/components/Icon/Icon.tsx';
import { Section } from '@/components/Section/Section.tsx';
import { formatMoney } from '@/domain/finance/amount.ts';
import {
  formatAccounts,
  formatRefundedExpense,
  getEntryTitle,
  isBeingCreated,
  type LedgerEntry,
  type LedgerEntryKind,
} from '@/domain/finance/transactions/model.ts';
import { formatDate } from '@/utils/datetime/datetime.ts';
import { useLocale } from '@/utils/useLocale.ts';

type EntryHandlers = {
  onDelete: (entry: LedgerEntry) => void;
  onEdit: (entry: LedgerEntry) => void;
  onRefund: (expense: LedgerEntry) => void;
};

type EntryProps = EntryHandlers & { entry: LedgerEntry };

export function TransactionList(props: EntryHandlers & { entries: LedgerEntry[] }) {
  return (
    <Show
      when={props.entries.length > 0}
      fallback={
        <Section>
          <p class="text-sm text-(--color-txt-sec)">No transactions for this month.</p>
        </Section>
      }
    >
      <Section>
        <div class="w-full hidden overflow-x-auto sm:block">
          <table class="w-full border-separate border-spacing-0 text-sm">
            <thead class="text-left text-(--color-txt-sec)">
              <tr>
                <th class="border-b border-(--color-section-border) py-2 pr-3 font-medium">Date</th>
                <th class="border-b border-(--color-section-border) py-2 pr-3 font-medium">Description</th>
                <th class="border-b border-(--color-section-border) py-2 pr-3 font-medium">Account</th>
                <th class="border-b border-(--color-section-border) py-2 pr-3 font-medium">Category</th>
                <th class="border-b border-(--color-section-border) py-2 pr-3 text-right font-medium">Amount</th>
                <th class="border-b border-(--color-section-border) py-2 pl-3 text-right font-medium">Actions</th>
              </tr>
            </thead>
            <tbody>
              <For each={props.entries}>
                {(entry) => (
                  <TransactionRow
                    entry={entry}
                    onDelete={props.onDelete}
                    onEdit={props.onEdit}
                    onRefund={props.onRefund}
                  />
                )}
              </For>
            </tbody>
          </table>
        </div>
        <div class="w-full flex flex-col divide-y divide-(--color-section-border) sm:hidden">
          <For each={props.entries}>
            {(entry) => (
              <TransactionCard
                entry={entry}
                onDelete={props.onDelete}
                onEdit={props.onEdit}
                onRefund={props.onRefund}
              />
            )}
          </For>
        </div>
      </Section>
    </Show>
  );
}

/** Transfers have no sign, because they do not change what the user owns. */
const AMOUNT_SIGNS: Readonly<Record<LedgerEntryKind, string>> = {
  income: '+',
  expense: '-',
  expense_reversal: '+',
  transfer: '',
};

function formatSignedAmount(entry: LedgerEntry, locale: string): string {
  return `${AMOUNT_SIGNS[entry.entryKind]}${formatMoney(entry, locale)}`;
}

function getAmountClass(entry: LedgerEntry) {
  const sign = AMOUNT_SIGNS[entry.entryKind];
  return {
    'text-emerald-600 dark:text-emerald-300': sign === '+',
    'text-rose-600 dark:text-rose-300': sign === '-',
  };
}

function RefundedExpense(props: { entry: LedgerEntry; class: string }) {
  const locale = useLocale();

  return (
    <Show when={props.entry.relatedLedgerEntry}>
      {(expense) => <div class={props.class}>{formatRefundedExpense(expense(), locale())}</div>}
    </Show>
  );
}

function EntryActions(props: EntryProps) {
  const isDisabled = () => isBeingCreated(props.entry);

  return (
    <div class="flex justify-end gap-1">
      <Show when={props.entry.entryKind === 'expense'}>
        <IconButton label="Refund transaction" disabled={isDisabled()} onClick={() => props.onRefund(props.entry)}>
          <Icon icon={RefundIcon} class="h-5 w-5" />
        </IconButton>
      </Show>
      <IconButton label="Edit transaction" disabled={isDisabled()} onClick={() => props.onEdit(props.entry)}>
        <Icon icon={EditIcon} class="h-5 w-5" />
      </IconButton>
      <IconButton label="Delete transaction" disabled={isDisabled()} onClick={() => props.onDelete(props.entry)}>
        <Icon icon={DeleteIcon} class="h-5 w-5" />
      </IconButton>
    </div>
  );
}

function TransactionRow(props: EntryProps) {
  const locale = useLocale();

  return (
    <tr>
      <td class="border-b border-(--color-section-border) py-2 pr-3 whitespace-nowrap">
        {formatDate(props.entry.transactionDate, locale())}
      </td>
      <td class="border-b border-(--color-section-border) py-2 pr-3">
        <div class="font-medium">{props.entry.description ?? '-'}</div>
        <RefundedExpense entry={props.entry} class="text-xs text-(--color-txt-sec)" />
        {props.entry.note && <div class="text-xs text-(--color-txt-sec)">{props.entry.note}</div>}
      </td>
      <td class="border-b border-(--color-section-border) py-2 pr-3 text-(--color-txt-sec)">
        {formatAccounts(props.entry)}
      </td>
      <td class="border-b border-(--color-section-border) py-2 pr-3 text-(--color-txt-sec)">
        {props.entry.category ?? '-'}
      </td>
      <td
        class={[
          'border-b border-(--color-section-border) py-2 pr-3 text-right whitespace-nowrap font-semibold',
          getAmountClass(props.entry),
        ]}
      >
        {formatSignedAmount(props.entry, locale())}
      </td>
      <td class="border-b border-(--color-section-border) py-2 pl-3">
        <EntryActions entry={props.entry} onDelete={props.onDelete} onEdit={props.onEdit} onRefund={props.onRefund} />
      </td>
    </tr>
  );
}

function TransactionCard(props: EntryProps) {
  const locale = useLocale();

  return (
    <div class="w-full flex flex-col py-3 first:pt-0 last:pb-0">
      <div class="w-full flex items-start justify-between gap-3">
        <div>
          <div class="font-medium">{getEntryTitle(props.entry)}</div>
          <div class="text-sm text-(--color-txt-sec)">
            {formatDate(props.entry.transactionDate, locale())}
            {/* A transfer without a description already shows its accounts as the title. */}
            {props.entry.description === null ? '' : ` - ${formatAccounts(props.entry)}`}
            {props.entry.category ? ` - ${props.entry.category}` : ''}
          </div>
          <RefundedExpense entry={props.entry} class="text-sm text-(--color-txt-sec)" />
          {props.entry.note && <div class="mt-1 text-sm text-(--color-txt-sec)">{props.entry.note}</div>}
        </div>
        <div class={['shrink-0 text-right font-semibold', getAmountClass(props.entry)]}>
          {formatSignedAmount(props.entry, locale())}
        </div>
      </div>
      <EntryActions entry={props.entry} onDelete={props.onDelete} onEdit={props.onEdit} onRefund={props.onRefund} />
    </div>
  );
}

function IconButton(props: { children: JSX.Element; disabled: boolean; label: string; onClick: () => void }) {
  return (
    <button
      type="button"
      aria-label={props.label}
      title={props.label}
      disabled={props.disabled}
      class="rounded-md p-2 text-(--color-txt-sec) disabled:opacity-50 enabled:hover:bg-(--color-pri)/10 enabled:hover:text-(--color-pri)"
      onClick={props.onClick}
    >
      {props.children}
    </button>
  );
}
