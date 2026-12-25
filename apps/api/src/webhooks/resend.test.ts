import { describe, expect, it } from 'vitest';
import { createApp } from '../app';
import type { Env } from '../env';

// A made-up key: the base64 part of the secret is what signs.
const SECRET = `whsec_${btoa(String.fromCharCode(...new Uint8Array(24).map((_, i) => i + 1)))}`;
const env = { RESEND_WEBHOOK_SECRET: SECRET } as unknown as Env;
const app = createApp({
  openDb: () => () => Promise.reject(new Error('database used')),
  hit: () => Promise.resolve({ allowed: true }),
});

/** The `v1,` signature Svix puts in the header: HMAC-SHA256 of `id.timestamp.body` under the secret's key. */
async function sign(raw: string, id: string, timestamp: string, secret = SECRET): Promise<string> {
  const keyBytes = Uint8Array.from(atob(secret.slice('whsec_'.length)), (char) => char.charCodeAt(0));
  const key = await crypto.subtle.importKey('raw', keyBytes, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const mac = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(`${id}.${timestamp}.${raw}`));
  return `v1,${btoa(String.fromCharCode(...new Uint8Array(mac)))}`;
}

async function signedHeaders(raw: string, { timestamp = Math.floor(Date.now() / 1000), secret = SECRET } = {}) {
  const id = 'msg_test_1';
  const stamp = String(timestamp);
  return {
    'svix-id': id,
    'svix-timestamp': stamp,
    'svix-signature': await sign(raw, id, stamp, secret),
    'content-type': 'application/json',
  };
}

const sentEvent = JSON.stringify({ type: 'email.sent', created_at: '2026-01-01T00:00:00Z', data: { email_id: 'e1' } });

const post = (raw: string, headers: Record<string, string>, target: Env = env) =>
  app.request('/v1/webhooks/resend', { method: 'POST', headers, body: raw }, target);

describe('Resend webhook signature', () => {
  it('accepts a signed event; an event no offer depends on changes nothing and needs no database', async () => {
    const response = await post(sentEvent, await signedHeaders(sentEvent));
    expect(response.status).toBe(200);
  });

  it('refuses a body that changed after signing', async () => {
    const headers = await signedHeaders(sentEvent);
    const response = await post(sentEvent.replace('e1', 'e2'), headers);
    expect(response.status).toBe(401);
  });

  it('refuses a signature made with another secret', async () => {
    const other = `whsec_${btoa('another key that is not ours at all!')}`;
    const response = await post(sentEvent, await signedHeaders(sentEvent, { secret: other }));
    expect(response.status).toBe(401);
  });

  it('refuses a timestamp more than five minutes away from now, either way', async () => {
    const now = Math.floor(Date.now() / 1000);
    expect((await post(sentEvent, await signedHeaders(sentEvent, { timestamp: now - 6 * 60 }))).status).toBe(401);
    expect((await post(sentEvent, await signedHeaders(sentEvent, { timestamp: now + 6 * 60 }))).status).toBe(401);
  });

  it('refuses a request without the svix headers', async () => {
    const response = await post(sentEvent, { 'content-type': 'application/json' });
    expect(response.status).toBe(401);
  });

  it('refuses every webhook while the secret is missing or malformed', async () => {
    const headers = await signedHeaders(sentEvent);
    expect((await post(sentEvent, headers, {} as Env)).status).toBe(401);
    expect((await post(sentEvent, headers, { RESEND_WEBHOOK_SECRET: 'not-a-whsec' } as unknown as Env)).status).toBe(401);
    expect((await post(sentEvent, headers, { RESEND_WEBHOOK_SECRET: 'whsec_!!!' } as unknown as Env)).status).toBe(401);
  });

  it('refuses a body over the byte cap, without trusting a declared length', async () => {
    const big = JSON.stringify({ type: 'email.sent', padding: 'x'.repeat(70 * 1024) });
    const response = await post(big, await signedHeaders(big));
    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({ code: 'VALIDATION_ERROR' });
  });

  it('refuses a signed body that is not JSON', async () => {
    const raw = 'not json';
    const response = await post(raw, await signedHeaders(raw));
    expect(response.status).toBe(400);
  });
});
