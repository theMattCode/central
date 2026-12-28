import type { WeatherLocation } from '@/domain/weather/model/model.ts';
import { MdOutlineLocation_on as LocationIcon, MdFillUpdate as UpdateIcon } from 'solid-icons/md';
import { formatDateTime } from '@/utils/datetime/datetime.ts';
import { useTimeZone } from '@/utils/datetime/useTimeZone.ts';

type Props = {
  location: WeatherLocation;
  /** ISO timestamp of the shown weather data. */
  fetchedAt: string;
  isRefreshing: boolean;
  onRefresh: () => void;
};

export function Header(props: Props) {
  const timeZone = useTimeZone();
  const locationUrl = () =>
    `https://www.google.com/maps?q=${props.location.latitude.toFixed(4)},${props.location.longitude.toFixed(4)}`;
  return (
    <header class="w-full flex flex-col">
      <div class="flex flex-row items-center justify-between">
        <span class="text-lg">{props.location.label}</span>
        <button
          aria-label="Refresh weather"
          class="-mr-2 rounded-md p-2 text-xl text-(--color-txt-sec) hover:text-(--color-pri) disabled:opacity-50"
          disabled={props.isRefreshing}
          onClick={props.onRefresh}
          type="button"
        >
          <UpdateIcon />
        </button>
      </div>
      <div class="flex flex-row flex-wrap items-center justify-between gap-x-4 gap-y-1 text-(--color-txt-sec) text-xs">
        <div class="flex flex-row items-center gap-1">
          <LocationIcon />
          <a href={locationUrl()} target="_blank">
            {props.location.latitude.toFixed(4)}, {props.location.longitude.toFixed(4)}
          </a>
        </div>
        <span class="text-(--color-txt-sec)">{formatDateTime(props.fetchedAt, timeZone())}</span>
      </div>
    </header>
  );
}
