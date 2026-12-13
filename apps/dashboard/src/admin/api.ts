import { errorBodySchema } from '@phirse/shared';

export const ADMIN_API_TIMEOUT_MS = 8000;

/** Structural type of the shared Zod schemas, so this file needs no zod import. */
export interface ResponseSchema<T> {
  safeParse(input: unknown): { success: true; data: T } | { success: false };
}

export interface AdminRequestOptions {
  method?: string;
  body?: unknown;
}

/** An API failure the screens can map to a message. `NETWORK` covers fetch failures, timeouts and contract mismatches. */
export class AdminApiError extends Error {
  readonly code: string;
  readonly status: number;
  readonly retryAfterSeconds: number | undefined;

  constructor(code: string, status: number, message: string, retryAfterSeconds: number | undefined) {
    super(message);
    this.name = 'AdminApiError';
    this.code = code;
    this.status = status;
    this.retryAfterSeconds = retryAfterSeconds;
  }
}

/**
 * Call one `/v1/admin/*` route. The session cookie is sent with `credentials: 'include'`
 * and can never be read from JavaScript. Never throws anything but `AdminApiError`
 * and never logs request bodies.
 */
export async function adminRequest<T>(
  path: string,
  options: AdminRequestOptions,
  schema: ResponseSchema<T>,
): Promise<T> {
  const base = import.meta.env.VITE_API_URL ?? '';
  let response: Response;
  try {
    response = await fetch(`${base}/v1/admin${path}`, {
      method: options.method ?? 'GET',
      credentials: 'include',
      headers: {
        accept: 'application/json',
        ...(options.body === undefined ? {} : { 'content-type': 'application/json' }),
      },
      body: options.body === undefined ? null : JSON.stringify(options.body),
      signal: AbortSignal.timeout(ADMIN_API_TIMEOUT_MS),
    });
  } catch {
    throw new AdminApiError('NETWORK', 0, 'The request could not be sent', undefined);
  }

  if (!response.ok) {
    let code = 'UNKNOWN';
    let message = 'Unexpected response';
    try {
      const parsed = errorBodySchema.safeParse(await response.json());
      if (parsed.success) {
        code = parsed.data.code;
        message = parsed.data.message;
      }
    } catch {
      // keep the generic code and message
    }
    const retryHeader = response.headers.get('Retry-After');
    const retryAfter = retryHeader === null ? Number.NaN : Number(retryHeader);
    throw new AdminApiError(
      code,
      response.status,
      message,
      Number.isFinite(retryAfter) ? retryAfter : undefined,
    );
  }

  let body: unknown;
  try {
    body = await response.json();
  } catch {
    throw new AdminApiError('NETWORK', response.status, 'The response body was not JSON', undefined);
  }
  const parsed = schema.safeParse(body);
  if (!parsed.success) {
    throw new AdminApiError('NETWORK', response.status, 'The response body did not match the contract', undefined);
  }
  return parsed.data;
}
