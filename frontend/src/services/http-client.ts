export class ApiRequestError extends Error {
  constructor(
    message: string,
    public readonly status: number,
    public readonly requestId?: string,
  ) {
    super(message);
  }
}

let responseClock: { epoch: number; monotonic: number } | null = null;

// HTTP Date is second-resolution. This is an approximate display clock only;
// business requests must always be validated by the backend.
export function getApiNow(): number {
  return responseClock
    ? responseClock.epoch + performance.now() - responseClock.monotonic
    : Date.now();
}

export function getConfiguredApiBaseUrl(): string {
  return (import.meta.env.VITE_API_BASE_URL ?? '').replace(/\/$/, '');
}

export function isCrossHostnameApi(apiBaseUrl = getConfiguredApiBaseUrl()): boolean {
  if (!apiBaseUrl || typeof window === 'undefined') return false;
  try {
    const resolved = new URL(apiBaseUrl, window.location.origin);
    return resolved.hostname !== window.location.hostname;
  } catch {
    return false;
  }
}

export async function requestJson<T>(endpoint: string, options: RequestInit = {}): Promise<T> {
  const apiOrigin = getConfiguredApiBaseUrl();
  const response = await fetch(`${apiOrigin}/api${endpoint}`, {
    ...options,
    credentials: 'include',
    headers: {
      Accept: 'application/json',
      ...(options.body ? { 'Content-Type': 'application/json' } : {}),
      ...options.headers,
    },
    signal: options.signal ?? AbortSignal.timeout(10000),
  });
  const responseDate = response.headers?.get('date');
  const responseEpoch = responseDate ? Date.parse(responseDate) : NaN;
  if (Number.isFinite(responseEpoch)) {
    responseClock = { epoch: responseEpoch, monotonic: performance.now() };
  }
  if (!response.ok) {
    const error = await response.json().catch(() => null) as
      { message?: string; requestId?: string } | null;
    throw new ApiRequestError(
      error?.message ?? `Yêu cầu thất bại (${response.status}).`,
      response.status,
      error?.requestId,
    );
  }
  return response.status === 204 ? undefined as T : response.json() as Promise<T>;
}

export function getJson<T>(endpoint: string): Promise<T> {
  return requestJson<T>(endpoint);
}
