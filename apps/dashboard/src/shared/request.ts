import { errorBodySchema } from '@phirse/shared';

export const API_TIMEOUT_MS = 8000;

/** Structural type of the shared Zod schemas, so callers need no zod import. */
export interface ResponseSchema<T> {
  safeParse(input: unknown): { success: true; data: T } | { success: false };
}

export interface RequestOptions {
  method?: string;
  body?: unknown;
  headers?: Record<string, string>;
}

/** An API failure the screens can map to a message. `NETWORK` covers fetch failures, timeouts and contract mismatches. */
export class ApiError extends Error {
  readonly code: string;
  readonly status: number;
  readonly retryAfterSeconds: number | undefined;

  constructor(code: string, status: number, message: string, retryAfterSeconds: number | undefined) {
    super(message);
    this.name = 'ApiError';
    this.code = code;
    this.status = status;
    this.retryAfterSeconds = retryAfterSeconds;
  }
}

/**
 * Call one API route. The session cookie is sent with `credentials: 'include'` and can never be read
 * from JavaScript. Never throws anything but `ApiError` and never logs request bodies.
 */
export async function apiRequest<T>(path: string, options: RequestOptions, schema: ResponseSchema<T>): Promise<T> {
  const { body: payload } = options;
  let response: Response;
  try {
    response = await fetch(`${import.meta.env.VITE_API_URL ?? ''}${path}`, {
      method: options.method ?? 'GET',
      credentials: 'include',
      headers: {
        accept: 'application/json',
        ...options.headers,
        // A file is sent as it is, with its own type.
        ...(payload === undefined ? {} : { 'content-type': payload instanceof Blob ? payload.type : 'application/json' }),
      },
      body: payload === undefined ? null : payload instanceof Blob ? payload : JSON.stringify(payload),
      signal: AbortSignal.timeout(API_TIMEOUT_MS),
    });
  } catch {
    throw new ApiError('NETWORK', 0, 'The request could not be sent', undefined);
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
    throw new ApiError(code, response.status, message, Number.isFinite(retryAfter) ? retryAfter : undefined);
  }

  let body: unknown;
  try {
    body = await response.json();
  } catch {
    throw new ApiError('NETWORK', response.status, 'The response body was not JSON', undefined);
  }
  const parsed = schema.safeParse(body);
  if (!parsed.success) {
    throw new ApiError('NETWORK', response.status, 'The response body did not match the contract', undefined);
  }
  return parsed.data;
}
