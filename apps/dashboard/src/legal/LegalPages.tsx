// The public pages a payment provider and a cafe owner need. They open without sign-in and while the platform is closed.
// The owner approved the wording (2026-12-26; translation added 2026-12-29). Ask them before changing what it promises.
import { publicPriceSchema } from '@phirse/shared';
import { useEffect, useState, type ReactNode } from 'react';
import { Link } from 'react-router';

import { PLAYER_ORIGIN } from '../partner/api';
import { PartnerLayout } from '../partner/PartnerLayout';
import { formatPlanPaise } from '../shared/money';
import { apiRequest } from '../shared/request';

const EMAIL = 'hello@bytefwd.tech';
const linkClass = 'font-semibold text-brand underline underline-offset-2 hover:text-brand-hover';

const mail = (
  <a className={linkClass} href={`mailto:${EMAIL}`}>
    {EMAIL}
  </a>
);

function Page({ title, children }: { title: string; children: ReactNode }) {
  return (
    <PartnerLayout>
      <article className="max-w-2xl rounded-md border border-border bg-surface p-6 [&_h2]:mt-6 [&_h2]:text-lg [&_h2]:font-bold [&_p]:mt-2 [&_ul]:mt-2 [&_ul]:list-disc [&_ul]:pl-5">
        <h1 className="text-2xl font-bold text-ink">{title}</h1>
        {children}
      </article>
    </PartnerLayout>
  );
}

export function About() {
  return (
    <Page title="About PhirSe">
      <p>PhirSe is a loyalty game for cafes, run by ByteFwd.</p>
      <p>
        A customer scans the cafe's QR code, plays a short chai pouring game and, on a win, gets a voucher to redeem at
        the counter. The cafe chooses the reward and how long the voucher stays valid.
      </p>
      <p>Cafes get a printable QR poster, voucher redemption, counts of plays and wins, and offers by email to customers who agreed to receive them.</p>
      <p>Write to us at {mail}.</p>
    </Page>
  );
}

export function Contact() {
  return (
    <Page title="Contact us">
      <p>ByteFwd Support answers for PhirSe.</p>
      <p>Email: {mail}</p>
      <p>Use the same address for payment questions, refunds, privacy requests and complaints.</p>
    </Page>
  );
}

type Price = { kind: 'loading' } | { kind: 'ready'; paise: number | null } | { kind: 'failed' };

function priceText(price: Price): string {
  if (price.kind === 'loading') return 'Loading the price';
  if (price.kind === 'failed') return 'We could not load the price. Refresh the page to try again.';
  if (price.paise === null) return 'The price is not set yet.';
  return price.paise === 0 ? 'The plan is free.' : `${formatPlanPaise(price.paise)} a month for each cafe.`;
}

export function PlanPrice() {
  const [price, setPrice] = useState<Price>({ kind: 'loading' });
  useEffect(() => {
    void apiRequest('/v1/platform/price', {}, publicPriceSchema).then(
      (body) => { setPrice({ kind: 'ready', paise: body.monthlyPaise }); },
      () => { setPrice({ kind: 'failed' }); },
    );
  }, []);

  return (
    <Page title="Pricing">
      <p className="text-lg font-bold" role="status">{priceText(price)}</p>
      <p>There is one plan. It includes the game, your QR poster, voucher redemption, counts and email offers.</p>
      <p>You pay by hand each month through Razorpay. Nothing is charged automatically.</p>
      <p>A discount code, if you have one, lowers the amount before you pay.</p>
    </Page>
  );
}

export function Terms() {
  return (
    <Page title="Terms and conditions">
      <p>These terms apply to cafes that use PhirSe. PhirSe is run by ByteFwd.</p>
      <h2>Your account</h2>
      <p>Give correct details, confirm your email, and keep your password and staff PIN private. You answer for what is done with them.</p>
      <h2>Plan and payment</h2>
      <p>
        The plan is paid by hand each month through Razorpay. Each payment adds one month. Nothing is charged
        automatically. If you do not renew, your cafe keeps working for 7 days after the paid date. After that, players
        cannot join, and vouchers already won can still be redeemed. The amount is on the <Link className={linkClass} to="/pricing">Pricing page</Link>.
      </p>
      <h2>Rewards and offers</h2>
      <p>You choose the reward and how long it stays valid. You must honour every valid voucher issued in your cafe's name.</p>
      <p>Rewards and offers must be lawful and must not mislead. Send offers only through PhirSe, to the customers who agreed to receive them.</p>
      <h2>Stopping and suspension</h2>
      <p>You can stop by not renewing. We may suspend a cafe that breaks these terms or misuses PhirSe.</p>
      <h2>Service</h2>
      <p>We work to keep PhirSe running but cannot promise that it will never be interrupted.</p>
      <h2>Changes and law</h2>
      <p>We may change these terms and will publish the new text on this page. The laws of India apply.</p>
      <p>Questions: {mail}.</p>
    </Page>
  );
}

export function Refunds() {
  return (
    <Page title="Refunds and cancellation">
      <h2>Cancelling</h2>
      <p>Nothing is charged automatically, so there is nothing to cancel. To stop, do not renew.</p>
      <h2>Refunds</h2>
      <p>A paid month is not refunded.</p>
      <p>If you are charged twice, or charged a wrong amount, we refund the extra in full to the way you paid. Banks usually take 5 to 7 working days.</p>
      <p>If money leaves your account but your plan is not extended, we extend the plan or refund the payment.</p>
      <p>To ask for a refund, write to {mail} with your cafe name and the payment date.</p>
    </Page>
  );
}

export function Privacy() {
  return (
    <Page title="Privacy for cafes">
      <p>This page covers cafe owners. Customers who play have <a className={linkClass} href={`${PLAYER_ORIGIN}/privacy`}>their own notice</a>.</p>
      <h2>What we keep</h2>
      <ul>
        <li>Your email address, cafe name, and the area, address, colour and photo you add.</li>
        <li>Your password and staff PIN, only in a scrambled form that cannot be read back.</li>
        <li>Your game settings, rewards and the offers you write.</li>
        <li>Payment records: order numbers, amounts and dates. We do not see or keep your card or UPI details.</li>
      </ul>
      <p>One cookie keeps you signed in for up to 7 days. We use your IP address to slow down repeated sign-in attempts.</p>
      <h2>Who else handles it</h2>
      <ul>
        <li>Cloudflare runs the website and stores photos.</li>
        <li>Neon hosts our database in Singapore.</li>
        <li>Resend delivers our emails.</li>
        <li>Razorpay takes payments.</li>
        <li>Sarvam gets your offer text only when you ask it to improve or translate it, and your cafe name only when you ask it to improve it.</li>
      </ul>
      <p>If your cafe is listed in the directory, players can see its name, photo, address and reward.</p>
      <h2>Your choices</h2>
      <p>To correct or delete your data, or to complain, write to ByteFwd Support at {mail}.</p>
    </Page>
  );
}
