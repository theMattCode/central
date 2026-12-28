import { Show } from 'solid-js';
import { formatMoney } from '@/domain/finance/amount.ts';
import {
  FINANCIAL_ACCOUNT_TYPE_LABELS,
  type AccountBalance,
  type FinancialAccountWithBalance,
} from '@/domain/finance/accounts/model.ts';

export function AccountSummary(props: { account: FinancialAccountWithBalance }) {
  return (
    <>
      <span class="min-w-32 flex-1 truncate text-(--color-txt)">{props.account.name}</span>
      <span class="text-sm text-(--color-txt-sec)">{FINANCIAL_ACCOUNT_TYPE_LABELS[props.account.accountType]}</span>
      <Balance balance={props.account.balance} />
      <span class="w-10 text-right text-sm text-(--color-txt-sec)">{props.account.primaryCurrencyCode}</span>
    </>
  );
}

function Balance(props: { balance: AccountBalance | null }) {
  return (
    <span class="flex min-w-36 flex-1 flex-col text-right text-(--color-txt) tabular-nums sm:min-w-0 sm:flex-none">
      <Show when={props.balance} fallback={<span title="No opening balance yet">–</span>}>
        {(balance) => (
          <>
            <span>{formatMoney(balance().current)}</span>
            <Show when={balance().monthEndForecast}>
              {(forecast) => (
                <span class="text-xs text-(--color-txt-sec)">
                  Forecast {forecast().date}: {formatMoney(forecast())}
                </span>
              )}
            </Show>
          </>
        )}
      </Show>
    </span>
  );
}
