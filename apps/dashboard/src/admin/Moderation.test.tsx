import { fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { Moderation } from './Moderation';
import * as session from './session';

const offer = (status: 'PENDING_APPROVAL' | 'REJECTED') => ({
  id: '123e4567-e89b-42d3-a456-426614174000',
  scope: 'NETWORK_ALL',
  segment: 'ALL',
  language: 'en',
  message: 'Chai at half price today',
  recipientCount: 2,
  unitPricePaise: 90,
  totalCostPaise: 180,
  status,
  progress: { waiting: 0, sent: 0, delivered: 0, failed: 0, skipped: 0 },
  createdAt: '2026-12-20T10:00:00.000Z',
  cafeName: 'Chai Corner',
  cafeSlug: 'chai-corner',
  preview: 'Hello from Chai Corner! Chai at half price today',
});

afterEach(() => vi.restoreAllMocks());

describe('campaign approval', () => {
  it('sends one decision however often it is tapped, then shows the result', async () => {
    const calls: [string, unknown][] = [];
    let finish: () => void = () => {};
    const request = ((path: string, options: { body?: unknown }) => {
      calls.push([path, options.body]);
      if (path === '/campaigns') return Promise.resolve({ pending: [offer('PENDING_APPROVAL')], recent: [] });
      return new Promise((resolve) => {
        finish = () => { resolve({ pending: [], recent: [offer('REJECTED')] }); };
      });
    }) as unknown as ReturnType<typeof session.useAdminRequest>;
    vi.spyOn(session, 'useAdminRequest').mockReturnValue(request);
    render(<Moderation />);

    const reject = await screen.findByRole('button', { name: 'Reject and refund' });
    fireEvent.click(reject);
    fireEvent.click(reject);
    fireEvent.click(screen.getByRole('button', { name: 'Approve' }));
    finish();

    await screen.findByText('Nothing is waiting.');
    expect(calls.slice(1)).toEqual([[`/campaigns/${offer('REJECTED').id}/review`, { decision: 'REJECT' }]]);
  });
});
