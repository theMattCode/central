export type MoneyAmount = Readonly<{
  amount: string;
  currencyCode: string;
}>;

/**
 * Accepts a decimal comma or point, but no thousands separators. The backend rejects those,
 * because a second separator or more than two decimal places remain.
 */
export function toDecimalString(amount: string): string {
  return amount.trim().replace(',', '.');
}

/** Formats an amount in German, e.g. `-1.234,50 €`. All currencies have two decimal places, like in the backend. */
export function formatMoney(money: MoneyAmount): string {
  return Number.parseFloat(money.amount).toLocaleString('de-DE', {
    style: 'currency',
    currency: money.currencyCode,
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
}
