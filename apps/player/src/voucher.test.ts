import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Voucher } from '@phirse/shared';
import { showVoucher } from './voucher';

let root: HTMLDivElement;

beforeEach(() => {
  root = document.createElement('div');
  document.body.replaceChildren(root);
  vi.stubGlobal('fetch', vi.fn<typeof fetch>(() => new Promise<Response>(() => undefined)));
});

afterEach(() => {
  vi.unstubAllGlobals();
  sessionStorage.clear();
  document.documentElement.lang = 'en';
  document.body.replaceChildren();
});

const voucher = {
  id: 'voucher-1',
  code: 'ABC123',
  rewardTitle: 'Free chai',
  cafeName: 'Chai Corner',
  status: 'ACTIVE',
  expiresAt: '2030-01-07T18:29:59.000Z',
  staffPinSet: true,
  cafeLanguage: 'en',
} as Voucher;

const header = () => document.createElement('header');

describe('showVoucher', () => {
  it('shows the English copy and the share button on an active voucher', () => {
    showVoucher(root, voucher, header, () => undefined);
    expect(root.textContent).toContain('Show this at the Chai Corner counter.');
    expect(root.textContent).toContain('Valid until 7 January 2030.');
    expect(root.querySelector('button.button-secondary')?.textContent).toBe('Share your win');
    expect(document.documentElement.lang).toBe('en');
  });

  it('asks the player to show the code when the cafe has no staff PIN, with no PIN field', () => {
    showVoucher(root, { ...voucher, staffPinSet: false }, header, () => undefined);
    expect(root.textContent).toContain('Staff will enter your code.');
    expect(root.querySelector('input#pin')).toBeNull();
  });

  it('shows the cafe language until the player chooses one', () => {
    showVoucher(root, { ...voucher, cafeLanguage: 'hi' }, header, () => undefined);
    expect(root.textContent).toContain('Chai Corner के काउंटर पर यह दिखाएँ।');
    expect(document.documentElement.lang).toBe('hi');
  });

  it('shows the Hindi copy and sets the language in a Hindi session', () => {
    sessionStorage.setItem('phirse_language', 'hi');
    showVoucher(root, voucher, header, () => undefined);
    expect(root.textContent).toContain('Chai Corner के काउंटर पर यह दिखाएँ।');
    expect(root.textContent).toContain('रिडीम करें');
    expect(root.querySelector('button.button-secondary')?.textContent).toBe('अपनी जीत साझा करें');
    expect(document.documentElement.lang).toBe('hi');
  });

  it('leaves a used voucher through done, so the next one can be read, and an active one through back', () => {
    const back = vi.fn<() => void>();
    const done = vi.fn<() => void>();
    showVoucher(root, voucher, header, back, done);
    root.querySelector<HTMLButtonElement>('button.button-link')?.click();
    expect([back.mock.calls.length, done.mock.calls.length]).toEqual([1, 0]);
    showVoucher(root, { ...voucher, status: 'REDEEMED', redeemedAt: voucher.expiresAt }, header, back, done);
    root.querySelector('button')?.click();
    expect([back.mock.calls.length, done.mock.calls.length]).toEqual([1, 1]);
  });
});
