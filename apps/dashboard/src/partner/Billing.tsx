import { useCallback, useEffect, useRef, useState, type ChangeEvent, type SubmitEvent } from 'react';
import {
  FREE_CLAIM_MAX_DAYS_LEFT,
  billingQuoteSchema,
  billingSummarySchema,
  okResponseSchema,
  ownerCafeSchema,
  subscribeResultSchema,
  verifyPaymentResultSchema,
  type BillingQuote,
  type BillingSummary,
  type PaymentOrder,
} from '@phirse/shared';

import { formatPaise, formatPlanPaise } from '../shared/money';
import { ApiError, apiRequest } from '../shared/request';
import {
  cardClass,
  errorClass,
  headingClass,
  hintClass,
  inputClass,
  labelClass,
  pageTitleClass,
  primaryButtonClass,
  secondaryButtonClass,
  statusClass,
} from '../shared/ui';
import { longDay } from '../shared/dates';
import { errorText, ownerRequest, useOwner } from './api';

/** How long after the payment window closes to look for Razorpay's confirmation. */
const CONFIRM_CHECKS_MS = [2000, 5000, 10_000, 20_000];

/** A paid plan shows the Renew form only in its last this many days; earlier, "Pay early" opens it. */
const RENEW_WINDOW_DAYS = 7;
const DAY_MS = 86_400_000;
const IST_OFFSET_MS = 5.5 * 60 * 60 * 1000;

/** Today's date in India as `YYYY-MM-DD`, the day the plan dates are counted in. */
const indiaToday = (): string => new Date(Date.now() + IST_OFFSET_MS).toISOString().slice(0, 10);

/** Whole India days from today to the paid-until date; 0 once it has passed. */
const daysLeftOf = (paidUntil: string): number => Math.max(0, Math.round((Date.parse(paidUntil) - Date.parse(indiaToday())) / DAY_MS));

/** The Renew form shows on its own when the plan is not paid, or is paid with at most `RENEW_WINDOW_DAYS` left. */
const renewDueNow = (plan: BillingSummary['plan']): boolean =>
  plan.state !== 'PAID' || plan.paidUntil === null || daysLeftOf(plan.paidUntil) <= RENEW_WINDOW_DAYS;

const PLAN_TEXT: Record<BillingSummary['plan']['state'], (paidUntil: string | null) => string> = {
  UNPAID: () => 'Not paid yet. Players cannot play until you pay.',
  PAID: (paidUntil) => `Paid until ${paidUntil === null ? '' : longDay(paidUntil)}.`,
  GRACE: (paidUntil) => `Your plan ended on ${paidUntil === null ? '' : longDay(paidUntil)}. Pay within 7 days to keep your games open.`,
  LAPSED: () => 'Your plan has lapsed. Games are closed until you pay.',
};

/** A coupon the API refuses comes back as a validation error whose message says why. */
const quoteErrorText = (failure: unknown): string =>
  failure instanceof ApiError && failure.code === 'VALIDATION_ERROR' ? failure.message : errorText(failure);

/** The coupon as the API takes it: trimmed, and left out when empty. */
const couponOf = (text: string): string | undefined => (text.trim() === '' ? undefined : text.trim());

interface Checkout {
  open: () => void;
  on: (event: 'payment.failed', listener: (response: { error?: { description?: string } }) => void) => void;
}

/** What the payment window passes to `handler` after a successful payment. */
interface CheckoutPayment {
  razorpay_payment_id: string;
  razorpay_signature: string;
}

interface RazorpayWindow {
  Razorpay?: new (options: Record<string, unknown>) => Checkout;
}

function loadCheckout(): Promise<NonNullable<RazorpayWindow['Razorpay']>> {
  return new Promise((resolve, reject) => {
    const ready = (window as RazorpayWindow).Razorpay;
    if (ready) {
      resolve(ready);
      return;
    }
    const script = document.createElement('script');
    script.src = 'https://checkout.razorpay.com/v1/checkout.js';
    script.onload = () => {
      const loaded = (window as RazorpayWindow).Razorpay;
      if (loaded) resolve(loaded);
      else reject(new Error('checkout missing'));
    };
    script.onerror = () => {
      script.remove();
      reject(new Error('checkout did not load'));
    };
    document.head.append(script);
  });
}

export function Billing() {
  const { setCafe } = useOwner();
  const [billing, setBilling] = useState<BillingSummary | null>(null);
  const [coupon, setCoupon] = useState('');
  const [quote, setQuote] = useState<BillingQuote | null>(null);
  const [testOrder, setTestOrder] = useState<PaymentOrder | null>(null);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [payingEarly, setPayingEarly] = useState(false);
  // Each price check gets a number; an answer to any check but the latest is dropped.
  const latestCheck = useRef(0);

  const load = useCallback(() => {
    ownerRequest('/billing', {}, billingSummarySchema)
      .then((next) => {
        setError('');
        setBilling(next);
        // A fresh summary after a payment: the form closes again until the plan is due.
        setPayingEarly(false);
      })
      .catch((failure: unknown) => { setError(errorText(failure)); });
    ownerRequest('/tenant', {}, ownerCafeSchema).then(setCafe).catch(() => undefined);
  }, [setCafe]);
  useEffect(load, [load]);

  async function openCheckout(order: PaymentOrder) {
    if (order.checkout === 'mock') {
      setTestOrder(order);
      return;
    }
    const Razorpay = await loadCheckout();
    let succeeded = false;
    const checkout = new Razorpay({
      key: order.keyId,
      order_id: order.orderId,
      amount: order.amountPaise,
      currency: 'INR',
      name: 'PhirSe',
      handler: (payment: CheckoutPayment) => {
        succeeded = true;
        setError('');
        setQuote(null);
        setCoupon('');
        void confirmPayment(order.orderId, payment);
      },
      modal: {
        // A UPI payment can still finish after the window closes, so this never says that nothing was charged.
        ondismiss: () => {
          if (!succeeded) setMessage('Payment window closed. If money left your account, it shows here once Razorpay confirms it.');
        },
      },
    });
    checkout.on('payment.failed', ({ error: failure }) => {
      setError(`The payment did not go through. ${failure?.description ?? ''}`.trim());
    });
    checkout.open();
  }

  /** The server checks the signature and asks Razorpay. If it cannot confirm yet, the webhook will: keep looking. */
  async function confirmPayment(orderId: string, payment: CheckoutPayment) {
    setMessage('Checking your payment.');
    const paid = await ownerRequest(
      '/billing/verify',
      { method: 'POST', body: { orderId, paymentId: payment.razorpay_payment_id, signature: payment.razorpay_signature } },
      verifyPaymentResultSchema,
    )
      .then((result) => result.status === 'paid')
      .catch(() => false);
    if (paid) {
      setMessage('Payment received.');
      load();
      return;
    }
    setMessage('Payment sent. It shows here once Razorpay confirms it.');
    for (const wait of CONFIRM_CHECKS_MS) window.setTimeout(load, wait);
  }

  function checkPrice() {
    const check = ++latestCheck.current;
    setError('');
    setMessage('');
    setQuote(null);
    setTestOrder(null);
    setBusy(true);
    ownerRequest('/billing/quote', { method: 'POST', body: { couponCode: couponOf(coupon) } }, billingQuoteSchema)
      .then((next) => {
        if (check === latestCheck.current) setQuote(next);
      })
      .catch((failure: unknown) => {
        if (check === latestCheck.current) setError(quoteErrorText(failure));
      })
      .finally(() => {
        if (check === latestCheck.current) setBusy(false);
      });
  }

  /** A new coupon makes the price on screen out of date: the quote goes and a new check is needed. */
  function changeCoupon(event: ChangeEvent<HTMLInputElement>) {
    latestCheck.current += 1;
    setCoupon(event.target.value);
    setQuote(null);
  }

  /** Pays the price that was shown. The server refuses if the final amount has moved since. */
  function subscribe(priced: BillingQuote) {
    setError('');
    setMessage('');
    setTestOrder(null);
    setBusy(true);
    ownerRequest(
      '/billing/subscribe',
      { method: 'POST', body: { couponCode: couponOf(coupon), expectedFinalPaise: priced.finalPaise } },
      subscribeResultSchema,
    )
      .then((result) => {
        if (result.kind === 'extended') {
          setQuote(null);
          setCoupon('');
          setMessage(`A free month was added. Paid until ${longDay(result.paidUntil)}.`);
          load();
          return;
        }
        return openCheckout(result.order);
      })
      .catch((failure: unknown) => {
        // The server refuses a payment whose final amount no longer matches the quote; the quote must be checked again.
        if (failure instanceof ApiError && failure.code === 'CONFLICT') {
          setQuote(null);
          setError('The price changed. Check the price again.');
          return;
        }
        setError(errorText(failure));
      })
      .finally(() => {
        setBusy(false);
      });
  }

  /** Stands in for Razorpay where providers are mocked; the server refuses this signature anywhere else. */
  function payTest(orderId: string) {
    setBusy(true);
    apiRequest(
      '/v1/webhooks/razorpay',
      { method: 'POST', body: { type: 'order.paid', orderId }, headers: { 'x-razorpay-signature': 'mock' } },
      okResponseSchema,
    )
      .then(() => {
        setTestOrder(null);
        setQuote(null);
        setCoupon('');
        setMessage('Test payment done.');
        load();
      })
      .catch((failure: unknown) => { setError(errorText(failure)); })
      .finally(() => { setBusy(false); });
  }

  if (billing === null) {
    return error === '' ? <p className="text-ink-muted">Loading</p> : <p className={errorClass} role="alert">{error}</p>;
  }

  const { plan, planPaise } = billing;
  const dueNow = renewDueNow(plan);

  return (
    <div className="max-w-2xl space-y-4">
      <h1 className={pageTitleClass}>Billing</h1>
      {error !== '' && <p className={errorClass} role="alert">{error}</p>}
      {message !== '' && <p className={statusClass} role="status">{message}</p>}
      {testOrder !== null && (
        <section className={cardClass}>
          <p className="text-ink">Test payment of {formatPaise(testOrder.amountPaise)}. No real money moves.</p>
          <button className={`mt-3 ${primaryButtonClass}`} disabled={busy} onClick={() => { payTest(testOrder.orderId); }} type="button">
            Pay now (test)
          </button>
        </section>
      )}

      <section aria-labelledby="plan-heading" className={cardClass}>
        <h2 className={headingClass} id="plan-heading">Plan</h2>
        <p className="mt-2 text-ink">{PLAN_TEXT[plan.state](plan.paidUntil)}</p>
        <p className="mt-2 text-ink">
          Monthly plan: <span className="font-mono">{formatPlanPaise(planPaise)}</span>
        </p>
        {!dueNow && (
          <button className={`mt-3 ${secondaryButtonClass} min-h-12`} onClick={() => { setPayingEarly(true); }} type="button">
            Pay early
          </button>
        )}
      </section>

      {(dueNow || payingEarly) && (
        <section aria-labelledby="price-heading" className={cardClass}>
          <h2 className={headingClass} id="price-heading">{plan.state === 'UNPAID' ? 'Pay for your plan' : 'Renew'}</h2>
          <form
            className="mt-3"
            noValidate
            onSubmit={(event: SubmitEvent<HTMLFormElement>) => {
              event.preventDefault();
              if (!busy) checkPrice();
            }}
          >
            <label className={labelClass} htmlFor="coupon">Coupon code (optional)</label>
            <input
              autoComplete="off"
              className={`${inputClass} uppercase`}
              disabled={busy}
              id="coupon"
              maxLength={40}
              onChange={changeCoupon}
              value={coupon}
            />
            <button className={`mt-3 ${secondaryButtonClass}`} disabled={busy} type="submit">
              Check price
            </button>
          </form>

          {quote !== null && (
            <div aria-label="Price" className="mt-4 space-y-2 border-t border-border pt-4">
              <p className="flex justify-between text-ink">
                <span>Monthly plan</span>
                <span className="font-mono">{formatPlanPaise(quote.planPaise)}</span>
              </p>
              {quote.discountPaise > 0 && (
                <p className="flex justify-between text-ink">
                  <span>Coupon {quote.couponCode ?? ''}</span>
                  <span className="font-mono">−{formatPaise(quote.discountPaise)}</span>
                </p>
              )}
              <p className="flex justify-between font-bold text-ink">
                <span>You pay</span>
                <span className="font-mono">{formatPlanPaise(quote.finalPaise)}</span>
              </p>

              {quote.method === 'PAY' && (
                <button className={`mt-2 ${primaryButtonClass}`} disabled={busy} onClick={() => { subscribe(quote); }} type="button">
                  Pay {formatPaise(quote.finalPaise)} with Razorpay
                </button>
              )}
              {quote.method === 'FREE' && (
                <>
                  <button className={`mt-2 ${primaryButtonClass}`} disabled={busy} onClick={() => { subscribe(quote); }} type="button">
                    Claim a free month
                  </button>
                  <p className={hintClass}>One month is added to your plan now.</p>
                </>
              )}
              {quote.method === 'NOT_ALLOWED' && (
                <p className={hintClass}>
                  A free month can be claimed when your plan has {FREE_CLAIM_MAX_DAYS_LEFT} days or less left.
                  {plan.paidUntil === null ? '' : ` Your plan is paid until ${longDay(plan.paidUntil)}.`}
                </p>
              )}
            </div>
          )}
        </section>
      )}
    </div>
  );
}
