// Loaded only when there is a voucher to show, so the QR library stays out of the first download.
import { redeemLink, voucherSchema, type Voucher } from '@phirse/shared';
import { renderSVG } from 'uqr';
import { button, el, messageOf, show } from './dom';
import { call } from './request';

const DASHBOARD_ORIGIN = import.meta.env.VITE_DASHBOARD_ORIGIN ?? 'https://app.phirse.in';
const LIVE_SECONDS = 300;
const POLL_MS = 3000;
let timer: number | undefined;

/** The reward, its QR and code, a countdown that shows the screen is live, and the staff PIN. */
export function showVoucher(root: HTMLElement, voucher: Voucher, header: () => Node, back: () => void): void {
  window.clearInterval(timer);
  const title = el('h1', { textContent: voucher.rewardTitle });
  if (voucher.status !== 'ACTIVE' && voucher.status !== 'PIN_LOCKED') {
    const text = voucher.status === 'REDEEMED' ? 'Redeemed. Enjoy!' : 'This voucher has expired.';
    show(root, voucher.status.toLowerCase(), header(), title, el('p', { role: 'status', textContent: text }), button('Done', back));
    return;
  }

  const qr = el('div', { className: 'qr', role: 'img', ariaLabel: 'Voucher QR code' });
  // The SVG is built by the library from our own origin and the server's code.
  qr.innerHTML = renderSVG(redeemLink(DASHBOARD_ORIGIN, voucher.code), { border: 4 });
  const clock = el('p', { className: 'countdown' });
  const error = el('p', { className: 'error', role: 'alert' });
  const pin = el('input', { id: 'pin', type: 'password', inputMode: 'numeric', maxLength: 4, autocomplete: 'off' });
  const form = el(
    'form',
    {
      onsubmit: (event) => {
        event.preventDefault();
        void redeem();
      },
    },
    el('label', { htmlFor: 'pin', textContent: 'Staff PIN' }),
    pin,
    el('button', { type: 'submit', className: 'button-primary', textContent: 'Redeem' }),
  );

  async function redeem(): Promise<void> {
    error.textContent = '';
    try {
      const next = await call(`/v1/play/vouchers/${voucher.id}/redeem-pin`, voucherSchema, { pin: pin.value });
      showVoucher(root, next, header, back);
    } catch (failure) {
      error.textContent = messageOf(failure);
      pin.value = '';
    }
  }

  const openedAt = Date.now();
  let polledAt = openedAt;
  const tick = () => {
    const left = LIVE_SECONDS - Math.floor((Date.now() - openedAt) / 1000);
    clock.textContent =
      left > 0
        ? `Live ${String(Math.floor(left / 60))}:${String(left % 60).padStart(2, '0')}`
        : 'Timer ended. The voucher is still valid today.';
    if (Date.now() - polledAt < POLL_MS || document.hidden) return;
    polledAt = Date.now();
    void call(`/v1/play/vouchers/${voucher.id}/status`, voucherSchema).then(
      (next) => {
        if (next.status !== voucher.status && clock.isConnected) showVoucher(root, next, header, back);
      },
      () => undefined,
    );
  };

  // Drifting cafe name: a still picture of this screen looks different from the live one.
  const watermark = el('p', { className: 'watermark', ariaHidden: 'true' }, el('span', { textContent: `${voucher.cafeName} · `.repeat(8) }));

  show(
    root,
    'voucher',
    header(),
    title,
    el('p', { textContent: `Show this at the ${voucher.cafeName} counter today.` }),
    qr,
    el('p', { className: 'voucher-code', textContent: voucher.code }),
    clock,
    watermark,
    form,
    error,
    button('Back', back, 'button-link'),
  );
  tick();
  timer = window.setInterval(() => {
    if (clock.isConnected) tick();
    else window.clearInterval(timer);
  }, 500);
}
