import { describe, expect, it } from 'vitest';
import { createApp } from '../app';
import type { Env } from '../env';
import { encodeBase64UrlJson } from './google';
import { assertEmailReady, createProviders, devOutbox } from './index';
import { createMockProviders, DevOutbox } from './mock';

describe('mock providers', () => {
  it('record email and payment sends in the outbox', async () => {
    const outbox = new DevOutbox();
    const p = createMockProviders(outbox);
    await p.email.send('owner@test.in', 'Offer', 'text');
    await p.payments.createOrder(49900, 'tenant-1');
    expect(outbox.list().map((e) => e.provider)).toEqual(['email', 'payments']);
    expect(outbox.list()[0]?.body).toEqual({ subject: 'Offer', text: 'text' });
  });

  it('read a sign-in code as the claims themselves, so a test can craft any claim', async () => {
    const { google } = createMockProviders(new DevOutbox());
    const claims = { iss: 'https://accounts.google.com', sub: 'mock-a@test.in', nonce: 'n' };
    expect(await google.exchangeCode(encodeBase64UrlJson(claims), 'https://x/cb')).toEqual(claims);
  });

  it('refuse a webhook with the wrong signature', async () => {
    const { payments } = createMockProviders(new DevOutbox());
    await expect(payments.parseWebhook('{}', 'wrong')).rejects.toThrow(/signature/);
    expect(await payments.parseWebhook('{"type":"paid","orderId":"o1"}', 'mock')).toEqual({ type: 'paid', orderId: 'o1' });
  });

  it('return the same three drafts every time', async () => {
    const { sarvam } = createMockProviders(new DevOutbox());
    const input = { cafeName: 'Perfect Pour', draft: 'free chai', language: 'en' as const };
    const first = await sarvam.improveCopy(input);
    expect(first.drafts.map((d) => d.style)).toEqual(['Warm Local', 'Direct Offer', 'Hinglish Friendly']);
    expect(await sarvam.improveCopy(input)).toEqual(first);
  });
});

describe('provider selection and outbox route', () => {
  const app = createApp({
    openDb: () => () => Promise.reject(new Error('database used')),
    hit: () => Promise.resolve({ allowed: true }),
  });

  it('refuses to send email outside mock mode without a key, and needs no key in mock mode', async () => {
    await expect(createProviders({} as Env).email.send('a@test.in', 's', 't')).rejects.toMatchObject({ kind: 'not_accepted' });
    expect(() => {
      assertEmailReady({} as Env);
    }).toThrow(/Resend API key is missing/);
    expect(() => {
      assertEmailReady({ RESEND_API_KEY: 're_x' } as Env);
    }).not.toThrow();
    expect(() => {
      assertEmailReady({ DEV_MOCK_MODE: 'true' } as Env);
    }).not.toThrow();
  });

  it('records the headers and the idempotency key of each email in mock mode', async () => {
    devOutbox.clear();
    const id = await createProviders({ DEV_MOCK_MODE: 'true' } as Env).email.send('a@test.in', 's', 't', {
      headers: { 'List-Unsubscribe': '<https://api.test/x>' },
      idempotencyKey: 'r1',
    });
    expect(id).toMatch(/^mock_/);
    expect(devOutbox.list().at(-1)?.body).toMatchObject({ headers: { 'List-Unsubscribe': '<https://api.test/x>' }, idempotencyKey: 'r1' });
  });

  it('serves the outbox only in mock mode', async () => {
    devOutbox.clear();
    await createProviders({ DEV_MOCK_MODE: 'true' } as Env).email.send('a@test.in', 's', 't');
    const on = await app.request('/v1/dev/outbox', {}, { DEV_MOCK_MODE: 'true' });
    expect(on.status).toBe(200);
    expect(await on.json()).toHaveLength(1);
    const off = await app.request('/v1/dev/outbox', {}, {});
    expect(off.status).toBe(404);
  });
});
