export class ApiRequestError extends Error {
  constructor(
    message: string,
    public readonly status: number,
    public readonly requestId?: string,
  ) {
    super(message);
  }
}

export async function requestJson<T>(endpoint: string, options: RequestInit = {}): Promise<T> {
  const response = await fetch(`/api${endpoint}`, {
    ...options,
    credentials: 'same-origin',
    headers: {
      Accept: 'application/json',
      ...(options.body ? { 'Content-Type': 'application/json' } : {}),
      ...options.headers,
    },
    signal: options.signal ?? AbortSignal.timeout(10000),
  });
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
