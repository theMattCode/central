import { createStore } from 'solid-js';
import { getCurrentLocalMonthRange, type IsoDate, type IsoDateRange } from '@/utils/datetime/datetime.ts';

/** Changeable date range that starts with the current month up to today. */
export function useDateRange() {
  const [dateRange, setDateRange] = createStore<IsoDateRange>(getCurrentLocalMonthRange());

  const onFromChanged = (from: IsoDate) => setDateRange((range) => void (range.from = from));
  const onToChanged = (to: IsoDate) => setDateRange((range) => void (range.to = to));

  return { dateRange, onFromChanged, onToChanged };
}
