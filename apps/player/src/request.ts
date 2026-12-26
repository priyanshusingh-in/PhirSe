import { errorBodySchema } from '@phirse/shared';

export const API_BASE = import.meta.env.VITE_API_URL ?? '';

/** Structural type of the shared Zod schemas. */
export interface Schema<T> {
  safeParse(input: unknown): { success: true; data: T } | { success: false };
}

/** `NETWORK` covers fetch failures, timeouts and answers that break the contract. */
export class ApiError extends Error {
  constructor(
    readonly code: string,
    message: string,
  ) {
    super(message);
  }
}

const OFFLINE = 'Check your connection and try again.';

/** A GET, or a POST when there is a body. Only throws `ApiError`. */
export async function call<T>(path: string, schema: Schema<T>, body?: unknown): Promise<T> {
  let response: Response;
  let payload: unknown;
  try {
    response = await fetch(`${API_BASE}${path}`, {
      credentials: 'include',
      signal: AbortSignal.timeout(8000),
      ...(body === undefined
        ? {}
        : { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }),
    });
    payload = await response.json();
  } catch {
    throw new ApiError('NETWORK', OFFLINE);
  }
  if (!response.ok) {
    const error = errorBodySchema.safeParse(payload);
    if (error.success) throw new ApiError(error.data.code, error.data.message);
    throw new ApiError('NETWORK', OFFLINE);
  }
  const parsed = schema.safeParse(payload);
  if (!parsed.success) throw new ApiError('NETWORK', OFFLINE);
  return parsed.data;
}
