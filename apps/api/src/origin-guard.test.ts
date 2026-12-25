import { errorBodySchema } from '@phirse/shared';
import { describe, expect, it } from 'vitest';
import { createApp } from './app';
import type { Env } from './env';

const DASHBOARD = 'https://dashboard.test';
const PLAYER = 'https://player.test';
const env = { DASHBOARD_ORIGIN: DASHBOARD, PLAYER_ORIGIN: PLAYER } as unknown as Env;

/** An app whose database is never reachable: a request that gets past the guard reaches it and fails with a 500. */
const app = () =>
  createApp({
    openDb: () => () => {
      throw new Error('database used');
    },
    hit: () => Promise.resolve({ allowed: true }),
  });

const post = (path: string, headers: Record<string, string>) =>
  app().request(path, { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: '{}' }, env);

async function codeOf(res: Response): Promise<string> {
  return errorBodySchema.safeParse(await res.json().catch(() => null)).data?.code ?? 'NONE';
}

describe('cross-site requests on cookie routes', () => {
  it('refuses a dashboard route called from another site', async () => {
    const res = await post('/v1/admin/auth/login', { origin: 'https://evil.test' });
    expect(res.status).toBe(403);
    expect(await codeOf(res)).toBe('FORBIDDEN');
  });

  it('refuses a dashboard route called from the player origin', async () => {
    const res = await post('/v1/owner/auth/login', { origin: PLAYER });
    expect(res.status).toBe(403);
  });

  it('refuses a player route called from the dashboard origin', async () => {
    const res = await post('/v1/play/vouchers/abc/redeem-pin', { origin: DASHBOARD });
    expect(res.status).toBe(403);
  });

  it('refuses a request with a null origin', async () => {
    const res = await post('/v1/admin/auth/login', { origin: 'null' });
    expect(res.status).toBe(403);
  });

  it('refuses a request with no Origin that the browser says is cross-site', async () => {
    const res = await post('/v1/admin/auth/login', { 'sec-fetch-site': 'cross-site' });
    expect(res.status).toBe(403);
  });

  it('lets a request through when its origin is the app it belongs to', async () => {
    expect(await codeOf(await post('/v1/admin/auth/login', { origin: DASHBOARD, 'sec-fetch-site': 'same-origin' }))).not.toBe('FORBIDDEN');
    expect(await codeOf(await post('/v1/play/vouchers/abc/redeem-pin', { origin: PLAYER }))).not.toBe('FORBIDDEN');
  });

  it('lets a request with no Origin and no Sec-Fetch-Site through (tools and server calls)', async () => {
    expect(await codeOf(await post('/v1/admin/auth/login', {}))).not.toBe('FORBIDDEN');
  });

  it('accepts admin writes only from the admin host once it has one, and owner writes only from the dashboard', async () => {
    const ADMIN = 'https://admin.test';
    const from = (path: string, origin: string) =>
      app().request(path, { method: 'POST', headers: { 'content-type': 'application/json', origin }, body: '{}' }, { ...env, ADMIN_ORIGIN: ADMIN });
    expect(await codeOf(await from('/v1/admin/auth/login', ADMIN))).not.toBe('FORBIDDEN');
    expect((await from('/v1/admin/auth/login', DASHBOARD)).status).toBe(403);
    expect((await from('/v1/owner/auth/login', ADMIN)).status).toBe(403);
  });

  it('never checks a read', async () => {
    const res = await app().request('/v1/admin/auth/me', { headers: { origin: 'https://evil.test' } }, env);
    expect(await codeOf(res)).not.toBe('FORBIDDEN');
  });

  it('exempts the signed webhooks and the one-click unsubscribe', async () => {
    expect(await codeOf(await post('/v1/webhooks/razorpay', { origin: 'https://evil.test' }))).not.toBe('FORBIDDEN');
    expect(await codeOf(await post('/v1/webhooks/resend', { origin: 'https://evil.test' }))).not.toBe('FORBIDDEN');
    expect(await codeOf(await post('/v1/privacy/unsubscribe/abc123', { origin: 'https://evil.test' }))).not.toBe('FORBIDDEN');
  });
});
