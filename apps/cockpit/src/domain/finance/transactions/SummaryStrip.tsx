import { formatMoney } from '@/domain/finance/amount.ts';
import type { Summary } from '@/domain/finance/transactions/model.ts';
import { KPISection } from '@/components/KPI/KPISection.tsx';
import { useLocale } from '@/utils/useLocale.ts';

export function SummaryStrip(props: { summary: Summary }) {
  const locale = useLocale();

  return (
    <div class="grid grid-cols-3 gap-2 sm:gap-4">
      <KPISection label="Income" value={formatMoney(props.summary.incomeTotal, locale())} tone="positive" />
      <KPISection label="Expenses" value={formatMoney(props.summary.expenseTotal, locale())} tone="negative" />
      <KPISection
        label="Net"
        value={formatMoney(props.summary.netTotal, locale())}
        tone={Number.parseFloat(props.summary.netTotal.amount) < 0 ? 'negative' : 'positive'}
      />
    </div>
  );
}
