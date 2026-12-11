export class ApiError extends Error {
  readonly status: number;
  readonly code: string;
  readonly retryAfter: number;

  constructor(status: number, code: string, message: string, retryAfter: number) {
    super(message);
    this.status = status;
    this.code = code;
    this.retryAfter = retryAfter;
  }
}

export async function request<T>(path: string, init: RequestInit = {}, token?: string): Promise<T> {
  const headers = new Headers(init.headers);
  if (init.method === 'POST') headers.set('X-Snyper-Request', '1');
  if (init.body != null) headers.set('Content-Type', 'application/json');
  if (token) headers.set('Authorization', `Bearer ${token}`);
  let response: Response;
  try {
    response = await fetch('/api/v1' + path, { ...init, credentials: 'same-origin', headers });
  } catch {
    throw new Error('Could not reach Snyper. Try again.');
  }
  if (response.status === 204) return undefined as T;
  const data = await response.json().catch(() => null);
  if (!response.ok || data == null) {
    const retry = Number(response.headers.get('Retry-After')) || 0;
    const message = data?.error?.message ?? 'The service is unavailable. Try again.';
    throw new ApiError(response.status, data?.error?.code ?? '', retry ? `${message} Retry in ${retry} seconds.` : message, retry);
  }
  return data as T;
}

export function post<T = void>(path: string, data?: object) {
  return request<T>(path, { method: 'POST', body: data === undefined ? undefined : JSON.stringify(data) });
}
