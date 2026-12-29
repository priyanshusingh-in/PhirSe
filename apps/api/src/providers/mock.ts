// DEV_MOCK_MODE implementations. They record what they were asked to send in a dev outbox that tests read.
import { COPY_STYLES, type Providers } from './types';
import { decodeBase64UrlJson } from './google';

export interface OutboxEntry {
  at: string;
  provider: 'email' | 'payments';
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

export function createMockProviders(outbox: DevOutbox): Providers {
  return {
    // The mock "code" is the ID token's claims themselves, base64url JSON, so tests can craft any claim.
    google: {
      exchangeCode: (code) => Promise.resolve(decodeBase64UrlJson(code)),
    },
    payments: {
      createOrder(amountPaise, receipt) {
        // Order ids are unique in the database, so they must not restart with the process.
        const orderId = `order_${crypto.randomUUID()}`;
        outbox.add({ provider: 'payments', to: receipt, body: { orderId, amountPaise } });
        return Promise.resolve({ orderId });
      },
      isCheckoutSignature: (_orderId, _paymentId, signature) => Promise.resolve(signature === 'mock'),
      isOrderPaid: () => Promise.resolve(true),
      parseWebhook(rawBody, signature) {
        if (signature !== 'mock') return Promise.reject(new Error('bad webhook signature'));
        return Promise.resolve(JSON.parse(rawBody) as { type: string; orderId: string });
      },
    },
    // Deterministic, so offline tests can assert on it.
    sarvam: {
      translate: ({ text, to }) => Promise.resolve({ text: `[${to}] ${text}` }),
      improveCopy: ({ cafeName, draft }) =>
        Promise.resolve({ drafts: COPY_STYLES.map((style) => ({ style, text: `${style}: ${cafeName} - ${draft}` })) }),
    },
    email: {
      send(to, subject, text, options) {
        outbox.add({ provider: 'email', to, body: { subject, text, ...options } });
        return Promise.resolve(`mock_${crypto.randomUUID()}`);
      },
    },
  };
}
