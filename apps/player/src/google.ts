// Continue with Google: a plain link to the API, which runs the sign-in. No Google script and no Google font.
import type { ConsentLanguage } from '@phirse/shared';
import { button, el } from './dom';
import { API_BASE } from './request';

// Google refuses sign-in in these apps' browsers, so the player asks for the normal browser instead.
const IN_APP_BROWSER = /Instagram|FBAN|FBAV|Line\/|; wv\)/;
const CAFE_PATH = /^\/[a-z0-9]+(?:-[a-z0-9]+)*$/;

export function isInAppBrowser(userAgent: string): boolean {
  return IN_APP_BROWSER.test(userAgent);
}

/** Where to come back after Google: `/`, `/privacy` or `/<cafe-slug>`. Anything else is `/`. */
export function returnPath(pathname: string): string {
  if (pathname === '/' || pathname === '/privacy') return pathname;
  return CAFE_PATH.test(pathname) ? pathname : '/';
}

/** True once after Google sends the player back with `?signin=failed`. The query is removed, so a reload does not show it again. */
export function takeSignInFailed(): boolean {
  const url = new URL(location.href);
  if (url.searchParams.get('signin') !== 'failed') return false;
  url.searchParams.delete('signin');
  history.replaceState(history.state, '', url);
  return true;
}

const COPY = {
  en: {
    button: 'Continue with Google',
    inApp: 'Copy link',
    inAppHelp: 'Google does not let you sign in inside this app. Copy this link and paste it in Chrome or Safari.',
    copied: 'Link copied.',
    failed: 'Sign-in did not work. Please try again.',
  },
  hi: {
    button: 'Continue with Google',
    inApp: 'लिंक कॉपी करें',
    inAppHelp: 'इस ऐप के अंदर Google से साइन इन नहीं हो सकता। यह लिंक कॉपी करके Chrome या Safari में चिपकाएँ।',
    copied: 'लिंक कॉपी हो गया।',
    failed: 'साइन इन नहीं हो पाया। कृपया फिर से कोशिश करें।',
  },
} as const;

/** In an in-app browser: copy this page's link. If the clipboard is unavailable, the link is shown to copy by hand. */
function copyLinkBox(copy: { inApp: string; inAppHelp: string; copied: string }, failure: HTMLElement | null): HTMLElement {
  const status = el('p', { role: 'status' });
  const address = el('input', { className: 'copy-link', readOnly: true, value: location.href, hidden: true });
  const copyLink = async (): Promise<void> => {
    status.textContent = '';
    address.hidden = true;
    try {
      await navigator.clipboard.writeText(location.href);
      status.textContent = copy.copied;
    } catch {
      address.hidden = false;
    }
  };
  return el('div', {}, failure, el('p', { textContent: copy.inAppHelp }), button(copy.inApp, () => void copyLink()), status, address);
}

/** The Google button, or in an in-app browser, a copy of this page's link to open in the browser. */
export function googleSignIn(language: ConsentLanguage, failed: boolean): HTMLElement {
  const copy = COPY[language];
  const failure = failed ? el('p', { className: 'error', role: 'alert', textContent: copy.failed }) : null;
  if (isInAppBrowser(navigator.userAgent)) return copyLinkBox(copy, failure);
  const start = `${API_BASE}/v1/auth/google/start?return=${encodeURIComponent(returnPath(location.pathname))}`;
  return el(
    'div',
    {},
    failure,
    el('a', { className: 'google-button', href: start }, el('img', { src: '/google-g.svg', alt: '', width: 18, height: 18 }), copy.button),
  );
}
