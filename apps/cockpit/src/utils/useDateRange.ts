import { createStore } from 'solid-js';
import { getCurrentLocalDate, getCurrentLocalMonth, type IsoDate, type IsoDateRange } from '@/utils/datetime.ts';

/** Starts with the current month up to today, both in local time. */
export function useDateRange() {
  const [dateRange, setDateRange] = createStore<IsoDateRange>({
    from: `${getCurrentLocalMonth()}-01`,
    to: getCurrentLocalDate(),
  });

  const onFromChanged = (from: IsoDate) => setDateRange((range) => void (range.from = from));
  const onToChanged = (to: IsoDate) => setDateRange((range) => void (range.to = to));

  return { dateRange, onFromChanged, onToChanged };
}
