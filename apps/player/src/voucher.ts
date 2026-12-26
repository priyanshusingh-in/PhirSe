// Loaded only when there is a voucher to show, so the QR library stays out of the first download.
import { redeemLink, voucherSchema, type Voucher } from '@phirse/shared';
import { renderSVG } from 'uqr';
import { button, el, longDate, messageOf, show } from './dom';
import { chosenLanguage } from './language';
import { call } from './request';

const DASHBOARD_ORIGIN = import.meta.env.VITE_DASHBOARD_ORIGIN ?? 'http://localhost:5174';
const LIVE_SECONDS = 300;
const POLL_MS = 3000;
const IST_MS = 5.5 * 60 * 60 * 1000;
let timer: number | undefined;

const EN = {
  redeemed: 'Redeemed. Enjoy!',
  expired: 'This voucher has expired.',
  done: 'Done',
  back: 'Back',
  qrLabel: 'Voucher QR code',
  pinLabel: 'Staff PIN',
  staffEnters: 'Staff will enter your code.',
  redeem: 'Redeem',
  share: 'Share your win',
  shareFailed: 'Could not share. Try again.',
  live: (time: string) => `Live ${time}`,
  timerEnded: 'Timer ended. The voucher is still valid.',
  showAt: (cafe: string) => `Show this at the ${cafe} counter.`,
  validUntil: (date: string) => `Valid until ${date}.`,
};

const COPY: Record<'en' | 'hi', typeof EN> = {
  en: EN,
  hi: {
    redeemed: 'रिडीम हो गया। मज़े करें!',
    expired: 'यह वाउचर खत्म हो चुका है।',
    done: 'हो गया',
    back: 'वापस',
    qrLabel: 'वाउचर का QR कोड',
    pinLabel: 'स्टाफ़ PIN',
    staffEnters: 'स्टाफ़ आपका कोड डालेगा।',
    redeem: 'रिडीम करें',
    share: 'अपनी जीत साझा करें',
    shareFailed: 'शेयर नहीं हो पाया। फिर से कोशिश करें।',
    live: (time) => `लाइव ${time}`,
    timerEnded: 'टाइमर खत्म हुआ। वाउचर अब भी मान्य है।',
    showAt: (cafe) => `${cafe} के काउंटर पर यह दिखाएँ।`,
    validUntil: (date) => `${date} तक मान्य।`,
  },
};

/** The India calendar day of a time, as YYYY-MM-DD. */
const indiaDate = (iso: string): string => new Date(Date.parse(iso) + IST_MS).toISOString().slice(0, 10);

/**
 * The reward, its QR and code, a countdown that shows the screen is live, and the staff PIN.
 * `back` leaves a voucher that can still be used; `done` leaves one that cannot.
 */
export function showVoucher(root: HTMLElement, voucher: Voucher, header: () => Node, back: () => void, done = back): void {
  window.clearInterval(timer);
  const language = chosenLanguage(voucher.cafeLanguage);
  const copy = COPY[language];
  // `show` resets the language to English, so this screen sets the player's language after drawing.
  const screen = (name: string, head: Node, ...children: (Node | string)[]): void => {
    show(root, name, head, ...children);
    document.documentElement.lang = language;
  };
  const title = el('h1', { textContent: voucher.rewardTitle });
  if (voucher.status !== 'ACTIVE' && voucher.status !== 'PIN_LOCKED') {
    const text = voucher.status === 'REDEEMED' ? copy.redeemed : copy.expired;
    screen(voucher.status.toLowerCase(), header(), title, el('p', { role: 'status', textContent: text }), button(copy.done, done));
    return;
  }

  const qr = el('div', { className: 'qr', role: 'img', ariaLabel: copy.qrLabel });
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
    el('label', { htmlFor: 'pin', textContent: copy.pinLabel }),
    pin,
    el('button', { type: 'submit', className: 'button-primary', textContent: copy.redeem }),
  );

  async function redeem(): Promise<void> {
    error.textContent = '';
    try {
      const next = await call(`/v1/play/vouchers/${voucher.id}/redeem-pin`, voucherSchema, { pin: pin.value });
      showVoucher(root, next, header, back, done);
    } catch (failure) {
      error.textContent = messageOf(failure);
      pin.value = '';
    }
  }

  /** The story card holds the cafe name and the words only: no code, no reward, no QR, no PIN. */
  const share = button(copy.share, () => void shareCard(), 'button-secondary');
  async function shareCard(): Promise<void> {
    error.textContent = '';
    share.disabled = true;
    try {
      const { shareWin } = await import('./share-card');
      await shareWin(voucher.cafeName, language);
    } catch {
      error.textContent = copy.shareFailed;
    }
    share.disabled = false;
  }

  const openedAt = Date.now();
  let polledAt = openedAt;
  const tick = () => {
    const left = LIVE_SECONDS - Math.floor((Date.now() - openedAt) / 1000);
    clock.textContent =
      left > 0 ? copy.live(`${String(Math.floor(left / 60))}:${String(left % 60).padStart(2, '0')}`) : copy.timerEnded;
    if (Date.now() - polledAt < POLL_MS || document.hidden) return;
    polledAt = Date.now();
    void call(`/v1/play/vouchers/${voucher.id}/status`, voucherSchema).then(
      (next) => {
        if (next.status !== voucher.status && clock.isConnected) showVoucher(root, next, header, back, done);
      },
      () => undefined,
    );
  };

  // Drifting cafe name: a still picture of this screen looks different from the live one.
  const watermark = el('p', { className: 'watermark', ariaHidden: 'true' }, el('span', { textContent: `${voucher.cafeName} · `.repeat(8) }));

  // The stub (code) and the redeem half are white panels; the tear line between them carries the notches.
  screen(
    'voucher',
    header(),
    el(
      'section',
      { className: 'voucher-top' },
      title,
      el('p', { textContent: copy.showAt(voucher.cafeName) }),
      el('p', { textContent: copy.validUntil(longDate(indiaDate(voucher.expiresAt), language === 'hi' ? 'hi-IN' : 'en-IN')) }),
      qr,
      el('p', { className: 'voucher-code', textContent: voucher.code }),
      clock,
      watermark,
    ),
    el('hr', { className: 'tear' }),
    el('section', { className: 'voucher-bottom' }, ...(voucher.staffPinSet ? [form, error] : [el('p', { textContent: copy.staffEnters })]), share),
    button(copy.back, back, 'button-link'),
  );
  tick();
  timer = window.setInterval(() => {
    if (clock.isConnected) tick();
    else window.clearInterval(timer);
  }, 500);
}
