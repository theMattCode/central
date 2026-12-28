import { toErrorMessage } from '@/utils/errors.ts';

const DEFAULT_BACKEND_BASE_URL = 'http://localhost:3010';

export function resolveBackendBaseUrl(): string {
  return process.env.BACKEND_BASE_URL || import.meta.env.VITE_BACKEND_API_BASE_URL || DEFAULT_BACKEND_BASE_URL;
}

type BackendError = {
  error?: {
    message?: string;
  };
};

async function resolveErrorMessage(response: Response): Promise<string> {
  try {
    const payload = (await response.json()) as BackendError;
    if (payload.error?.message) {
      return payload.error.message;
    }
  } catch (error) {
    return `request failed with status ${response.status}, error: ${toErrorMessage(error)}`;
  }

  return `request failed with status ${response.status}`;
}

/** The backend rejected what the user entered. The form shows the message; it is no defect to report. */
export class RejectedInputError extends Error {
  override name = 'RejectedInputError';
}

const REJECTED_INPUT_STATUS = [400, 409];

/** Throws the error message of the backend if the request failed. */
export async function assertSuccess(response: Response): Promise<void> {
  if (response.ok) return;

  const message = await resolveErrorMessage(response);
  throw REJECTED_INPUT_STATUS.includes(response.status) ? new RejectedInputError(message) : new Error(message);
}

export async function fetchJson<T>(url: URL, init?: RequestInit): Promise<T> {
  const response = await fetch(url, {
    ...init,
    headers: {
      Accept: 'application/json',
      'Content-Type': 'application/json',
      ...init?.headers,
    },
  });

  await assertSuccess(response);

  return (await response.json()) as T;
}
