import { useCallback, useEffect, useState } from 'react';
import { adminCampaignsResponseSchema, type AdminCampaign, type AdminCampaignsResponse } from '@phirse/shared';

import { formatPaise } from '../shared/money';
import { cardClass, errorClass, headingClass, pageTitleClass, primaryButtonClass, secondaryButtonClass } from '../shared/ui';
import { AdminApiError } from './api';
import { adminErrorText } from './errors';
import { useAdminRequest } from './session';

const STATUS_TEXT: Record<AdminCampaign['status'], string> = {
  PENDING_APPROVAL: 'Waiting',
  QUEUED: 'Approved, waiting to send',
  SENDING: 'Sending',
  COMPLETED: 'Finished',
  REJECTED: 'Rejected',
};

function Offer({ offer, busy, decide }: { offer: AdminCampaign; busy?: boolean; decide?: (decision: 'APPROVE' | 'REJECT') => void }) {
  return (
    <li aria-label={offer.cafeName} className={cardClass}>
      <p className="font-bold text-ink">
        {offer.cafeName} <span className="font-normal text-ink-muted">/{offer.cafeSlug}</span>
      </p>
      <p className="mt-2 rounded-sm bg-leaf p-3 text-ink">{offer.preview}</p>
      <p className="mt-2 text-sm text-ink-muted">
        {new Date(offer.createdAt).toLocaleString('en-IN')} · {offer.recipientCount} people · {formatPaise(offer.totalCostPaise)} ·{' '}
        {STATUS_TEXT[offer.status]}
      </p>
      {decide !== undefined && (
        <div className="mt-3 flex gap-2">
          <button className={primaryButtonClass} disabled={busy} onClick={() => { decide('APPROVE'); }} type="button">Approve</button>
          <button className={secondaryButtonClass} disabled={busy} onClick={() => { decide('REJECT'); }} type="button">Reject and refund</button>
        </div>
      )}
    </li>
  );
}

/** Network offers wait here: nothing is sent until approved. */
export function Moderation() {
  const request = useAdminRequest();
  const [data, setData] = useState<AdminCampaignsResponse | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const load = useCallback(() => {
    request('/campaigns', {}, adminCampaignsResponseSchema)
      .then(setData)
      .catch((failure: unknown) => { setError(adminErrorText(failure)); });
  }, [request]);
  useEffect(load, [load]);

  function decide(id: string, decision: 'APPROVE' | 'REJECT') {
    setError('');
    setBusy(true);
    request(`/campaigns/${id}/review`, { method: 'POST', body: { decision } }, adminCampaignsResponseSchema)
      .then(setData)
      .catch((failure: unknown) => {
        const decided = failure instanceof AdminApiError && failure.code === 'CONFLICT';
        setError(decided ? 'This campaign was already decided.' : adminErrorText(failure));
        load();
      })
      .finally(() => { setBusy(false); });
  }

  return (
    <div className="max-w-2xl">
      <h1 className={pageTitleClass}>Campaign approval</h1>
      {error !== '' && <p className={errorClass} role="alert">{error}</p>}
      {data?.pending.length === 0 && <p className="mt-4 text-ink-muted">Nothing is waiting.</p>}
      <ul className="mt-4 space-y-3">
        {data?.pending.map((offer) => <Offer busy={busy} decide={(decision) => { decide(offer.id, decision); }} key={offer.id} offer={offer} />)}
      </ul>
      {data !== null && data.recent.length > 0 && (
        <section aria-label="Decided">
          <h2 className={`mt-6 ${headingClass}`}>Decided</h2>
          <ul className="mt-3 space-y-3">
            {data.recent.map((offer) => <Offer key={offer.id} offer={offer} />)}
          </ul>
        </section>
      )}
    </div>
  );
}
