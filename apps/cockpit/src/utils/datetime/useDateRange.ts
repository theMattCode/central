import { createStore, type Accessor } from 'solid-js';
import { getCurrentMonthRange, type IsoDate, type IsoDateRange } from '@/utils/datetime/datetime.ts';

/** Changeable date range that starts with the current month up to today in the given time zone. */
export function useDateRange(timeZone: Accessor<string>) {
  const [dateRange, setDateRange] = createStore<IsoDateRange>(() => getCurrentMonthRange(timeZone()), {
    from: '',
    to: '',
  });

  const onFromChanged = (from: IsoDate) => setDateRange((range) => void (range.from = from));
  const onToChanged = (to: IsoDate) => setDateRange((range) => void (range.to = to));

  return { dateRange, onFromChanged, onToChanged };
}
