import { useState, type SubmitEvent } from 'react';
import {
  adminPaymentOrdersResponseSchema,
  adminTenantSchema,
  okResponseSchema,
  type AdminPaymentOrder,
  type AdminTenant,
} from '@phirse/shared';

import { errorClass, hintClass, inputClass, labelClass, primaryButtonClass, secondaryButtonClass, statusClass } from '../shared/ui';
import { formatPaise } from '../shared/money';
import { longDay } from '../shared/dates';
import { adminErrorText } from './errors';
import { useAdminRequest } from './session';

type Panel = 'NONE' | 'PAID_UNTIL' | 'OWNER_EMAIL' | 'PAYMENTS';

/** Repairs for one cafe: a plan date, the owner email, a fresh verification link, and recent payment orders. Each change is audited. */
export function CafeActions({ cafe, onChanged }: { cafe: AdminTenant; onChanged: () => void }) {
  const request = useAdminRequest();
  const [panel, setPanel] = useState<Panel>('NONE');
  const [paidUntil, setPaidUntil] = useState(cafe.paidUntil ?? '');
  const [ownerEmail, setOwnerEmail] = useState(cafe.ownerEmail);
  const [orders, setOrders] = useState<AdminPaymentOrder[] | null>(null);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');

  function done(text: string) {
    setError('');
    setMessage(text);
    setPanel('NONE');
    onChanged();
  }

  function fail(failure: unknown) {
    setMessage('');
    setError(adminErrorText(failure));
  }

  function savePaidUntil(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    request(`/tenants/${cafe.id}/paid-until`, { method: 'PATCH', body: { paidUntil } }, adminTenantSchema)
      .then(() => { done('Paid-until date saved.'); })
      .catch(fail);
  }

  function saveOwnerEmail(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    request(`/tenants/${cafe.id}/owner-email`, { method: 'PATCH', body: { ownerEmail } }, adminTenantSchema)
      .then(() => { done('Owner email changed. The old password no longer works; the new address was sent a link to set one.'); })
      .catch(fail);
  }

  function resendVerification() {
    request(`/tenants/${cafe.id}/resend-verification`, { method: 'POST', body: {} }, okResponseSchema)
      .then(() => { done('Verification email sent.'); })
      .catch(fail);
  }

  function showPayments() {
    setError('');
    setMessage('');
    setPanel('PAYMENTS');
    request(`/tenants/${cafe.id}/payments`, {}, adminPaymentOrdersResponseSchema)
      .then((next) => { setOrders(next.orders); })
      .catch(fail);
  }

  return (
    <div className="mt-3 space-y-2">
      <div className="flex flex-wrap gap-2">
        <button className={secondaryButtonClass} onClick={() => { setPanel('PAID_UNTIL'); }} type="button">Set paid until</button>
        <button className={secondaryButtonClass} onClick={() => { setPanel('OWNER_EMAIL'); }} type="button">Change owner email</button>
        {!cafe.emailVerified && (
          <button className={secondaryButtonClass} onClick={resendVerification} type="button">Resend verification email</button>
        )}
        <button className={secondaryButtonClass} onClick={showPayments} type="button">Payment orders</button>
      </div>
      {panel === 'PAID_UNTIL' && (
        <form className="flex flex-wrap items-end gap-2" onSubmit={savePaidUntil}>
          <div>
            <label className={labelClass} htmlFor={`paid-${cafe.id}`}>Paid until</label>
            <input className={inputClass} id={`paid-${cafe.id}`} onChange={(event) => { setPaidUntil(event.target.value); }} type="date" value={paidUntil} />
          </div>
          <button className={primaryButtonClass} disabled={paidUntil === ''} type="submit">Save date</button>
          <p className={hintClass}>Use this when a payment went through but its webhook was missed.</p>
        </form>
      )}
      {panel === 'OWNER_EMAIL' && (
        <form className="flex flex-wrap items-end gap-2" onSubmit={saveOwnerEmail}>
          <div className="min-w-0 flex-1 basis-56">
            <label className={labelClass} htmlFor={`email-${cafe.id}`}>Owner email</label>
            <input className={inputClass} id={`email-${cafe.id}`} onChange={(event) => { setOwnerEmail(event.target.value); }} type="email" value={ownerEmail} />
          </div>
          <button className={primaryButtonClass} type="submit">Save email</button>
        </form>
      )}
      {panel === 'PAYMENTS' && orders !== null && (
        orders.length === 0 ? (
          <p className="text-sm text-ink-muted">No payment orders yet.</p>
        ) : (
          <ul className="space-y-1 text-sm text-ink">
            {orders.map((order) => (
              <li key={order.id}>
                {longDay(order.createdAt.slice(0, 10))}: {formatPaise(order.amountPaise)}
                {order.discountPaise > 0 ? ` (discount ${formatPaise(order.discountPaise)})` : ''}, {order.status === 'PAID' ? `paid${order.paidAt === null ? '' : ` ${longDay(order.paidAt.slice(0, 10))}`}` : 'not paid'}
              </li>
            ))}
          </ul>
        )
      )}
      {message !== '' && <p className={statusClass} role="status">{message}</p>}
      {error !== '' && <p className={errorClass} role="alert">{error}</p>}
    </div>
  );
}
