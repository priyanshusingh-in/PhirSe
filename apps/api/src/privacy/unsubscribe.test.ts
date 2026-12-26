import { describe, expect, it, vi } from 'vitest';
import { createApp } from '../app';
import { optOutToken } from '../crypto';
import type { Env } from '../env';

const PEPPER = 'test-pepper';
const ORIGIN = 'http://localhost:5173';
const env = { PLAYER_HMAC_PEPPER: PEPPER, PLAYER_ORIGIN: ORIGIN } as unknown as Env;
const openDb = vi.fn(() => () => Promise.reject(new Error('database used')));
const app = createApp({ openDb, hit: () => Promise.resolve({ allowed: true }) });

describe('stop links in offer emails', () => {
  it('a GET opens the privacy page and stops nothing', async () => {
    const token = await optOutToken(PEPPER, '00000000-0000-4000-8000-000000000001');

    const response = await app.request(`/v1/privacy/unsubscribe/${token}`, {}, env);

    expect(response.status).toBe(302);
    expect(response.headers.get('location')).toBe(`${ORIGIN}/privacy#token=${token}`);
    expect(openDb).not.toHaveBeenCalled();
  });

  it('a POST with a token this server did not make is refused before any database call', async () => {
    const response = await app.request('/v1/privacy/unsubscribe/forged.token', { method: 'POST' }, env);

    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({ code: 'LINK_INVALID' });
    expect(openDb).not.toHaveBeenCalled();
  });
});
