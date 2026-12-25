import { useCallback, useEffect, useState, type SubmitEvent } from 'react';
import { adminTenantSchema, adminTenantsResponseSchema, type AdminTenant, type AdminTenantsResponse } from '@phirse/shared';

import {
  cardClass,
  errorClass,
  inputClass,
  labelClass,
  pageTitleClass,
  primaryButtonClass,
  secondaryButtonClass,
  tagOffClass,
  tagOnClass,
} from '../shared/ui';
import { longDay } from '../shared/dates';
import { CafeActions } from './CafeActions';
import { adminErrorText } from './errors';
import { useAdminRequest } from './session';

const PLAN_STATES = { UNPAID: 'not paid', PAID: 'paid', GRACE: 'in grace days', LAPSED: 'lapsed' } as const;

/** Every cafe: its plan state, with suspend and activate. No customer data. */
export function Cafes() {
  const request = useAdminRequest();
  const [typed, setTyped] = useState('');
  const [query, setQuery] = useState({ search: '', page: 1 });
  const [data, setData] = useState<AdminTenantsResponse | null>(null);
  const [asking, setAsking] = useState('');
  const [error, setError] = useState('');

  // Read again after a change. An answer to an earlier search is dropped.
  const [version, setVersion] = useState(0);
  const load = useCallback(() => { setVersion((now) => now + 1); }, []);
  useEffect(() => {
    let current = true;
    const params = new URLSearchParams({ search: query.search, page: String(query.page) });
    request(`/tenants?${params.toString()}`, {}, adminTenantsResponseSchema)
      .then((next) => {
        if (!current) return;
        setError('');
        setData(next);
      })
      .catch((failure: unknown) => { if (current) setError(adminErrorText(failure)); });
    return () => { current = false; };
  }, [request, query, version]);

  function setStatus(cafe: AdminTenant, status: AdminTenant['status']) {
    setError('');
    setAsking('');
    request(`/tenants/${cafe.id}`, { method: 'PATCH', body: { status } }, adminTenantSchema)
      .then(load)
      .catch((failure: unknown) => { setError(adminErrorText(failure)); });
  }

  function search(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    setQuery({ search: typed.trim(), page: 1 });
  }

  return (
    <div className="max-w-3xl">
      <h1 className={pageTitleClass}>Cafes</h1>
      <form className="mt-4 flex flex-wrap items-end gap-2" onSubmit={search}>
        <div className="min-w-0 flex-1 basis-48">
          <label className={labelClass} htmlFor="cafe-search">Name, address or email</label>
          <input className={inputClass} id="cafe-search" maxLength={60} onChange={(event) => { setTyped(event.target.value); }} value={typed} />
        </div>
        <button className={primaryButtonClass} type="submit">Search</button>
      </form>
      {error !== '' && <p className={errorClass} role="alert">{error}</p>}
      {data?.tenants.length === 0 && <p className="mt-4 text-ink-muted">No cafes found.</p>}
      <ul className="mt-4 space-y-3">
        {data?.tenants.map((cafe) => (
          <li aria-label={cafe.name} className={cardClass} key={cafe.id}>
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="mr-auto font-bold text-ink">{cafe.name}</h2>
              <span className={cafe.status === 'ACTIVE' ? tagOnClass : tagOffClass}>
                {cafe.status === 'ACTIVE' ? 'Active' : 'Suspended'}
              </span>
            </div>
            <p className="mt-1 break-all text-sm text-ink-muted">
              /{cafe.slug}
            </p>
            <p className="break-all text-sm text-ink-muted">
              {cafe.ownerEmail}{cafe.emailVerified ? '' : ' (not confirmed)'}{cafe.city === null ? '' : `, ${cafe.city}`}
            </p>
            <p className="mt-1 text-sm text-ink">
              Plan {PLAN_STATES[cafe.planState]}{cafe.paidUntil === null ? '' : ` (until ${longDay(cafe.paidUntil)})`}
            </p>
            {cafe.status === 'SUSPENDED' ? (
              <button className={`mt-3 ${secondaryButtonClass}`} onClick={() => { setStatus(cafe, 'ACTIVE'); }} type="button">
                Activate
              </button>
            ) : asking === cafe.id ? (
              <div className="mt-3 flex flex-wrap items-center gap-2">
                <span className="text-sm text-ink">Players will not be able to play here.</span>
                <button className={primaryButtonClass} onClick={() => { setStatus(cafe, 'SUSPENDED'); }} type="button">Yes, suspend</button>
                <button className={secondaryButtonClass} onClick={() => { setAsking(''); }} type="button">Keep active</button>
              </div>
            ) : (
              <button className={`mt-3 ${secondaryButtonClass}`} onClick={() => { setAsking(cafe.id); }} type="button">Suspend</button>
            )}
            <CafeActions cafe={cafe} onChanged={load} />
          </li>
        ))}
      </ul>
      {data !== null && (query.page > 1 || data.hasMore) && (
        <div className="mt-4 flex gap-2">
          <button className={secondaryButtonClass} disabled={query.page === 1} onClick={() => { setQuery({ ...query, page: query.page - 1 }); }} type="button">
            Previous
          </button>
          <button className={secondaryButtonClass} disabled={!data.hasMore} onClick={() => { setQuery({ ...query, page: query.page + 1 }); }} type="button">
            Next
          </button>
        </div>
      )}
    </div>
  );
}
