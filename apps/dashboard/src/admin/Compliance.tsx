import { useCallback, useEffect, useState } from 'react';
import {
  complianceLogsResponseSchema,
  complianceSummarySchema,
  type ComplianceLogsResponse,
  type ComplianceSummary,
} from '@phirse/shared';

import { cardClass, errorClass, headingClass, pageTitleClass, secondaryButtonClass } from '../shared/ui';
import { adminErrorText } from './errors';
import { useAdminRequest } from './session';

const when = (iso: string) => new Date(iso).toLocaleString('en-IN');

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
        <>
          <p className="mt-3 text-sm text-ink-muted sm:hidden">Scroll sideways to see every column.</p>
          <div aria-label={`${title} table`} className="mt-2 overflow-x-auto" role="region" tabIndex={0}>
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
        </>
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
        <p className="text-ink">
          {summary.players} {summary.players === 1 ? 'player' : 'players'}, {summary.optedOut} opted out of all offers, {summary.erased} erased
        </p>
      )}
      <Logs kind="consent" />
      <Logs kind="admin" />
    </div>
  );
}
