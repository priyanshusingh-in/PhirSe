import { safeEqual } from '../crypto';
import type { PaymentProvider } from './types';

const ORDERS_URL = 'https://api.razorpay.com/v1/orders';
const encoder = new TextEncoder();

export async function hmacHex(secret: string, message: string): Promise<string> {
  const key = await crypto.subtle.importKey('raw', encoder.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const signature = await crypto.subtle.sign('HMAC', key, encoder.encode(message));
  return Array.from(new Uint8Array(signature), (byte) => byte.toString(16).padStart(2, '0')).join('');
}

export interface RazorpayKeys {
  keyId: string;
  keySecret: string;
  webhookSecret: string;
}

export function createRazorpay({ keyId, keySecret, webhookSecret }: RazorpayKeys): PaymentProvider {
  return {
    async createOrder(amountPaise, receipt) {
      const response = await fetch(ORDERS_URL, {
        method: 'POST',
        headers: { authorization: `Basic ${btoa(`${keyId}:${keySecret}`)}`, 'content-type': 'application/json' },
        body: JSON.stringify({ amount: amountPaise, currency: 'INR', receipt }),
      });
      if (!response.ok) throw new Error(`Razorpay order failed with status ${String(response.status)}`);
      const { id } = await response.json<{ id?: unknown }>();
      if (typeof id !== 'string') throw new Error('Razorpay order has no id');
      return { orderId: id };
    },
    // The signature covers the raw bytes of the body, so it is checked before anything is parsed.
    async parseWebhook(rawBody, signature) {
      if (!safeEqual(await hmacHex(webhookSecret, rawBody), signature)) throw new Error('bad webhook signature');
      const event = JSON.parse(rawBody) as { event?: unknown; payload?: { order?: { entity?: { id?: unknown } } } };
      const orderId = event.payload?.order?.entity?.id;
      return { type: typeof event.event === 'string' ? event.event : '', orderId: typeof orderId === 'string' ? orderId : '' };
    },
  };
}
