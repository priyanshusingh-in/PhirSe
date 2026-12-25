import { CONSENT_TEXTS, CONSENT_VERSION, okResponseSchema, type CafePage, type ConsentLanguage } from '@phirse/shared';
import { button, el, messageOf, show } from './dom';
import { LANGUAGE_KEY } from './language';
import { googleSignIn } from './google';
import { ApiError, call } from './request';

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

const AGE_NEEDED: Record<ConsentLanguage, string> = {
  en: 'Confirm that you are 18 or older to play.',
  hi: 'खेलने के लिए पुष्टि करें कि आपकी उम्र 18 साल या उससे ज़्यादा है।',
};
const CONTINUE: Record<ConsentLanguage, string> = { en: 'Continue', hi: 'जारी रखें' };
const CONSENT_TITLE: Record<ConsentLanguage, string> = { en: 'One thing first', hi: 'पहले एक ज़रूरी बात' };


const languageToggle = (language: ConsentLanguage, redraw: (next: ConsentLanguage) => void) =>
  button(language === 'en' ? 'हिन्दी' : 'English', () => {
    const next = language === 'en' ? 'hi' : 'en';
    sessionStorage.setItem(LANGUAGE_KEY, next);
    redraw(next);
  }, 'button-link');

/** Signed in, but new to this cafe: its own consent and age, then play (spec 8.5). */
export function askConsent(root: HTMLElement, cafe: CafePage, header: () => Node, done: () => void, language: ConsentLanguage): void {
  const { rows, cafeBox, networkBox, ageBox } = consentBoxes(language, cafe.name);
  const error = el('p', { className: 'error', role: 'alert' });
  const submit = el('button', { type: 'submit', className: 'button-primary', textContent: CONTINUE[language] });

  async function send(): Promise<void> {
    error.textContent = '';
    if (!ageBox.checked) {
      error.textContent = AGE_NEEDED[language];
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
  show(root, 'consent', header(), sheet(el('h1', { textContent: CONSENT_TITLE[language] }), toggle, form));
  document.documentElement.lang = language;
}

const SIGN_IN_COPY = {
  en: { title: 'Play and win', help: 'Sign in with Google to play. We ask for your email address only.' },
  hi: { title: 'खेलें और जीतें', help: 'खेलने के लिए Google से साइन इन करें। हम सिर्फ़ आपका ईमेल पता लेते हैं।' },
} as const;

/** Signed out at a cafe: one Google button. Consent and age come after sign-in (askConsent). */
export function signIn(root: HTMLElement, header: () => Node, failed: boolean, language: ConsentLanguage): void {
  const copy = SIGN_IN_COPY[language];
  const toggle = languageToggle(language, (next) => {
    signIn(root, header, failed, next);
  });
  show(root, 'sign-in', header(), sheet(el('h1', { textContent: copy.title }), toggle, el('p', { textContent: copy.help }), googleSignIn(language, failed)));
  document.documentElement.lang = language;
}
