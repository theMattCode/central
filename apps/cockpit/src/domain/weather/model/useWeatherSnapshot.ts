import { action, affects, createMemo, isPending, onSettled, refresh, type Accessor } from 'solid-js';
import type { WeatherData, WeatherLocation } from '@/domain/weather/model/model.ts';
import { fetchWeatherData } from '@/domain/weather/model/fetchWeatherData.ts';
import { getLogger } from '@/domain/weather/log.ts';
import { toAsyncResult, unwrapResult } from '@/utils/asyncResult.ts';

const REFRESH_INTERVAL_MS = 10 * 60 * 1000;
const REFRESH_CHECK_INTERVAL_MS = 60 * 1000;

export type WeatherSnapshot = {
  /** Throws the error of a failed request. */
  data: Accessor<WeatherData>;
  /** Error of the latest request. */
  error: Accessor<Error | undefined>;
  isRefreshing: Accessor<boolean>;
  /** Resolves even if the request fails; the failure is available as `error`. */
  refresh: () => Promise<void>;
};

export function useWeatherSnapshot(location: Accessor<WeatherLocation>): WeatherSnapshot {
  const result = createMemo(
    () => {
      const currentLocation = location();

      return toAsyncResult(
        () => fetchWeatherData({ data: currentLocation }),
        (error) => getLogger().error('weather-refresh-failed', { location: currentLocation }, error),
      );
    },
    { name: 'weatherSnapshot' },
  );
  const data = () => unwrapResult(result());

  let lastRefreshAt = Date.now();

  const refreshWeather = action(function* () {
    lastRefreshAt = Date.now();
    affects(result);
    yield refresh(result);
  });

  onSettled(() => {
    // Timers pause while the computer sleeps or the tab is frozen, so compare the clock instead of using one long timer.
    const refreshIfOutdated = () => {
      if (Date.now() - lastRefreshAt < REFRESH_INTERVAL_MS) return;
      lastRefreshAt = Date.now();
      void refresh(result);
    };
    const onVisibilityChange = () => {
      if (document.visibilityState === 'visible') refreshIfOutdated();
    };

    const intervalId = setInterval(refreshIfOutdated, REFRESH_CHECK_INTERVAL_MS);
    document.addEventListener('visibilitychange', onVisibilityChange);

    return () => {
      clearInterval(intervalId);
      document.removeEventListener('visibilitychange', onVisibilityChange);
    };
  });

  return {
    data,
    error: () => result().error,
    isRefreshing: () => isPending(() => data()),
    refresh: async () => void (await refreshWeather()),
  };
}
