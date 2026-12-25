import { afterEach, describe, expect, it, vi } from 'vitest';
import { googleSignIn, isInAppBrowser, returnPath, takeSignInFailed } from './google';

const CHROME_ANDROID = 'Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Mobile Safari/537.36';
const IPHONE_SAFARI = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1';

function setPath(url: string): void {
  history.replaceState(null, '', url);
}

function setUserAgent(value: string): void {
  vi.spyOn(Navigator.prototype, 'userAgent', 'get').mockReturnValue(value);
}

function setClipboard(value: unknown): void {
  Object.defineProperty(navigator, 'clipboard', { value, configurable: true });
}

afterEach(() => {
  vi.restoreAllMocks();
  setClipboard(undefined);
  setPath('/');
});

describe('isInAppBrowser', () => {
  it.each([
    ['Instagram', `${IPHONE_SAFARI} Instagram 310.0.0.0`],
    ['Facebook (FBAN)', 'Mozilla/5.0 [FBAN/FBIOS;FBDV/iPhone]'],
    ['Facebook (FBAV)', 'Mozilla/5.0 [FBAN/MessengerForiOS;FBAV/450.0]'],
    ['LINE', 'Mozilla/5.0 (Linux; Android 14) Line/14.0.0'],
    ['Android WebView', 'Mozilla/5.0 (Linux; Android 14; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/130.0 Mobile Safari/537.36'],
  ])('is true for %s', (_name, userAgent) => {
    expect(isInAppBrowser(userAgent)).toBe(true);
  });

  it.each([
    ['Chrome on Android', CHROME_ANDROID],
    ['Safari on iPhone', IPHONE_SAFARI],
  ])('is false for %s', (_name, userAgent) => {
    expect(isInAppBrowser(userAgent)).toBe(false);
  });
});

describe('returnPath', () => {
  it.each([
    ['/', '/'],
    ['/privacy', '/privacy'],
    ['/cafe-1', '/cafe-1'],
    ['/chai-point', '/chai-point'],
  ])('keeps %s', (pathname, expected) => {
    expect(returnPath(pathname)).toBe(expected);
  });

  it.each(['//x', '/\\x', '/%2F%2Fx', '/%2fx', '/x/y', '/Cafe', '/cafe-', '/cafe--1', 'https://evil.example', '/v1/auth/session'])(
    'falls back to / for %s',
    (pathname) => {
      expect(returnPath(pathname)).toBe('/');
    },
  );
});

describe('takeSignInFailed', () => {
  it('reports the failure once and removes the query, keeping the hash', () => {
    setPath('/cafe-1?signin=failed#token');

    expect(takeSignInFailed()).toBe(true);
    expect(location.search).toBe('');
    expect(location.hash).toBe('#token');
    expect(takeSignInFailed()).toBe(false);
  });

  it('is false without the query', () => {
    setPath('/cafe-1?signin=other');

    expect(takeSignInFailed()).toBe(false);
    expect(location.search).toBe('?signin=other');
  });
});

describe('googleSignIn', () => {
  it('links to the Google start route with the page to return to', () => {
    setPath('/cafe-1');
    setUserAgent(CHROME_ANDROID);

    const link = googleSignIn('en', false).querySelector('a');
    expect(link?.textContent).toBe('Continue with Google');
    expect(link?.getAttribute('href')).toBe('/v1/auth/google/start?return=%2Fcafe-1');
    expect(link?.querySelector('img')?.getAttribute('src')).toBe('/google-g.svg');
  });

  it('returns to / for a path that is not allowed', () => {
    setPath('/%2F%2Fevil');
    setUserAgent(CHROME_ANDROID);

    expect(googleSignIn('en', false).querySelector('a')?.getAttribute('href')).toBe('/v1/auth/google/start?return=%2F');
  });

  it('shows a copy-link button instead of the Google button in an in-app browser', () => {
    setPath('/cafe-1');
    setUserAgent(`${IPHONE_SAFARI} Instagram 310.0.0.0`);

    const box = googleSignIn('en', false);
    expect(box.querySelector('.google-button')).toBeNull();
    expect(box.querySelector('a')).toBeNull();
    expect(box.querySelector('button')?.textContent).toBe('Copy link');
    expect(box.textContent).toContain('paste it in Chrome or Safari');
  });

  it('copies the page link and confirms it', async () => {
    setPath('/cafe-1');
    setUserAgent(`${IPHONE_SAFARI} Instagram 310.0.0.0`);
    const writeText = vi.fn(() => Promise.resolve());
    setClipboard({ writeText });

    const box = googleSignIn('en', false);
    box.querySelector('button')?.click();

    await vi.waitFor(() => {
      expect(box.querySelector('[role="status"]')?.textContent).toBe('Link copied.');
    });
    expect(writeText).toHaveBeenCalledWith(location.href);
    expect(box.querySelector<HTMLInputElement>('input.copy-link')?.hidden).toBe(true);
  });

  it('shows the link to copy by hand when the clipboard is unavailable', async () => {
    setPath('/cafe-1');
    setUserAgent(`${IPHONE_SAFARI} Instagram 310.0.0.0`);
    setClipboard({ writeText: () => Promise.reject(new Error('denied')) });

    const box = googleSignIn('hi', false);
    box.querySelector('button')?.click();

    const address = box.querySelector<HTMLInputElement>('input.copy-link');
    await vi.waitFor(() => {
      expect(address?.hidden).toBe(false);
    });
    expect(address?.value).toBe(location.href);
    expect(box.querySelector('[role="status"]')?.textContent).toBe('');
  });

  it('shows one retry message when sign-in failed, as text', () => {
    setPath('/cafe-1');
    setUserAgent(CHROME_ANDROID);

    const message = googleSignIn('en', true).querySelector('[role="alert"]');
    expect(message?.textContent).toBe('Sign-in did not work. Please try again.');
    expect(googleSignIn('en', false).querySelector('[role="alert"]')).toBeNull();
  });
});
