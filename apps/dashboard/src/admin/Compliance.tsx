import { useCallback, useEffect, useState, type SubmitEvent } from 'react';
import {
  complianceLogsResponseSchema,
  complianceSummarySchema,
  otpBreakerSchema,
  type ComplianceLogsResponse,
  type ComplianceSummary,
  type OtpBreaker,
} from '@phirse/shared';

import {
  cardClass,
  errorClass,
  headingClass,
  hintClass,
  inputClass,
  labelClass,
  pageTitleClass,
  primaryButtonClass,
  secondaryButtonClass,
  statusClass,
} from '../shared/ui';
import { adminErrorText } from './errors';
import { useAdminRequest } from './session';

const when = (iso: string) => new Date(iso).toLocaleString('en-IN');

function Breaker({ breaker, onSaved }: { breaker: OtpBreaker; onSaved: (next: OtpBreaker) => void }) {
  const request = useAdminRequest();
  const [global, setGlobal] = useState(String(breaker.dailyLimitGlobal));
  const [perCafe, setPerCafe] = useState(String(breaker.dailyLimitPerTenant));
  const [hours, setHours] = useState('2');
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');

  function patch(body: unknown) {
    setMessage('');
    setError('');
    request('/compliance/otp-breaker', { method: 'PATCH', body }, otpBreakerSchema)
      .then((next) => {
        setMessage('Saved.');
        onSaved(next);
      })
      .catch((failure: unknown) => { setError(adminErrorText(failure)); });
  }

  function save(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    patch({ dailyLimitGlobal: Number(global), dailyLimitPerTenant: Number(perCafe) });
  }

  const field = (id: string, label: string, value: string, set: (next: string) => void) => (
    <div>
      <label className={labelClass} htmlFor={id}>{label}</label>
      <input className={inputClass} id={id} inputMode="numeric" onChange={(event) => { set(event.target.value); }} value={value} />
    </div>
  );

  return (
    <section aria-label="Login code limits" className={cardClass}>
      <h2 className={headingClass}>Login code limits</h2>
      <p className="mt-2 text-ink">{breaker.sentToday} codes sent today.</p>
      <form className="mt-3 flex flex-wrap items-end gap-2" onSubmit={save}>
        {field('limit-all', 'Daily limit, all cafes', global, setGlobal)}
        {field('limit-cafe', 'Daily limit, one cafe', perCafe, setPerCafe)}
        <button className={primaryButtonClass} type="submit">Save limits</button>
      </form>
      <div className="mt-4 flex flex-wrap items-end gap-2">
        {field('override-hours', 'Ignore limits for hours (1 to 24)', hours, setHours)}
        <button className={secondaryButtonClass} onClick={() => { patch({ overrideHours: Number(hours) }); }} type="button">
          Ignore limits
        </button>
        {breaker.overrideUntil !== null && (
          <button className={secondaryButtonClass} onClick={() => { patch({ overrideHours: 0 }); }} type="button">End now</button>
        )}
      </div>
      {breaker.overrideUntil !== null && <p className={hintClass}>Limits are ignored until {when(breaker.overrideUntil)}.</p>}
      {message !== '' && <p className={statusClass} role="status">{message}</p>}
      {error !== '' && <p className={errorClass} role="alert">{error}</p>}
    </section>
  );
}

function Logs({ kind }: { kind: 'consent' | 'admin' }) {
  const request = useAdminRequest();
  const [page, setPage] = useState(1);
  const [data, setData] = useState<ComplianceLogsResponse | null>(null);
  const [error, setError] = useState('');

  useEffect(() => {
    let current = true;
    request(`/compliance/logs?kind=${kind}&page=${String(page)}`, {}, complianceLogsResponseSchema)
      .then((next) => {
        if (!current) return;
        setError('');
        setData(next);
      })
      .catch((failure: unknown) => { if (current) setError(adminErrorText(failure)); });
    return () => { current = false; };
  }, [request, kind, page]);

  const title = kind === 'consent' ? 'Consent log' : 'Admin actions';
  const rows =
    data?.kind === 'consent'
      ? data.logs.map((row) => ({ id: row.id, cells: [when(row.createdAt), row.player, row.action, row.scope, row.textVersion] }))
      : (data?.logs.map((row) => ({ id: row.id, cells: [when(row.createdAt), row.adminEmail, row.action, row.targetId ?? ''] })) ?? []);
  const heads = kind === 'consent' ? ['When', 'Player', 'Choice', 'For', 'Text'] : ['When', 'Admin', 'Action', 'On'];

  return (
    <section aria-label={title} className={cardClass}>
      <h2 className={headingClass}>{title}</h2>
      {error !== '' && <p className={errorClass} role="alert">{error}</p>}
      {data !== null && rows.length === 0 && <p className="mt-2 text-ink-muted">Nothing yet.</p>}
      {rows.length > 0 && (
        <div className="mt-3 overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead>
              <tr className="text-ink-muted">{heads.map((head) => <th className="pr-3" key={head}>{head}</th>)}</tr>
            </thead>
            <tbody>
              {rows.map((row) => (
                <tr className="border-t border-border" key={row.id}>
                  {row.cells.map((cell, index) => <td className="py-1 pr-3" key={heads[index]}>{cell}</td>)}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {data !== null && (page > 1 || data.hasMore) && (
        <div className="mt-3 flex gap-2">
          <button className={secondaryButtonClass} disabled={page === 1} onClick={() => { setPage(page - 1); }} type="button">Newer</button>
          <button className={secondaryButtonClass} disabled={!data.hasMore} onClick={() => { setPage(page + 1); }} type="button">Older</button>
        </div>
      )}
    </section>
  );
}

export function Compliance() {
  const request = useAdminRequest();
  const [summary, setSummary] = useState<ComplianceSummary | null>(null);
  const [error, setError] = useState('');

  const load = useCallback(() => {
    request('/compliance/summary', {}, complianceSummarySchema)
      .then(setSummary)
      .catch((failure: unknown) => { setError(adminErrorText(failure)); });
  }, [request]);
  useEffect(load, [load]);

  return (
    <div className="max-w-3xl space-y-4">
      <h1 className={pageTitleClass}>Compliance and audit</h1>
      {error !== '' && <p className={errorClass} role="alert">{error}</p>}
      {summary !== null && (
        <>
          <p className="text-ink">
            {summary.players} players · {summary.optedOut} opted out of all messages · {summary.erased} erased
          </p>
          <Breaker breaker={summary.otpBreaker} onSaved={(otpBreaker) => { setSummary({ ...summary, otpBreaker }); }} />
          <section aria-label="WhatsApp alerts" className={cardClass}>
            <h2 className={headingClass}>WhatsApp alerts</h2>
            {summary.metaAlerts.length === 0 && <p className="mt-2 text-ink-muted">None received.</p>}
            <ul className="mt-2 space-y-1 text-sm text-ink">
              {summary.metaAlerts.map((alert) => (
                <li key={alert.id}>{when(alert.createdAt)} · {alert.field}: {alert.event} {alert.detail}</li>
              ))}
            </ul>
          </section>
        </>
      )}
      <Logs kind="consent" />
      <Logs kind="admin" />
    </div>
  );
}
