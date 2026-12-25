import {
  CONSENT_TEXTS,
  CONSENT_VERSION,
  OTP_LIFETIME_SECONDS,
  okResponseSchema,
  otpCodeSchema,
  phoneSchema,
  type CafePage,
  type ConsentLanguage,
} from '@phirse/shared';
import { button, el, messageOf, show } from './dom';
import { ApiError, call } from './request';

interface Pending {
  slug: string;
  phone: string;
  cafeMarketing: boolean;
  networkMarketing: boolean;
  sentAt: number;
}

// The code step survives a reload: the customer leaves the page to open WhatsApp.
const KEY = 'phirse.otp';

function pendingFor(slug: string): Pending | null {
  try {
    const value = JSON.parse(sessionStorage.getItem(KEY) ?? 'null') as Pending | null;
    return value?.slug === slug && Date.now() - value.sentAt < OTP_LIFETIME_SECONDS * 1000 ? value : null;
  } catch {
    return null;
  }
}

function sheet(...children: Node[]): HTMLElement {
  const steam = el('div', { className: 'backdrop', ariaHidden: 'true' }, el('span'), el('span'), el('span'));
  return el('div', {}, steam, el('section', { className: 'sheet' }, ...children));
}

/** The two marketing boxes, unticked, and the age line. */
function consentBoxes(language: ConsentLanguage, cafeName: string) {
  const texts = CONSENT_TEXTS[language];
  const box = () => el('input', { type: 'checkbox' });
  const [cafeBox, networkBox, ageBox] = [box(), box(), box()];
  const row = (input: HTMLInputElement, text: string) => el('label', { className: 'consent' }, input, el('span', {}, text));
  // A new tab, so that what was typed stays.
  const notice = el('p', {}, el('a', { href: '/privacy', target: '_blank', textContent: texts.privacyLink }));
  const rows = [row(cafeBox, texts.cafe(cafeName)), row(networkBox, texts.network), row(ageBox, texts.age), notice];
  return { rows, cafeBox, networkBox, ageBox };
}

const AGE_NEEDED = 'Confirm that you are 18 or older to play.';

const languageToggle = (language: ConsentLanguage, redraw: (next: ConsentLanguage) => void) =>
  button(language === 'en' ? 'हिन्दी' : 'English', () => {
    redraw(language === 'en' ? 'hi' : 'en');
  }, 'button-link');

/** Signed in already, but new to this cafe: its own consent, no second code (spec 8.5). */
export function askConsent(root: HTMLElement, cafe: CafePage, header: () => Node, done: () => void, language: ConsentLanguage = 'en'): void {
  const { rows, cafeBox, networkBox, ageBox } = consentBoxes(language, cafe.name);
  const error = el('p', { className: 'error', role: 'alert' });
  const submit = el('button', { type: 'submit', className: 'button-primary', textContent: 'Continue' });

  async function send(): Promise<void> {
    error.textContent = '';
    if (!ageBox.checked) {
      error.textContent = AGE_NEEDED;
      return;
    }
    submit.disabled = true;
    try {
      await call(`/v1/play/tenants/${encodeURIComponent(cafe.slug)}/consent`, okResponseSchema, {
        cafeMarketing: cafeBox.checked,
        networkMarketing: networkBox.checked,
        ageConfirmed: true,
        textVersion: CONSENT_VERSION,
      });
    } catch (failure) {
      // The session ended meanwhile: reloading brings up the sign-in.
      if (failure instanceof ApiError && failure.code === 'UNAUTHENTICATED') {
        done();
        return;
      }
      error.textContent = messageOf(failure);
      submit.disabled = false;
      return;
    }
    done();
  }

  const form = el(
    'form',
    {
      onsubmit: (event) => {
        event.preventDefault();
        void send();
      },
    },
    ...rows,
    error,
    submit,
  );
  const toggle = languageToggle(language, (next) => {
    askConsent(root, cafe, header, done, next);
  });
  show(root, 'consent', header(), sheet(el('h1', { textContent: 'One thing first' }), toggle, form));
}

/** Phone, the two consent boxes, then the 4-digit code (spec 5.1, 5.4). */
export function signIn(root: HTMLElement, cafe: CafePage, header: () => Node, done: () => void): void {
  const pending = pendingFor(cafe.slug);
  if (pending) codeStep(pending);
  else phoneStep('en');

  function phoneStep(language: ConsentLanguage, typed = ''): void {
    const phone = el('input', { id: 'phone', type: 'tel', inputMode: 'numeric', maxLength: 10, autocomplete: 'tel-national', value: typed });
    const { rows, cafeBox, networkBox, ageBox } = consentBoxes(language, cafe.name);
    const error = el('p', { className: 'error', role: 'alert' });
    const submit = el('button', { type: 'submit', className: 'button-primary', textContent: 'Send code on WhatsApp' });
    const toggle = languageToggle(language, (next) => {
      phoneStep(next, phone.value);
    });
    const form = el(
      'form',
      {
        noValidate: true,
        onsubmit: (event) => {
          event.preventDefault();
          void send();
        },
      },
      el('label', { htmlFor: 'phone', textContent: 'Mobile number (+91)' }),
      phone,
      ...rows,
      error,
      submit,
    );

    async function send(): Promise<void> {
      error.textContent = '';
      if (!phoneSchema.safeParse(phone.value).success) {
        error.textContent = 'Enter your 10-digit mobile number.';
        return;
      }
      if (!ageBox.checked) {
        error.textContent = AGE_NEEDED;
        return;
      }
      submit.disabled = true;
      try {
        // Only the mock check exists so far; the Turnstile widget comes with the live adapter.
        await call('/v1/play/auth/send-otp', okResponseSchema, { slug: cafe.slug, phone: phone.value, turnstileToken: 'mock' });
      } catch (failure) {
        error.textContent = messageOf(failure);
        submit.disabled = false;
        return;
      }
      const next = {
        slug: cafe.slug,
        phone: phone.value,
        cafeMarketing: cafeBox.checked,
        networkMarketing: networkBox.checked,
        sentAt: Date.now(),
      };
      sessionStorage.setItem(KEY, JSON.stringify(next));
      codeStep(next);
    }

    show(root, 'sign-in', header(), sheet(el('h1', { textContent: 'Play and win' }), toggle, form));
  }

  function codeStep(state: Pending): void {
    let busy = false;
    const input = el('input', { id: 'code', className: 'code-input', inputMode: 'numeric', autocomplete: 'one-time-code' });
    const error = el('p', { className: 'error', role: 'alert' });
    const submitWhenFull = (text: string) => {
      // A pasted WhatsApp message works too: take its 4-digit run.
      const code = /(?<!\d)\d{4}(?!\d)/.exec(text)?.[0] ?? text.replace(/\D/g, '').slice(0, 4);
      input.value = code;
      if (otpCodeSchema.safeParse(code).success) void verify(code);
    };
    input.oninput = () => {
      submitWhenFull(input.value);
    };

    async function verify(code: string): Promise<void> {
      if (busy) return;
      busy = true;
      error.textContent = '';
      try {
        await call('/v1/play/auth/verify-otp', okResponseSchema, {
          slug: state.slug,
          phone: state.phone,
          code,
          consent: {
            cafeMarketing: state.cafeMarketing,
            networkMarketing: state.networkMarketing,
            ageConfirmed: true,
            textVersion: CONSENT_VERSION,
          },
        });
      } catch (failure) {
        error.textContent = messageOf(failure);
        input.value = '';
        busy = false;
        return;
      }
      sessionStorage.removeItem(KEY);
      done();
    }

    const clipboard = 'clipboard' in navigator && 'readText' in navigator.clipboard;
    show(
      root,
      'code',
      header(),
      sheet(
        el('h1', { textContent: 'Enter your code' }),
        el('p', { textContent: `We sent a 4-digit code on WhatsApp to +91 ${state.phone}.` }),
        el('label', { htmlFor: 'code', textContent: 'Code' }),
        input,
        ...(clipboard
          ? [
              button('Paste code', () => {
                void navigator.clipboard.readText().then(submitWhenFull, () => {
                  input.focus();
                });
              }, 'button-link'),
            ]
          : []),
        error,
        button('Use another number', () => {
          sessionStorage.removeItem(KEY);
          phoneStep('en');
        }, 'button-link'),
      ),
    );
    input.focus();
  }
}
