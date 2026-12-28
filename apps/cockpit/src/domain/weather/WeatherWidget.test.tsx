/* @vitest-environment jsdom */

import { cleanup, render, screen } from '@solidjs/testing-library';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { WeatherData, WeatherLocation } from '@/domain/weather/model/model.ts';
import { fetchWeatherData } from '@/domain/weather/model/fetchWeatherData.ts';
import { WeatherWidget } from '@/domain/weather/WeatherWidget.tsx';

vi.mock('@/domain/weather/model/fetchWeatherData.ts', () => ({
  fetchWeatherData: vi.fn(),
}));

const LOCATION: WeatherLocation = { id: 'test', label: 'Test', latitude: 1, longitude: 2 };
const WEATHER: WeatherData = {
  location: LOCATION,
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
};

describe('WeatherWidget', () => {
  afterEach(() => {
    cleanup();
    vi.clearAllMocks();
  });

  it('requests the weather again on retry', async () => {
    vi.mocked(fetchWeatherData).mockRejectedValueOnce(new Error('fetch failed')).mockResolvedValue(WEATHER);
    render(() => <WeatherWidget location={LOCATION} />);
    expect(await screen.findByText('fetch failed')).toBeDefined();

    await userEvent.click(screen.getByRole('button', { name: 'Retry' }));

    expect(await screen.findByText('20.0 °C')).toBeDefined();
    expect(screen.queryByText('fetch failed')).toBeNull();
    expect(fetchWeatherData).toHaveBeenCalledTimes(2);
  });

  it('shows the latest error if the retry fails differently', async () => {
    vi.mocked(fetchWeatherData)
      .mockRejectedValueOnce(new Error('first failure'))
      .mockRejectedValueOnce(new Error('second failure'));
    render(() => <WeatherWidget location={LOCATION} />);
    expect(await screen.findByText('first failure')).toBeDefined();

    await userEvent.click(screen.getByRole('button', { name: 'Retry' }));

    expect(await screen.findByText('second failure')).toBeDefined();
    expect(screen.queryByText('first failure')).toBeNull();
  });

  it('shows the error of a failed refresh and recovers on retry', async () => {
    vi.mocked(fetchWeatherData)
      .mockResolvedValueOnce(WEATHER)
      .mockRejectedValueOnce(new Error('refresh failed'))
      .mockResolvedValue(WEATHER);
    render(() => <WeatherWidget location={LOCATION} />);
    expect(await screen.findByText('20.0 °C')).toBeDefined();

    await userEvent.click(screen.getByRole('button', { name: 'Refresh weather' }));
    expect(await screen.findByText('refresh failed')).toBeDefined();

    await userEvent.click(screen.getByRole('button', { name: 'Retry' }));
    expect(await screen.findByText('20.0 °C')).toBeDefined();
  });
});
