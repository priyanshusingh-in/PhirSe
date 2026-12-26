import type { Context } from 'hono';
import { sha256Hex } from './crypto';
import { AppError } from './errors';
import type { AppDeps, Env } from './env';
import type { Rule } from './rate-limit/hit-log';

interface Schema<T> {
  safeParse(input: unknown): { success: true; data: T } | { success: false };
}

const JSON_TYPE = /^application\/json(;|$)/i;

/** The JSON body, or undefined when the request is not `application/json` or does not parse. */
export async function readJson(c: Context): Promise<unknown> {
  if (!JSON_TYPE.test(c.req.header('content-type') ?? '')) return undefined;
  try {
    return await c.req.json<unknown>();
  } catch {
    return undefined;
  }
}

/** The request body, checked against a shared schema. */
export async function body<T>(c: Context, schema: Schema<T>): Promise<T> {
  const parsed = schema.safeParse(await readJson(c));
  if (!parsed.success) throw new AppError('VALIDATION_ERROR', 'Request body is invalid');
  return parsed.data;
}

export const clientIp = (c: Context): string => networkOf(c.req.header('CF-Connecting-IP') ?? 'unknown');

/** One IPv6 customer holds a whole /64 and can change address at will, so limits count the /64. IPv4 is kept whole. */
export function networkOf(address: string): string {
  if (!address.includes(':') || address.includes('.')) return address;
  const [head = '', tail] = address.toLowerCase().split('::');
  const first = head === '' ? [] : head.split(':');
  const last = tail === undefined || tail === '' ? [] : tail.split(':');
  const zeros = tail === undefined ? [] : Array<string>(Math.max(0, 8 - first.length - last.length)).fill('0');
  const groups = [...first, ...zeros, ...last].slice(0, 4).map((group) => group.replace(/^0+(?=.)/, ''));
  return `${groups.join(':')}::/64`;
}

/** Count one hit, or refuse with the time to wait. */
export async function limit(deps: AppDeps, env: Env, key: string, rules: Rule[]): Promise<void> {
  const verdict = await deps.hit(env, key, rules);
  if (!verdict.allowed) {
    throw new AppError('RATE_LIMITED', 'Too many attempts. Try again later.', verdict.retryAfterSeconds);
  }
}

/** What the consent log keeps about a request. The address is stored only as a salted hash. */
export async function requestTrace(c: Context, pepper: string): Promise<{ ipHash: string; userAgent: string }> {
  return {
    ipHash: await sha256Hex(`${pepper}:${clientIp(c)}`),
    userAgent: (c.req.header('User-Agent') ?? '').slice(0, 300),
  };
}

export function randomToken(): string {
  let binary = '';
  for (const b of crypto.getRandomValues(new Uint8Array(32))) binary += String.fromCharCode(b);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
