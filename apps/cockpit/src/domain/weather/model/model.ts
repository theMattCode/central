export interface WeatherLocation {
  id: string;
  label: string;
  latitude: number;
  longitude: number;
  timezone?: string;
}

export const LOCATION_MOESSINGEN: WeatherLocation = {
  id: 'moessingen',
  label: 'Mössingen',
  latitude: 48.4057,
  longitude: 9.0542,
  timezone: 'Europe/Berlin',
};

export const LOCATION_OBERNHEIM: WeatherLocation = {
  id: 'obernheim',
  label: 'Obernheim',
  latitude: 48.163,
  longitude: 8.8611,
  timezone: 'Europe/Berlin',
};

export const LOCATION_TUEBINGEN: WeatherLocation = {
  id: 'tuebingen',
  label: 'Tübingen',
  latitude: 48.52,
  longitude: 9.06,
  timezone: 'Europe/Berlin',
};

export interface HourlyTemperaturePoint {
  timeIso: string;
  temperatureC: number;
}

export interface HourlyPrecipitationPoint {
  timeIso: string;
  rainMm: number;
  snowfallCm: number;
}

export interface CurrentWeather {
  weatherCode: number;
  temperatureC: number;
  temperatureApparentC: number;
  isDay: boolean;
  precipitation: number;
  windSpeed: number;
  windDirection: number;
  relativeHumidity: number;
  pressure: number;
  cloudCover: number;
}

export type WeatherData = Readonly<{
  location: WeatherLocation;
  current: Readonly<CurrentWeather>;
  /** When the backend got the data from the weather provider, as an ISO timestamp in UTC. */
  fetchedAt: string;
  /*
  hourlyTemperature: HourlyTemperaturePoint[];
  nextFourHoursPrecipitation: HourlyPrecipitationPoint[];
   */
}>;
