import { afterEach, describe, expect, it, vi } from 'vitest';
import { createRazorpay, hmacHex } from './razorpay';

const keys = { keyId: 'rzp_test_id', keySecret: 'key-secret', webhookSecret: '123456' };

afterEach(() => vi.unstubAllGlobals());

describe('Razorpay adapter', () => {
  // The example from the Razorpay Node SDK's webhook documentation.
  it('signs the raw body with HMAC SHA-256 as hex', async () => {
    expect(await hmacHex('123456', '{"a":1,"b":2,"c":{"d":3}}')).toBe(
      '2fe04e22977002e6c7cb553adab8b460cb9e2a4970d5953cb27a8472752e3bbc',
    );
  });

  it('reads the order id from a signed order.paid event and refuses any other signature', async () => {
    const razorpay = createRazorpay(keys);
    const parseWebhook = (raw: string, signature: string) => razorpay.parseWebhook(raw, signature);
    const raw = JSON.stringify({ event: 'order.paid', payload: { order: { entity: { id: 'order_abc' } } } });
    expect(await parseWebhook(raw, await hmacHex(keys.webhookSecret, raw))).toEqual({ type: 'order.paid', orderId: 'order_abc' });
    await expect(parseWebhook(raw, await hmacHex('wrong', raw))).rejects.toThrow(/signature/);
    await expect(parseWebhook(`${raw} `, await hmacHex(keys.webhookSecret, raw))).rejects.toThrow(/signature/);
    const other = '{"event":"payment.failed","payload":{}}';
    expect(await parseWebhook(other, await hmacHex(keys.webhookSecret, other))).toEqual({ type: 'payment.failed', orderId: '' });
  });

  it('creates an order with basic auth and throws when Razorpay refuses', async () => {
    const calls: RequestInit[] = [];
    vi.stubGlobal('fetch', (url: string, init: RequestInit) => {
      calls.push(init);
      expect(url).toBe('https://api.razorpay.com/v1/orders');
      return Promise.resolve(
        calls.length === 1 ? Response.json({ id: 'order_1' }) : new Response('nope', { status: 401 }),
      );
    });
    const razorpay = createRazorpay(keys);
    const createOrder = (amount: number, receipt: string) => razorpay.createOrder(amount, receipt);
    expect(await createOrder(10_000, 'receipt-1')).toEqual({ orderId: 'order_1' });
    expect(new Headers(calls[0]?.headers).get('authorization')).toBe(`Basic ${btoa('rzp_test_id:key-secret')}`);
    expect(JSON.parse(calls[0]?.body as string)).toEqual({ amount: 10_000, currency: 'INR', receipt: 'receipt-1' });
    await expect(createOrder(10_000, 'receipt-2')).rejects.toThrow(/401/);
  });

  it('accepts the payment window signature only for the same order and payment', async () => {
    const razorpay = createRazorpay(keys);
    const signature = await hmacHex(keys.keySecret, 'order_1|pay_1');
    expect(await razorpay.isCheckoutSignature('order_1', 'pay_1', signature)).toBe(true);
    expect(await razorpay.isCheckoutSignature('order_2', 'pay_1', signature)).toBe(false);
    expect(await razorpay.isCheckoutSignature('order_1', 'pay_2', signature)).toBe(false);
    expect(await razorpay.isCheckoutSignature('order_1', 'pay_1', await hmacHex(keys.webhookSecret, 'order_1|pay_1'))).toBe(false);
  });

  it('reads an order as paid only when Razorpay says so, and throws when it cannot ask', async () => {
    const replies = [Response.json({ status: 'paid' }), Response.json({ status: 'attempted' }), new Response('nope', { status: 500 })];
    vi.stubGlobal('fetch', (url: string, init: RequestInit) => {
      expect(url).toBe('https://api.razorpay.com/v1/orders/order_1');
      expect(new Headers(init.headers).get('authorization')).toBe(`Basic ${btoa('rzp_test_id:key-secret')}`);
      return Promise.resolve(replies.shift());
    });
    const razorpay = createRazorpay(keys);
    expect(await razorpay.isOrderPaid('order_1')).toBe(true);
    expect(await razorpay.isOrderPaid('order_1')).toBe(false);
    await expect(razorpay.isOrderPaid('order_1')).rejects.toThrow(/500/);
  });
});
