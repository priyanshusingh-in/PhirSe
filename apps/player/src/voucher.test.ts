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
  cafeFlavour: 'hindi',
} as Voucher;

const header = () => document.createElement('header');

describe('showVoucher', () => {
  it('shows the English copy and the share button on an active voucher', () => {
    showVoucher(root, voucher, { imageUrl: null, link: 'https://play.example/chai-corner' }, header, () => undefined);
    expect(root.textContent).toContain('Show this at the Chai Corner counter.');
    expect(root.textContent).toContain('Valid until 7 January 2030.');
    expect(root.querySelector('button.button-secondary')?.textContent).toBe('Share your win');
    expect(document.documentElement.lang).toBe('en');
  });

  it('asks the player to show the code when the cafe has no staff PIN, with no PIN field', () => {
    showVoucher(root, { ...voucher, staffPinSet: false }, { imageUrl: null, link: 'https://play.example/chai-corner' }, header, () => undefined);
    expect(root.textContent).toContain('Staff will enter your code.');
    expect(root.querySelector('input#pin')).toBeNull();
  });

  it('stays in English for a Hindi cafe, with the local cheer above the reward', () => {
    sessionStorage.setItem('phirse_language', 'hi');
    showVoucher(root, { ...voucher, cafeLanguage: 'hi' }, { imageUrl: null, link: 'https://play.example/chai-corner' }, header, () => undefined);
    expect(root.querySelector('.kicker')?.textContent).toBe('Kamaal ho gaya!');
    expect(root.textContent).toContain('Show this at the Chai Corner counter.');
    expect(document.documentElement.lang).toBe('en');
  });

  it('sends the staff PIN once, on its fourth digit', () => {
    showVoucher(root, voucher, { imageUrl: null, link: 'https://play.example/chai-corner' }, header, () => undefined);
    const pin = root.querySelector<HTMLInputElement>('input#pin') as HTMLInputElement;
    const type = (value: string) => {
      pin.value = value;
      pin.dispatchEvent(new Event('input'));
    };
    type('482');
    expect(fetch).not.toHaveBeenCalled();
    type('4821');
    type('4821');
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it('shows the mascot on a voucher that can be used, and not on a used one', () => {
    showVoucher(root, voucher, { imageUrl: null, link: 'https://play.example/chai-corner' }, header, () => undefined);
    expect(root.querySelector('img.cheer')).not.toBeNull();
    showVoucher(root, { ...voucher, status: 'REDEEMED', redeemedAt: voucher.expiresAt }, { imageUrl: null, link: 'https://play.example/chai-corner' }, header, () => undefined);
    expect(root.querySelector('img.cheer')).toBeNull();
  });

  it('opens the PIN field and focuses it in the same tap', () => {
    showVoucher(root, voucher, { imageUrl: null, link: 'https://play.example/chai-corner' }, header, () => undefined);
    root.querySelector('summary')?.click();
    expect(root.querySelector('details')?.open).toBe(true);
    expect(document.activeElement).toBe(root.querySelector('input#pin'));
  });

  it('leaves a used voucher through done, so the next one can be read, and an active one through back', () => {
    const back = vi.fn<() => void>();
    const done = vi.fn<() => void>();
    showVoucher(root, voucher, { imageUrl: null, link: 'https://play.example/chai-corner' }, header, back, done);
    root.querySelector<HTMLButtonElement>('button.button-link')?.click();
    expect([back.mock.calls.length, done.mock.calls.length]).toEqual([1, 0]);
    showVoucher(root, { ...voucher, status: 'REDEEMED', redeemedAt: voucher.expiresAt }, { imageUrl: null, link: 'https://play.example/chai-corner' }, header, back, done);
    root.querySelector('button')?.click();
    expect([back.mock.calls.length, done.mock.calls.length]).toEqual([1, 1]);
  });
});
