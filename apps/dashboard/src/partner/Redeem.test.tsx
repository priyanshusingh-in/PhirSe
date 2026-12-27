import { fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { Redeem } from './Redeem';

// The camera: a button stands in for a QR code held up to it.
vi.mock('./Scanner', () => ({
  default: ({ onText }: { onText: (text: string) => void }) => (
    <button onClick={() => { onText(`${window.location.origin}/redeem#code=ABC234`); }} type="button">Show code</button>
  ),
}));

afterEach(() => {
  vi.unstubAllGlobals();
});

/** Stubs the counter API and returns the bodies of the redeem calls. */
function stubApi() {
  const redeemed: unknown[] = [];
  vi.stubGlobal(
    'fetch',
    vi.fn<typeof fetch>((input, init) => {
      const url = input instanceof Request ? input.url : input.toString();
      const today = { won: 1, redeemed: 0, dailyLimit: 50 };
      if (url.endsWith('/redeem-code')) redeemed.push(JSON.parse(init?.body as string));
      const body = url.endsWith('/redeem-code') ? { rewardTitle: 'Free chai', redeemedAt: '2026-12-27T10:00:00.000Z', today } : today;
      return Promise.resolve(new Response(JSON.stringify(body), { status: 200, headers: { 'content-type': 'application/json' } }));
    }),
  );
  return redeemed;
}

const open = (path: string) =>
  render(
    <MemoryRouter initialEntries={[path]}>
      <Redeem />
    </MemoryRouter>,
  );

describe('Redeem', () => {
  it('redeems a scanned code at once, one time', async () => {
    const redeemed = stubApi();
    open('/redeem');
    fireEvent.click(screen.getByRole('button', { name: 'Scan QR' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Show code' }));

    expect((await screen.findByRole('status')).textContent).toBe('Hand over: Free chai');
    expect(redeemed).toEqual([{ code: 'ABC234' }]);
  });

  it('only fills the box for a code that arrives in a link', async () => {
    const redeemed = stubApi();
    open('/redeem#code=ABC234');
    await screen.findByText(/^Today:/);

    expect(screen.getByLabelText<HTMLInputElement>('Voucher code').value).toBe('ABC234');
    expect(redeemed).toEqual([]);
  });
});
