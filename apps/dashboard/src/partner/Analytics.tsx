import { useEffect, useState } from 'react';
import { ANALYTICS_DAYS, analyticsSchema, type Analytics as Counts, type AnalyticsDays } from '@phirse/shared';

import { cardClass, errorClass, headingClass, hintClass, pageTitleClass, primaryButtonClass, secondaryButtonClass } from '../shared/ui';
import { errorText, ownerRequest } from './api';

const STEPS: [keyof Counts['funnel'], string][] = [
  ['scans', 'Cafe page opens'],
  ['otpSent', 'Codes sent'],
  ['verified', 'Codes confirmed'],
  ['played', 'Games played'],
  ['wins', 'Rewards won'],
  ['redeemed', 'Rewards redeemed'],
];

const AUDIENCE: [keyof Counts['audience'], string][] = [
  ['all', 'All my players'],
  ['winners', 'Have won'],
  ['nonWinners', 'Have not won yet'],
  ['eligibleNow', 'Can get an offer now'],
];

const DAY_LABELS: Record<AnalyticsDays, string> = { 1: 'Today', 7: '7 days', 30: '30 days' };

export function Analytics() {
  const [days, setDays] = useState<AnalyticsDays>(7);
  const [counts, setCounts] = useState<Counts | null>(null);
  const [error, setError] = useState('');

  useEffect(() => {
    // An answer for a period that is no longer chosen is dropped.
    let current = true;
    ownerRequest(`/analytics?days=${String(days)}`, {}, analyticsSchema)
      .then((next) => {
        if (!current) return;
        setError('');
        setCounts(next);
      })
      .catch((failure: unknown) => { if (current) setError(errorText(failure)); });
    return () => { current = false; };
  }, [days]);

  return (
    <div className="max-w-2xl space-y-4">
      <h1 className={pageTitleClass}>Analytics</h1>
      <div aria-label="Period" className="flex gap-2" role="group">
        {ANALYTICS_DAYS.map((option) => (
          <button aria-pressed={days === option} className={days === option ? primaryButtonClass : secondaryButtonClass} key={option} onClick={() => { setDays(option); }} type="button">
            {DAY_LABELS[option]}
          </button>
        ))}
      </div>
      {error !== '' && <p className={errorClass} role="alert">{error}</p>}
      {counts?.days === days && (
        <>
          <section aria-label="Funnel" className={cardClass}>
            <h2 className={headingClass}>From scan to reward</h2>
            <dl className="mt-3">
              {STEPS.map(([key, label]) => (
                <div className="flex justify-between border-t border-border py-2" key={key}>
                  <dt className="text-ink">{label}</dt>
                  <dd className="font-mono text-ink">{counts.funnel[key]}</dd>
                </div>
              ))}
            </dl>
            <p className={hintClass}>Players who are already signed in play without a new code.</p>
          </section>
          <section aria-label="Audience" className={cardClass}>
            <h2 className={headingClass}>Who your offers can reach</h2>
            <dl className="mt-3">
              {AUDIENCE.map(([key, label]) => (
                <div className="flex justify-between border-t border-border py-2" key={key}>
                  <dt className="text-ink">{label}</dt>
                  <dd className="font-mono text-ink">{counts.audience[key]}</dd>
                </div>
              ))}
            </dl>
            <p className={hintClass}>Only players who ticked your offers box. Their numbers are never shown to you.</p>
          </section>
        </>
      )}
    </div>
  );
}
