import { afterEach, describe, expect, it, vi } from 'vitest';
import type { WeatherData, WeatherLocation } from '@/domain/weather/model/model.ts';
import { fetchWeatherData } from '@/domain/weather/model/fetchWeatherData.ts';
import { WeatherWidget } from '@/domain/weather/WeatherWidget.tsx';
import { renderWithBlockedShell } from '@/testing/renderOnServer.tsx';

vi.mock('@/domain/weather/model/fetchWeatherData.ts', () => ({
  fetchWeatherData: vi.fn(),
}));

const FAILING_LOCATION: WeatherLocation = { id: 'failing', label: 'Failing', latitude: 1, longitude: 2 };
const WORKING_LOCATION: WeatherLocation = { id: 'working', label: 'Working', latitude: 3, longitude: 4 };

const WORKING_WEATHER: WeatherData = {
  location: WORKING_LOCATION,
  current: {
    weatherCode: 0,
    temperatureC: 20,
    temperatureApparentC: 19,
    isDay: true,
    precipitation: 0,
    relativeHumidity: 50,
    windSpeed: 12,
    windDirection: 180,
    pressure: 1013,
    cloudCover: 25,
  },
  fetchedAt: '2026-12-28T12:05:26.468Z',
};

describe('WeatherWidget on the server', () => {
  afterEach(() => {
    vi.clearAllMocks();
    vi.restoreAllMocks();
  });

  it('renders the error state of a failed request next to a working widget', async () => {
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {});
    let resolveWeather: (weather: WeatherData) => void = () => {};
    vi.mocked(fetchWeatherData)
      .mockRejectedValueOnce(new Error('Open-Meteo is overloaded'))
      .mockReturnValueOnce(new Promise<WeatherData>((resolve) => (resolveWeather = resolve)));

    const { html, unhandledRejections } = await renderWithBlockedShell(
      () => (
        <>
          <WeatherWidget location={FAILING_LOCATION} />
          <WeatherWidget location={WORKING_LOCATION} />
        </>
      ),
      () => resolveWeather(WORKING_WEATHER),
    );

    expect(unhandledRejections).toEqual([]);
    expect(html).toContain('Open-Meteo is overloaded</span>');
    expect(html).toContain('Retry');
    expect(html).toContain('20.0 °C');
    expect(consoleError).toHaveBeenCalledExactlyOnceWith(
      expect.stringMatching(/weather-refresh-failed[^]*"id":"failing"[^]*Open-Meteo is overloaded/),
    );
  });
});
