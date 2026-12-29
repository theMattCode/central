import { createStore, type Accessor } from 'solid-js';
import { addMonths, getCurrentDate, getMonthRange, type IsoDateRange } from '@/utils/datetime/datetime.ts';

/** A whole month that can be moved. It starts with the current month in the given time zone. */
export function useMonthRange(timeZone: Accessor<string>) {
  const [dateRange, setDateRange] = createStore<IsoDateRange>(() => getMonthRange(getCurrentDate(timeZone())), {
    from: '',
    to: '',
  });

  const moveByMonths = (months: number) =>
    setDateRange((range) => {
      const { from, to } = getMonthRange(addMonths(range.from, months));
      range.from = from;
      range.to = to;
    });

  return { dateRange, moveByMonths };
}
