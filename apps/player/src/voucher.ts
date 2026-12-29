// Loaded only when there is a voucher to show, so the QR library stays out of the first download.
import { FLAVOUR_LINES, redeemLink, voucherSchema, type Voucher } from '@phirse/shared';
import { renderSVG } from 'uqr';
import type { SharedCafe } from './share-card';
import { button, el, longDate, messageOf, show } from './dom';
import { call } from './request';

const DASHBOARD_ORIGIN = import.meta.env.VITE_DASHBOARD_ORIGIN ?? 'http://localhost:5174';
const POLL_MS = 3000;
const IST_MS = 5.5 * 60 * 60 * 1000;
let timer: number | undefined;

const COPY = {
  redeemed: 'Redeemed. Enjoy!',
  expired: 'This voucher has expired.',
  done: 'Done',
  back: 'Back',
  qrLabel: 'Voucher QR code',
  pinLabel: 'Staff PIN',
  staffEnters: 'Staff will enter your code.',
  staffPin: 'Staff: enter PIN',
  redeem: 'Redeem',
  share: 'Share your win',
  shareFailed: 'Could not share. Try again.',
  showAt: (cafe: string) => `Show this at the ${cafe} counter.`,
  validUntil: (date: string) => `Valid until ${date}.`,
};

/** The India calendar day of a time, as YYYY-MM-DD. */
const indiaDate = (iso: string): string => new Date(Date.parse(iso) + IST_MS).toISOString().slice(0, 10);

/**
 * The reward, its QR and code, one date, and the staff PIN behind a tap. The drifting cafe name shows the screen is live.
 * `back` leaves a voucher that can still be used; `done` leaves one that cannot.
 */
export function showVoucher(
  root: HTMLElement,
  voucher: Voucher,
  cafe: Omit<SharedCafe, 'name'>,
  header: () => Node,
  back: () => void,
  done = back,
): void {
  window.clearInterval(timer);
  const title = el('h1', { textContent: voucher.rewardTitle });
  if (voucher.status !== 'ACTIVE' && voucher.status !== 'PIN_LOCKED') {
    const text = voucher.status === 'REDEEMED' ? COPY.redeemed : COPY.expired;
    show(root, voucher.status.toLowerCase(), header(), title, el('p', { role: 'status', textContent: text }), button(COPY.done, done));
    return;
  }

  const qr = el('div', { className: 'qr', role: 'img', ariaLabel: COPY.qrLabel });
  // The SVG is built by the library from our own origin and the server's code.
  qr.innerHTML = renderSVG(redeemLink(DASHBOARD_ORIGIN, voucher.code), { border: 4 });
  const error = el('p', { className: 'error', role: 'alert' });
  // The fourth digit sends it: staff type on the customer's phone and hand it straight back.
  const pin = el('input', {
    id: 'pin',
    type: 'password',
    inputMode: 'numeric',
    maxLength: 4,
    autocomplete: 'off',
    oninput: () => {
      if (pin.value.length === 4) form.requestSubmit();
    },
  });
  const form = el(
    'form',
    {
      onsubmit: (event) => {
        event.preventDefault();
        void redeem();
      },
    },
    el('label', { htmlFor: 'pin', textContent: COPY.pinLabel }),
    pin,
    el('button', { type: 'submit', className: 'button-primary', textContent: COPY.redeem }),
  );

  let redeeming = false;
  async function redeem(): Promise<void> {
    // One attempt at a time: a second one would count against the wrong-PIN limit.
    if (redeeming) return;
    redeeming = true;
    error.textContent = '';
    try {
      const next = await call(`/v1/play/vouchers/${voucher.id}/redeem-pin`, voucherSchema, { pin: pin.value });
      showVoucher(root, next, cafe, header, back, done);
    } catch (failure) {
      error.textContent = messageOf(failure);
      pin.value = '';
      redeeming = false;
    }
  }

  /** The story card holds the cafe and its page only: no code, no reward, no QR, no PIN. */
  const share = button(COPY.share, () => void shareCard(), 'button-secondary');
  async function shareCard(): Promise<void> {
    error.textContent = '';
    share.disabled = true;
    try {
      const { shareWin } = await import('./share-card');
      await shareWin({ name: voucher.cafeName, ...cafe });
    } catch {
      error.textContent = COPY.shareFailed;
    }
    share.disabled = false;
  }

  /** Staff may redeem at the counter's own screen: ask, so this one notices. */
  const poll = () => {
    if (document.hidden) return;
    void call(`/v1/play/vouchers/${voucher.id}/status`, voucherSchema).then(
      (next) => {
        if (next.status !== voucher.status && qr.isConnected) showVoucher(root, next, cafe, header, back, done);
      },
      () => undefined,
    );
  };

  // The drifting cafe name moves only on the live screen, which a screenshot cannot COPY.
  const watermark = el('p', { className: 'watermark', ariaHidden: 'true' }, el('span', { textContent: `${voucher.cafeName}\u2003`.repeat(12) }));
  const redeemHere = voucher.staffPinSet
    ? el(
        'details',
        { open: voucher.status === 'PIN_LOCKED' },
        el('summary', {
          textContent: COPY.staffPin,
          // Opened and focused inside the tap itself: iOS shows the number pad only then.
          onclick: (event) => {
            if (!(redeemHere instanceof HTMLDetailsElement) || redeemHere.open) return;
            event.preventDefault();
            redeemHere.open = true;
            pin.focus();
          },
        }),
        form,
        error,
      )
    : el('p', { textContent: COPY.staffEnters });
  // `error` also reports a failed share, so it is on screen when there is no PIN form.

  // The stub (code) and the redeem half are white panels; the tear line between them carries the notches.
  show(
    root,
    'voucher',
    header(),
    el(
      'section',
      { className: 'voucher-top' },
      FLAVOUR_LINES[voucher.cafeFlavour].won === '' ? null : el('p', { className: 'kicker', textContent: FLAVOUR_LINES[voucher.cafeFlavour].won }),
      title,
      el('p', { textContent: COPY.showAt(voucher.cafeName) }),
      el('p', { textContent: COPY.validUntil(longDate(indiaDate(voucher.expiresAt))) }),
      qr,
      el('p', { className: 'voucher-code', textContent: voucher.code }),
      watermark,
    ),
    el('hr', { className: 'tear' }),
    el('section', { className: 'voucher-bottom' }, redeemHere, ...(voucher.staffPinSet ? [share] : [share, error])),
    el('img', { className: 'chotu cheer', src: '/art/chotu-celebrate.webp', alt: '' }),
    button(COPY.back, back, 'button-link'),
  );
  timer = window.setInterval(() => {
    if (qr.isConnected) poll();
    else window.clearInterval(timer);
  }, POLL_MS);
}
