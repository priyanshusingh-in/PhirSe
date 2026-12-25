import type { Context } from 'hono';
import { AppError } from './errors';
import type { AppDeps, Env } from './env';
import type { Rule } from './rate-limit/hit-log';

interface Schema<T> {
  safeParse(input: unknown): { success: true; data: T } | { success: false };
}

/** The request body, checked against a shared schema. */
export async function body<T>(c: Context, schema: Schema<T>): Promise<T> {
  let raw: unknown;
  try {
    raw = await c.req.json<unknown>();
  } catch {
    raw = undefined;
  }
  const parsed = schema.safeParse(raw);
  if (!parsed.success) throw new AppError('VALIDATION_ERROR', 'Request body is invalid');
  return parsed.data;
}

export const clientIp = (c: Context): string => c.req.header('CF-Connecting-IP') ?? 'unknown';

/** Count one hit, or refuse with the time to wait. */
export async function limit(deps: AppDeps, env: Env, key: string, rules: Rule[]): Promise<void> {
  const verdict = await deps.hit(env, key, rules);
  if (!verdict.allowed) {
    throw new AppError('RATE_LIMITED', 'Too many attempts. Try again later.', verdict.retryAfterSeconds);
  }
}

export function randomToken(): string {
  let binary = '';
  for (const b of crypto.getRandomValues(new Uint8Array(32))) binary += String.fromCharCode(b);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
