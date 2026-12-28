import { action, affects, createMemo, isPending, onSettled, refresh, type Accessor } from 'solid-js';
import type { WeatherData, WeatherLocation } from '@/domain/weather/model/model.ts';
import { fetchWeatherData } from '@/domain/weather/model/fetchWeatherData.ts';
import { getLogger } from '@/domain/weather/log.ts';
import { toAsyncResult, unwrapResult } from '@/utils/asyncResult.ts';

//const WEATHER_REFRESH_INTERVAL_MS = 3 * 1000;
const WEATHER_REFRESH_INTERVAL_MS = 15 * 60 * 1000;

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

  const refreshWeather = action(function* () {
    affects(result);
    yield refresh(result);
  });

  onSettled(() => {
    const intervalId = setInterval(() => {
      void refresh(result);
    }, WEATHER_REFRESH_INTERVAL_MS);

    return () => clearInterval(intervalId);
  });

  return {
    data,
    error: () => result().error,
    isRefreshing: () => isPending(() => data()),
    refresh: async () => void (await refreshWeather()),
  };
}
