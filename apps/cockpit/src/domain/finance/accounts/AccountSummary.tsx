import { Show, type ParentProps } from 'solid-js';
import { formatMoney } from '@/domain/finance/amount.ts';
import {
  FINANCIAL_ACCOUNT_TYPE_LABELS,
  type AccountBalance,
  type FinancialAccountWithBalance,
} from '@/domain/finance/accounts/model.ts';
import { formatDate } from '@/utils/datetime/datetime.ts';
import { useLocale } from '@/utils/useLocale.ts';

/** One account with its balance on the right. The children are its buttons, shown at the bottom right. */
export function AccountSummary(props: ParentProps<{ account: FinancialAccountWithBalance }>) {
  return (
    <div class="flex min-w-0 flex-1 gap-3">
      <div class="flex min-w-28 flex-1 flex-col">
        <span class="truncate text-(--color-txt)">{props.account.name}</span>
        <span class="text-sm text-(--color-txt-sec)">
          {FINANCIAL_ACCOUNT_TYPE_LABELS[props.account.accountType]} · {props.account.primaryCurrencyCode}
        </span>
      </div>
      <div class="flex min-w-0 flex-col items-end gap-2">
        <Balance balance={props.account.balance} />
        <div class="flex gap-3">{props.children}</div>
      </div>
    </div>
  );
}

function Balance(props: { balance: AccountBalance | null }) {
  const locale = useLocale();
  return (
    <div class="flex flex-col text-right text-(--color-txt) tabular-nums">
      <Show when={props.balance} fallback={<span title="No opening balance in effect yet">–</span>}>
        {(balance) => (
          <>
            <span>{formatMoney(balance().current, locale())}</span>
            <Show when={balance().monthEndForecast}>
              {(forecast) => (
                <span class="text-xs text-(--color-txt-sec)" title="Forecast for the end of the month">
                  {formatDate(forecast().date, locale())}: {formatMoney(forecast(), locale())}
                </span>
              )}
            </Show>
          </>
        )}
      </Show>
    </div>
  );
}
