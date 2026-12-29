import { fireEvent, render, screen } from '@testing-library/react';
import type { OwnerCafe } from '@phirse/shared';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { Offers } from './Offers';
import { OwnerContext } from './api';

const CAMPAIGN = {
  id: '123e4567-e89b-42d3-a456-426614174000',
  scope: 'CAFE_ONLY',
  segment: 'ALL',
  language: 'en',
  message: 'Chai at half price today',
  recipientCount: 12,
  status: 'COMPLETED',
  progress: { waiting: 0, sent: 10, failed: 1, skipped: 1 },
  createdAt: '2026-12-20T10:00:00.000Z',
};

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
}

function urlOf(input: string | URL | Request): string {
  if (typeof input === 'string') return input;
  if (input instanceof URL) return input.href;
  return input.url;
}

afterEach(() => {
  vi.unstubAllGlobals();
});

/** Stub the owner campaign API. `estimate` may hold its answer until the test releases it. */
function stubApi(
  estimate: () => Response | Promise<Response> = () => jsonResponse({ recipientCount: 12, sendNowCount: 12, waitingCount: 0 }),
  canImproveCopy = false,
) {
  const bodies: { path: string; body: unknown }[] = [];
  const fetchMock = vi.fn<typeof fetch>();
  vi.stubGlobal('fetch', fetchMock);
  fetchMock.mockImplementation((input, init) => {
    const url = urlOf(input);
    const method = init?.method ?? 'GET';
    if (url.endsWith('/v1/owner/campaigns') && method === 'GET') {
      return Promise.resolve(jsonResponse({ campaigns: [CAMPAIGN], canImproveCopy }));
    }
    if (url.endsWith('/v1/owner/campaigns/estimate')) {
      bodies.push({ path: 'estimate', body: JSON.parse(init?.body as string) as unknown });
      return Promise.resolve(estimate());
    }
    if (url.endsWith('/v1/owner/campaigns') && method === 'POST') {
      bodies.push({ path: 'send', body: JSON.parse(init?.body as string) as unknown });
      return Promise.resolve(jsonResponse({ id: '123e4567-e89b-42d3-a456-426614174009' }, 201));
    }
    if (url.endsWith('/v1/owner/campaigns/translate')) {
      bodies.push({ path: 'translate', body: JSON.parse(init?.body as string) as unknown });
      return Promise.resolve(jsonResponse({ text: 'Tamil offer text' }));
    }
    return Promise.resolve(jsonResponse({ code: 'NOT_FOUND', message: 'no' }, 404));
  });
  return { bodies, fetchMock };
}

function renderOffers() {
  const cafe = { name: 'Chai Corner', language: 'en' } as OwnerCafe;
  return render(
    <OwnerContext.Provider value={{ cafe, setCafe: vi.fn() }}>
      <Offers />
    </OwnerContext.Provider>,
  );
}

function typeMessage(text: string) {
  fireEvent.change(screen.getByLabelText('Your message'), { target: { value: text } });
}

describe('Offers by email', () => {
  it('shows the history with sent, failed and skipped counts, and no delivery or cost wording', async () => {
    stubApi();
    renderOffers();

    const history = await screen.findByRole('region', { name: 'Sent offers' });
    expect(history.textContent).toContain('0 waiting, 10 sent, 1 failed, 1 skipped.');
    expect(document.body.textContent).not.toMatch(/delivered|whatsapp|wallet|refund|₹/i);
  });

  it('shows the recipient count and sends the offer without a cost cap', async () => {
    const { bodies } = stubApi();
    renderOffers();
    await screen.findByText('Your offers');

    typeMessage('Chai at half price today');
    fireEvent.click(screen.getByRole('button', { name: 'Check recipients' }));

    expect(await screen.findByText(/12 people can get this offer\./)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Send to 12 people' }));

    await screen.findByText('Your offer is on its way.');
    const send = bodies.find((call) => call.path === 'send');
    expect(send?.body).toMatchObject({
      scope: 'CAFE_ONLY',
      segment: 'ALL',
      language: 'en',
      message: 'Chai at half price today',
    });
    expect(send?.body).not.toHaveProperty('maxCostPaise');
  });

  it('says a network offer starts only after PhirSe approves it', async () => {
    stubApi();
    renderOffers();
    await screen.findByText('Your offers');

    fireEvent.change(screen.getByLabelText('Send to'), { target: { value: 'NETWORK_ALL' } });

    expect(screen.getByText('A network offer starts only after PhirSe approves it. Nothing is sent before then.')).toBeTruthy();
    expect(screen.queryByLabelText('Which players')).toBeNull();
    typeMessage('Chai at half price today');
    fireEvent.click(screen.getByRole('button', { name: 'Check recipients' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Send to PhirSe for approval' }));
    await screen.findByText('Sent to PhirSe for approval.');
  });

  it('shows only the total for a network offer, with no go-now or daily-cap lines', async () => {
    stubApi(() => jsonResponse({ recipientCount: 100, sendNowCount: 80, waitingCount: 20 }));
    renderOffers();
    await screen.findByText('Your offers');

    fireEvent.change(screen.getByLabelText('Send to'), { target: { value: 'NETWORK_ALL' } });
    typeMessage('Chai at half price today');
    fireEvent.click(screen.getByRole('button', { name: 'Check recipients' }));

    expect(await screen.findByText('100 people can get this offer.')).toBeTruthy();
    expect(screen.getByText('Starts after PhirSe approves it.')).toBeTruthy();
    expect(screen.queryByText(/go now/)).toBeNull();
    expect(screen.queryByText(/follow over the next few days/)).toBeNull();
    expect(screen.getByRole('button', { name: 'Send to PhirSe for approval' })).toBeTruthy();
  });

  it('drops the recipient check when the audience changes', async () => {
    stubApi();
    renderOffers();
    await screen.findByText('Your offers');

    fireEvent.click(screen.getByRole('button', { name: 'Check recipients' }));
    await screen.findByText(/12 people can get this offer\./);
    fireEvent.change(screen.getByLabelText('Which players'), { target: { value: 'WINNERS' } });

    expect(screen.queryByText(/12 people can get this offer\./)).toBeNull();
  });

  it('locks the audience and the check while the recipients are being counted', async () => {
    let answer: (response: Response) => void = () => {};
    stubApi(
      () =>
        new Promise<Response>((resolve) => {
          answer = resolve;
        }),
    );
    renderOffers();
    await screen.findByText('Your offers');

    fireEvent.click(screen.getByRole('button', { name: 'Check recipients' }));

    expect(screen.getByLabelText<HTMLSelectElement>('Which players').disabled).toBe(true);
    expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Check recipients' }).disabled).toBe(true);
    answer(jsonResponse({ recipientCount: 3, sendNowCount: 3, waitingCount: 0 }));
    expect(await screen.findByText(/3 people can get this offer\./)).toBeTruthy();
  });
});

describe('Offers translation', () => {
  it('shows the translation to read first, then puts it in the message', async () => {
    const { bodies } = stubApi(undefined, true);
    renderOffers();
    typeMessage('Free biscuit with every chai today.');
    fireEvent.change(await screen.findByLabelText('Translate into'), { target: { value: 'ta-IN' } });
    fireEvent.click(screen.getByRole('button', { name: 'Translate' }));

    fireEvent.click(await screen.findByRole('button', { name: 'Use translation' }));
    expect(screen.getByLabelText<HTMLTextAreaElement>('Your message').value).toBe('Tamil offer text');
    expect(bodies).toContainEqual({ path: 'translate', body: { text: 'Free biscuit with every chai today.', to: 'ta-IN' } });
  });
});

describe('Offers recipient split', () => {
  it('shows how many go now and how many wait for the daily cap', async () => {
    stubApi(() => jsonResponse({ recipientCount: 100, sendNowCount: 80, waitingCount: 20 }));
    renderOffers();
    await screen.findByText('Your offers');

    typeMessage('Chai at half price today');
    fireEvent.click(screen.getByRole('button', { name: 'Check recipients' }));

    expect(await screen.findByText('100 people can get this offer.')).toBeTruthy();
    expect(screen.getByText('80 go now.')).toBeTruthy();
    expect(
      screen.getByText('20 follow over the next few days because PhirSe sends at most 80 offer emails a day.'),
    ).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Send to 100 people' })).toBeTruthy();
  });

  it('hides the waiting line when every recipient can go now', async () => {
    stubApi(() => jsonResponse({ recipientCount: 12, sendNowCount: 12, waitingCount: 0 }));
    renderOffers();
    await screen.findByText('Your offers');

    typeMessage('Chai at half price today');
    fireEvent.click(screen.getByRole('button', { name: 'Check recipients' }));

    expect(await screen.findByText('12 go now.')).toBeTruthy();
    expect(screen.queryByText(/follow over the next few days/)).toBeNull();
  });
});
