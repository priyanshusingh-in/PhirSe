import { act, fireEvent, render, screen, within } from '@testing-library/react';
import type { OwnerCafe } from '@phirse/shared';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { Billing } from './Billing';
import { OwnerContext } from './api';

const PAID_SUMMARY = { plan: { state: 'PAID', paidUntil: '2027-01-10' }, planPaise: 49900 };

const PAY_QUOTE = { planPaise: 49900, discountPaise: 4990, finalPaise: 44910, couponCode: 'CHAI10', method: 'PAY' };
const FREE_QUOTE = { planPaise: 0, discountPaise: 0, finalPaise: 0, couponCode: null, method: 'FREE' };
const NOT_ALLOWED_QUOTE = { planPaise: 49900, discountPaise: 0, finalPaise: 49900, couponCode: null, method: 'NOT_ALLOWED' };

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
}

function urlOf(input: string | URL | Request): string {
  if (typeof input === 'string') return input;
  if (input instanceof URL) return input.href;
  return input.url;
}

/** Sun 3 January 2027 in India: PAID_SUMMARY's 10 January is 7 days away, the last day of the Renew window. */
beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2027-01-03T12:00:00+05:30'));
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

/**
 * Stub the owner billing API. `quote` and `subscribe` answer with a value, or a promise the test resolves.
 * The cafe read is refused: the screen ignores that failure.
 */
function stubApi(options: {
  summary?: unknown;
  quote?: () => Response | Promise<Response>;
  subscribe?: () => Response | Promise<Response>;
}) {
  const fetchMock = vi.fn<typeof fetch>();
  vi.stubGlobal('fetch', fetchMock);
  fetchMock.mockImplementation((input, init) => {
    const url = urlOf(input);
    const method = init?.method ?? 'GET';
    if (url.endsWith('/v1/owner/billing') && method === 'GET') {
      return Promise.resolve(jsonResponse(options.summary ?? PAID_SUMMARY));
    }
    if (url.endsWith('/v1/owner/billing/quote') && method === 'POST') {
      return Promise.resolve(options.quote ? options.quote() : jsonResponse(PAY_QUOTE));
    }
    if (url.endsWith('/v1/owner/billing/subscribe') && method === 'POST') {
      return Promise.resolve(options.subscribe ? options.subscribe() : jsonResponse({ kind: 'extended', paidUntil: '2027-02-10' }));
    }
    return Promise.resolve(jsonResponse({ code: 'NOT_FOUND', message: 'no' }, 404));
  });
  const calls = (suffix: string) =>
    fetchMock.mock.calls
      .filter((call) => urlOf(call[0]).endsWith(suffix))
      .map((call) => JSON.parse((call[1]?.body as string | undefined) ?? 'null') as unknown);
  return { fetchMock, quoteBodies: () => calls('/v1/owner/billing/quote'), subscribeBodies: () => calls('/v1/owner/billing/subscribe') };
}

function renderBilling() {
  const cafe = { name: 'Chai Corner', language: 'en' } as OwnerCafe;
  return render(
    <OwnerContext.Provider value={{ cafe, setCafe: vi.fn() }}>
      <Billing />
    </OwnerContext.Provider>,
  );
}

function checkPrice() {
  fireEvent.click(screen.getByRole('button', { name: 'Check price' }));
}

describe('Billing plan', () => {
  it('shows the plan state, paid-until date and the monthly price', async () => {
    stubApi({});
    renderBilling();

    expect(await screen.findByText('Paid until 10 January 2027.')).toBeTruthy();
    expect(screen.getByText('₹499.00')).toBeTruthy();
    expect(screen.queryByText(/wallet/i)).toBeNull();
    expect(screen.queryByText(/top up|add money/i)).toBeNull();
  });

  it('shows a free monthly plan as Free', async () => {
    stubApi({ summary: { plan: { state: 'UNPAID', paidUntil: null }, planPaise: 0 } });
    renderBilling();

    expect(await screen.findByText('Not paid yet. Players cannot play until you pay.')).toBeTruthy();
    expect(screen.getByText('Free')).toBeTruthy();
  });
});

/** Stands in for Razorpay's payment window and keeps what the screen gave it. */
function stubCheckout() {
  const seen: {
    options?: {
      handler: (payment: { razorpay_payment_id: string; razorpay_signature: string }) => void;
      modal: { ondismiss: () => void };
    };
    failed?: (response: { error?: { description?: string } }) => void;
  } = {};
  vi.stubGlobal(
    'Razorpay',
    class {
      constructor(options: NonNullable<typeof seen.options>) {
        seen.options = options;
      }
      on(_event: string, listener: NonNullable<typeof seen.failed>) {
        seen.failed = listener;
      }
      open() {}
    },
  );
  return seen;
}

describe('Billing payment window', () => {
  async function openWindow() {
    const checkout = stubCheckout();
    const api = stubApi({
      subscribe: () => jsonResponse({ kind: 'payment', order: { checkout: 'razorpay', orderId: 'order_1', amountPaise: 44910, keyId: 'rzp_test_id' } }),
    });
    renderBilling();
    await screen.findByText('Paid until 10 January 2027.');
    checkPrice();
    fireEvent.click(await screen.findByRole('button', { name: 'Pay ₹449.10 with Razorpay' }));
    await vi.waitFor(() => { expect(checkout.options).toBeDefined(); });
    return { checkout, api };
  }

  it('sends the signature to the server after a payment and says it was received', async () => {
    const { checkout, api } = await openWindow();
    api.fetchMock.mockImplementationOnce(() => Promise.resolve(jsonResponse({ status: 'paid' })));
    act(() => { checkout.options?.handler({ razorpay_payment_id: 'pay_1', razorpay_signature: 'sig_1' }); });

    expect(await screen.findByText('Payment received.')).toBeTruthy();
    const sent = api.fetchMock.mock.calls.find((call) => urlOf(call[0]).endsWith('/v1/owner/billing/verify'));
    expect(JSON.parse(sent?.[1]?.body as string)).toEqual({ orderId: 'order_1', paymentId: 'pay_1', signature: 'sig_1' });
  });

  it('waits for the webhook when the server cannot confirm yet', async () => {
    const { checkout } = await openWindow();
    act(() => { checkout.options?.handler({ razorpay_payment_id: 'pay_1', razorpay_signature: 'sig_1' }); });

    expect(await screen.findByText('Payment sent. It shows here once Razorpay confirms it.')).toBeTruthy();
  });

  it('shows why a payment failed, and says so when the window is closed', async () => {
    const { checkout } = await openWindow();
    act(() => { checkout.failed?.({ error: { description: 'Your bank declined it.' } }); });
    act(() => { checkout.options?.modal.ondismiss(); });

    expect(screen.getByRole('alert').textContent).toBe('The payment did not go through. Your bank declined it.');
    expect(screen.getByText(/Payment window closed/)).toBeTruthy();
  });
});

describe('Billing price check', () => {
  it('shows the discount and the final price, then pays that price', async () => {
    const { quoteBodies, subscribeBodies } = stubApi({
      subscribe: () => jsonResponse({ kind: 'payment', order: { checkout: 'mock', orderId: 'order_1', amountPaise: 44910 } }),
    });
    renderBilling();
    await screen.findByText('Paid until 10 January 2027.');

    fireEvent.change(screen.getByLabelText('Coupon code (optional)'), { target: { value: 'chai10' } });
    checkPrice();

    const price = await screen.findByLabelText('Price');
    expect(within(price).getByText('−₹49.90')).toBeTruthy();
    expect(within(price).getByText('₹449.10')).toBeTruthy();
    expect(quoteBodies()).toEqual([{ couponCode: 'chai10' }]);

    fireEvent.click(screen.getByRole('button', { name: 'Pay ₹449.10 with Razorpay' }));
    expect(await screen.findByText('Test payment of ₹449.10. No real money moves.')).toBeTruthy();
    expect(subscribeBodies()).toEqual([{ couponCode: 'chai10', expectedFinalPaise: 44910 }]);
  });

  it('claims a free month and shows the new paid-until date', async () => {
    const { subscribeBodies } = stubApi({ quote: () => jsonResponse(FREE_QUOTE) });
    renderBilling();
    await screen.findByText('Paid until 10 January 2027.');

    checkPrice();
    fireEvent.click(await screen.findByRole('button', { name: 'Claim a free month' }));

    expect(await screen.findByText('A free month was added. Paid until 10 February 2027.')).toBeTruthy();
    expect(subscribeBodies()).toEqual([{ expectedFinalPaise: 0 }]);
  });

  it('explains when a free month cannot be claimed', async () => {
    stubApi({ quote: () => jsonResponse(NOT_ALLOWED_QUOTE) });
    renderBilling();
    await screen.findByText('Paid until 10 January 2027.');

    checkPrice();

    expect(
      await screen.findByText(
        'A free month can be claimed when your plan has 7 days or less left. Your plan is paid until 10 January 2027.',
      ),
    ).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Claim a free month' })).toBeNull();
  });

  it('drops the quote when the coupon changes, so a new check is needed', async () => {
    const { quoteBodies } = stubApi({});
    renderBilling();
    await screen.findByText('Paid until 10 January 2027.');

    checkPrice();
    await screen.findByRole('button', { name: 'Pay ₹449.10 with Razorpay' });

    fireEvent.change(screen.getByLabelText('Coupon code (optional)'), { target: { value: 'CHAI1' } });

    expect(screen.queryByRole('button', { name: /Pay ₹/ })).toBeNull();
    expect(screen.queryByLabelText('Price')).toBeNull();
    expect(quoteBodies()).toHaveLength(1);
  });

  it('locks the coupon field and the actions while the price is checked', async () => {
    let answer: (response: Response) => void = () => {};
    stubApi({
      quote: () =>
        new Promise<Response>((resolve) => {
          answer = resolve;
        }),
    });
    renderBilling();
    await screen.findByText('Paid until 10 January 2027.');

    checkPrice();

    expect(screen.getByLabelText<HTMLInputElement>('Coupon code (optional)').disabled).toBe(true);
    expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Check price' }).disabled).toBe(true);
    answer(jsonResponse(PAY_QUOTE));
    expect(await screen.findByRole('button', { name: 'Pay ₹449.10 with Razorpay' })).toBeTruthy();
  });

  it('disables the pay button while the payment request runs', async () => {
    let answer: (response: Response) => void = () => {};
    stubApi({
      quote: () => jsonResponse(PAY_QUOTE),
      subscribe: () =>
        new Promise<Response>((resolve) => {
          answer = resolve;
        }),
    });
    renderBilling();
    await screen.findByText('Paid until 10 January 2027.');
    checkPrice();

    fireEvent.click(await screen.findByRole('button', { name: 'Pay ₹449.10 with Razorpay' }));

    expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Pay ₹449.10 with Razorpay' }).disabled).toBe(true);
    answer(jsonResponse({ kind: 'extended', paidUntil: '2027-02-10' }));
    expect(await screen.findByText('A free month was added. Paid until 10 February 2027.')).toBeTruthy();
  });
});

describe('Billing Renew window', () => {
  const PAID_8_DAYS = { plan: { state: 'PAID', paidUntil: '2027-01-11' }, planPaise: 49900 };

  it('hides the Renew form with 8 days left and offers Pay early', async () => {
    stubApi({ summary: PAID_8_DAYS });
    renderBilling();

    expect(await screen.findByText('Paid until 11 January 2027.')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Check price' })).toBeNull();
    expect(screen.queryByLabelText('Coupon code (optional)')).toBeNull();
    expect(screen.getByRole('button', { name: 'Pay early' })).toBeTruthy();
  });

  it('shows the Renew form with 7 days left, and no Pay early', async () => {
    stubApi({});
    renderBilling();

    await screen.findByText('Paid until 10 January 2027.');
    expect(screen.getByRole('button', { name: 'Check price' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Pay early' })).toBeNull();
  });

  it('counts the days in India time, not UTC', async () => {
    // 00:30 on 3 January in India, still 2 January in UTC: 7 days left in India, 8 in UTC.
    vi.setSystemTime(new Date('2027-01-02T19:00:00Z'));
    stubApi({});
    renderBilling();

    await screen.findByText('Paid until 10 January 2027.');
    expect(screen.getByRole('button', { name: 'Check price' })).toBeTruthy();
  });

  it('opens the Renew form from Pay early', async () => {
    stubApi({ summary: PAID_8_DAYS });
    renderBilling();
    await screen.findByText('Paid until 11 January 2027.');

    fireEvent.click(screen.getByRole('button', { name: 'Pay early' }));

    expect(await screen.findByRole('button', { name: 'Check price' })).toBeTruthy();
    expect(screen.getByLabelText('Coupon code (optional)')).toBeTruthy();
  });

  it.each([
    ['GRACE', '2027-01-01'],
    ['LAPSED', '2026-11-01'],
    ['UNPAID', null],
  ])('shows the Renew form, and no Pay early, when the plan is %s', async (state, paidUntil) => {
    stubApi({ summary: { plan: { state, paidUntil }, planPaise: 49900 } });
    renderBilling();

    expect(await screen.findByRole('button', { name: 'Check price' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Pay early' })).toBeNull();
  });
});

describe('Billing price problems', () => {
  it('shows the reason from the API when a coupon cannot be used', async () => {
    stubApi({
      quote: () => jsonResponse({ code: 'VALIDATION_ERROR', message: 'That coupon has expired' }, 400),
    });
    renderBilling();
    await screen.findByText('Paid until 10 January 2027.');

    fireEvent.change(screen.getByLabelText('Coupon code (optional)'), { target: { value: 'OLD' } });
    checkPrice();

    expect(await screen.findByText('That coupon has expired')).toBeTruthy();
    expect(screen.queryByLabelText('Price')).toBeNull();
  });

  it('drops the quote when the price changed before payment, and asks for a new check', async () => {
    const { subscribeBodies } = stubApi({
      subscribe: () =>
        jsonResponse({ code: 'CONFLICT', message: 'Your plan or the price changed. Check the total again.' }, 409),
    });
    renderBilling();
    await screen.findByText('Paid until 10 January 2027.');
    checkPrice();

    fireEvent.click(await screen.findByRole('button', { name: 'Pay ₹449.10 with Razorpay' }));

    expect(await screen.findByText('The price changed. Check the price again.')).toBeTruthy();
    expect(screen.queryByLabelText('Price')).toBeNull();
    expect(screen.queryByRole('button', { name: /Pay ₹/ })).toBeNull();
    expect(subscribeBodies()).toHaveLength(1);
  });
});
