import { useCallback, useEffect, useState, type SubmitEvent } from 'react';
import {
  TOPUP_MAX_PAISE,
  TOPUP_MIN_PAISE,
  billingSummarySchema,
  okResponseSchema,
  ownerCafeSchema,
  paymentOrderSchema,
  type BillingSummary,
  type LedgerEntryType,
  type PaymentOrder,
  type PlanTier,
} from '@phirse/shared';

import { formatPaise, rupeesToPaise } from '../shared/money';
import { apiRequest } from '../shared/request';
import {
  cardClass,
  errorClass,
  headingClass,
  hintClass,
  inputClass,
  labelClass,
  pageTitleClass,
  primaryButtonClass,
  statusClass,
} from '../shared/ui';
import { errorText, ownerRequest, useOwner } from './api';

const ENTRY_LABELS: Record<LedgerEntryType, string> = {
  CREDIT_TOPUP: 'Money added',
  DEBIT_OTP_OVERAGE: 'Extra login code',
  DEBIT_CAMPAIGN_HOLD: 'Campaign',
  REFUND_FAILED_DELIVERY: 'Refund, message not delivered',
  ADMIN_ADJUSTMENT: 'Adjustment by PhirSe',
};

const PLAN_NAMES: Record<PlanTier, string> = { BASE: 'Base', PRO: 'Pro' };

/** How long after the payment window closes to look for Razorpay's confirmation. */
const CONFIRM_CHECKS_MS = [2000, 5000, 10_000, 20_000];

interface RazorpayWindow {
  Razorpay?: new (options: Record<string, unknown>) => { open: () => void };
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
  const [rupees, setRupees] = useState('500');
  const [testOrder, setTestOrder] = useState<PaymentOrder | null>(null);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const load = useCallback(() => {
    ownerRequest('/billing', {}, billingSummarySchema)
      .then((next) => {
        setError('');
        setBilling(next);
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
    new Razorpay({
      key: order.keyId,
      order_id: order.orderId,
      amount: order.amountPaise,
      currency: 'INR',
      name: 'PhirSe',
      // Only Razorpay's signed message to the server counts as payment; this just looks for it.
      handler: () => {
        setMessage('Payment sent. It shows here once Razorpay confirms it.');
        for (const wait of CONFIRM_CHECKS_MS) window.setTimeout(load, wait);
      },
    }).open();
  }

  function pay(path: 'topup' | 'subscribe', body: unknown) {
    setError('');
    setMessage('');
    // An unpaid test order must not stay on screen beside a new one.
    setTestOrder(null);
    setBusy(true);
    ownerRequest(`/billing/${path}`, { method: 'POST', body }, paymentOrderSchema)
      .then(openCheckout)
      .catch((failure: unknown) => { setError(errorText(failure)); })
      .finally(() => { setBusy(false); });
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
        setMessage('Test payment done.');
        load();
      })
      .catch((failure: unknown) => { setError(errorText(failure)); })
      .finally(() => { setBusy(false); });
  }

  function topUp(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    const amountPaise = rupeesToPaise(rupees);
    if (amountPaise === null || amountPaise % 100 !== 0 || amountPaise < TOPUP_MIN_PAISE || amountPaise > TOPUP_MAX_PAISE) {
      setError('Add from ₹100 to ₹1,00,000, in whole rupees.');
      return;
    }
    pay('topup', { amountPaise });
  }

  if (billing === null) {
    return error === '' ? <p className="text-ink-muted">Loading</p> : <p className={errorClass} role="alert">{error}</p>;
  }

  const { plan, prices, otp, walletBalancePaise } = billing;
  const outOfCodes = otp.used >= otp.quota && walletBalancePaise < prices.otpOveragePaise;
  const planText = {
    UNPAID: 'Not paid yet. Players cannot play until you pay.',
    PAID: `${PLAN_NAMES[plan.tier]} plan, paid until ${plan.paidUntil ?? ''}.`,
    GRACE: `${PLAN_NAMES[plan.tier]} plan ended on ${plan.paidUntil ?? ''}. Pay within 7 days to keep your games open.`,
    LAPSED: 'Your plan has lapsed. Games are closed until you pay.',
  }[plan.state];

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

      <section className={cardClass}>
        <h2 className={headingClass}>Plan</h2>
        <p className="mt-2 text-ink">{planText}</p>
        <div className="mt-4 flex flex-wrap gap-2">
          {(['BASE', 'PRO'] as const).map((tier) => (
            <button className={primaryButtonClass} disabled={busy} key={tier} onClick={() => { pay('subscribe', { tier }); }} type="button">
              Pay {formatPaise(tier === 'PRO' ? prices.proPlanPaise : prices.basePlanPaise)} for a month of {PLAN_NAMES[tier]}
            </button>
          ))}
        </div>
        <p className={hintClass}>
          Paying for the same plan adds a month. Changing plan starts a new month today, and unused days are not carried over.
        </p>
      </section>

      <section className={cardClass}>
        <h2 className={headingClass}>Login codes this month</h2>
        <p className="mt-2 text-ink">{otp.used} of {otp.quota} used</p>
        <progress aria-label="Login codes used" className="mt-2 w-full accent-brand" max={otp.quota} value={Math.min(otp.used, otp.quota)} />
        <p className={hintClass}>
          After {otp.quota}, each code costs {formatPaise(prices.otpOveragePaise)} from your wallet.
          {otp.overageChargedPaise > 0 && ` Charged this month: ${formatPaise(otp.overageChargedPaise)}.`}
        </p>
        {outOfCodes && (
          <p className={errorClass} role="alert">New players cannot sign in. Add money to your wallet.</p>
        )}
      </section>

      <section className={cardClass}>
        <h2 className={headingClass}>Wallet: {formatPaise(walletBalancePaise)}</h2>
        <form className="mt-3 flex flex-wrap items-end gap-2" noValidate onSubmit={topUp}>
          <div>
            <label className={labelClass} htmlFor="amount">Add money, in rupees</label>
            <input className={inputClass} id="amount" inputMode="numeric" onChange={(event) => { setRupees(event.target.value); }} value={rupees} />
          </div>
          <button className={primaryButtonClass} disabled={busy} type="submit">Add money</button>
        </form>
        {billing.ledger.length > 0 && (
          <table className="mt-4 w-full text-left text-sm">
            <thead>
              <tr className="text-ink-muted"><th className="py-1">Date</th><th>What</th><th className="text-right">Amount</th><th className="text-right">Balance</th></tr>
            </thead>
            <tbody>
              {billing.ledger.map((entry) => (
                <tr className="border-t border-border" key={entry.id}>
                  <td className="py-1">{new Date(entry.createdAt).toLocaleDateString('en-IN')}</td>
                  <td>{ENTRY_LABELS[entry.entryType]}</td>
                  <td className="text-right font-mono">{entry.amountPaise < 0 ? '−' : '+'}{formatPaise(Math.abs(entry.amountPaise))}</td>
                  <td className="text-right font-mono">{formatPaise(entry.balanceAfterPaise)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>
    </div>
  );
}
