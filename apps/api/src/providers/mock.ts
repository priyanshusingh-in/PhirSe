// DEV_MOCK_MODE implementations. They record what they were asked to send in a dev outbox that tests read.
import { COPY_STYLES, type Providers } from './types';

export interface OutboxEntry {
  at: string;
  provider: 'whatsapp' | 'email' | 'payments';
  to: string;
  body: Record<string, unknown>;
}

export class DevOutbox {
  private readonly entries: OutboxEntry[] = [];

  add(entry: Omit<OutboxEntry, 'at'>): void {
    this.entries.push({ at: new Date().toISOString(), ...entry });
  }

  list(): OutboxEntry[] {
    return [...this.entries];
  }

  clear(): void {
    this.entries.length = 0;
  }
}

let counter = 0;
const nextId = (prefix: string) => `${prefix}_${String(++counter)}`;

export function createMockProviders(outbox: DevOutbox): Providers {
  return {
    whatsapp: {
      sendOtp(phone, code) {
        outbox.add({ provider: 'whatsapp', to: phone, body: { kind: 'otp', code } });
        return Promise.resolve({ messageId: nextId('wamid') });
      },
      sendTemplate(phone, templateId, vars) {
        outbox.add({ provider: 'whatsapp', to: phone, body: { kind: 'template', templateId, vars } });
        return Promise.resolve({ messageId: nextId('wamid') });
      },
    },
    // The mock accepts any token except the one that tests use to simulate a failed check.
    turnstile: { verify: (token) => Promise.resolve(token !== 'mock-fail') },
    payments: {
      createOrder(amountPaise, receipt) {
        // Order ids are unique in the database, so they must not restart with the process.
        const orderId = `order_${crypto.randomUUID()}`;
        outbox.add({ provider: 'payments', to: receipt, body: { orderId, amountPaise } });
        return Promise.resolve({ orderId });
      },
      parseWebhook(rawBody, signature) {
        if (signature !== 'mock') return Promise.reject(new Error('bad webhook signature'));
        return Promise.resolve(JSON.parse(rawBody) as { type: string; orderId: string });
      },
    },
    // Deterministic, so offline tests can assert on it.
    sarvam: {
      improveCopy: ({ cafeName, draft }) =>
        Promise.resolve({ drafts: COPY_STYLES.map((style) => ({ style, text: `${style}: ${cafeName} - ${draft}` })) }),
    },
    email: {
      send(to, subject, text) {
        outbox.add({ provider: 'email', to, body: { subject, text } });
        return Promise.resolve();
      },
    },
  };
}
