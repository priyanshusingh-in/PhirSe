import { errorBodySchema } from '@phirse/shared';
import { describe, expect, it, vi } from 'vitest';
import { createApp } from './app';

/** An app whose database is never reachable, to prove a route does not use it. */
const appWithoutDb = () =>
  createApp({
    openDb: () => () => {
      throw new Error('database used');
    },
    hit: () => Promise.resolve({ allowed: true }),
  });
import { AppError } from './errors';

describe('api base', () => {
  it('answers /health with 503 when the database cannot be reached', async () => {
    const res = await appWithoutDb().request('/health');
    expect(res.status).toBe(503);
    expect(await res.json()).toEqual({ ok: false });
  });

  it('returns a structured 404', async () => {
    const res = await appWithoutDb().request('/nope');
    expect(res.status).toBe(404);
    expect(errorBodySchema.parse(await res.json()).code).toBe('NOT_FOUND');
  });

  it('sends an AppError with its own code and status', async () => {
    const app = appWithoutDb();
    app.get('/gated', () => {
      throw new AppError('PLATFORM_NOT_LIVE', 'Launching soon');
    });
    const res = await app.request('/gated');
    expect(res.status).toBe(503);
    expect(await res.json()).toEqual({ code: 'PLATFORM_NOT_LIVE', message: 'Launching soon' });
  });

  it('adds Retry-After only when AppError carries a retry delay', async () => {
    const app = appWithoutDb();
    app.get('/limited', () => {
      throw new AppError('RATE_LIMITED', 'Too many attempts', 23);
    });
    app.get('/ordinary-error', () => {
      throw new AppError('UNAUTHENTICATED', 'Sign in');
    });

    const limited = await app.request('/limited');
    expect(limited.status).toBe(429);
    expect(limited.headers.get('retry-after')).toBe('23');
    const ordinary = await app.request('/ordinary-error');
    expect(ordinary.status).toBe(401);
    expect(ordinary.headers.has('retry-after')).toBe(false);
  });

  it('hides the cause of an unexpected error', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const app = appWithoutDb();
    app.get('/boom', () => {
      throw new Error('password=hunter2');
    });
    const res = await app.request('/boom');
    const text = await res.text();
    expect(res.status).toBe(500);
    expect(text).not.toContain('hunter2');
    expect(errorBodySchema.parse(JSON.parse(text)).code).toBe('INTERNAL_ERROR');
  });
});
