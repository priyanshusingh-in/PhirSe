import { describe, expect, it } from 'vitest';
import { createApp } from '../app';
import type { Env } from '../env';
import { createProviders, devOutbox } from './index';
import { createMockProviders, DevOutbox } from './mock';

describe('mock providers', () => {
  it('record WhatsApp, email and payment sends in the outbox', async () => {
    const outbox = new DevOutbox();
    const p = createMockProviders(outbox);
    await p.whatsapp.sendOtp('+919876543210', '4821');
    await p.email.send('owner@test.in', 'Verify', 'link');
    await p.payments.createOrder(49900, 'tenant-1');
    expect(outbox.list().map((e) => e.provider)).toEqual(['whatsapp', 'email', 'payments']);
    expect(outbox.list()[0]?.body).toEqual({ kind: 'otp', code: '4821' });
  });

  it('give each message its own id', async () => {
    const p = createMockProviders(new DevOutbox());
    const a = await p.whatsapp.sendOtp('+911', '1111');
    const b = await p.whatsapp.sendOtp('+911', '1111');
    expect(a.messageId).not.toBe(b.messageId);
  });

  it('fail a Turnstile check only for the failing token', async () => {
    const { turnstile } = createMockProviders(new DevOutbox());
    expect(await turnstile.verify('ok', '1.1.1.1')).toBe(true);
    expect(await turnstile.verify('mock-fail', '1.1.1.1')).toBe(false);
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

  it('refuses to build live providers yet', () => {
    expect(() => createProviders({} as Env)).toThrow(/DEV_MOCK_MODE/);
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
