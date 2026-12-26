import { useCallback, useEffect, useRef, useState, type SubmitEvent } from 'react';
import {
  pricingInputSchema,
  pricingListResponseSchema,
  pricingVersionSchema,
  type PricingInput,
  type PricingVersion,
} from '@phirse/shared';

import { ConfirmDialog } from '../shared/ConfirmDialog';
import { formatPlanPaise, paiseToInput, rupeesToPaise } from '../shared/money';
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

type LoadState =
  | { kind: 'loading' }
  | { kind: 'failed' }
  | { kind: 'ready'; versions: PricingVersion[] };

/** The field shows the current price, or stays empty before the first version. */
function fieldFrom(versions: PricingVersion[]): string {
  const [latest] = versions;
  return latest === undefined ? '' : paiseToInput(latest.planPaise);
}

/**
 * The Pricing tab: the monthly plan price, its earlier versions and a form that saves a new version.
 * Versions are never edited: every save inserts a row, and the newest row is the price at once.
 * The admin types rupees; 0 is the free plan and is a valid price.
 */
export function Pricing() {
  const request = useAdminRequest();
  const [loadState, setLoadState] = useState<LoadState>({ kind: 'loading' });
  const [field, setField] = useState('');
  const [dialogOpen, setDialogOpen] = useState(false);
  const [pendingBody, setPendingBody] = useState<PricingInput | null>(null);
  const [saving, setSaving] = useState(false);
  const [loadBusy, setLoadBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [statusLine, setStatusLine] = useState<string | null>(null);
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const current = loadState.kind === 'ready' ? (loadState.versions[0] ?? null) : null;

  const load = useCallback(async () => {
    setLoadBusy(true);
    try {
      const body = await request('/pricing', {}, pricingListResponseSchema);
      if (mountedRef.current) {
        setLoadState({ kind: 'ready', versions: body.versions });
        setField(fieldFrom(body.versions));
      }
    } catch {
      if (mountedRef.current) setLoadState({ kind: 'failed' });
    } finally {
      if (mountedRef.current) setLoadBusy(false);
    }
  }, [request]);

  useEffect(() => {
    void load();
  }, [load]);

  function convertedValue(): PricingInput | null {
    const planPaise = rupeesToPaise(field);
    if (planPaise === null) return null;
    const parsed = pricingInputSchema.safeParse({ planPaise });
    return parsed.success ? parsed.data : null;
  }

  const converted = convertedValue();
  const nothingToSave = current !== null && converted !== null && converted.planPaise === current.planPaise;
  const saveDisabled = saving || field.trim() === '' || nothingToSave;

  function changeField(value: string) {
    setField(value);
    setError(null);
    setStatusLine(null);
    setPendingBody(null);
    setDialogOpen(false);
  }

  function submit(event: SubmitEvent) {
    event.preventDefault();
    if (saving) return;
    const body = convertedValue();
    if (body === null) {
      setError('Enter the price in rupees, for example 499 or 0 for a free plan.');
      return;
    }
    setError(null);
    setStatusLine(null);
    setPendingBody(body);
    setDialogOpen(true);
  }

  async function confirmSave() {
    if (pendingBody === null || saving) return;
    const body = pendingBody;
    setSaving(true);
    try {
      await request('/pricing', { method: 'POST', body }, pricingVersionSchema);
      if (!mountedRef.current) return;
      setDialogOpen(false);
      setPendingBody(null);
      setSaving(false);
      setStatusLine('Saved. This is now the current price.');
      await load();
    } catch (failure) {
      if (!mountedRef.current) return;
      setDialogOpen(false);
      setPendingBody(null);
      setSaving(false);
      setStatusLine(null);
      setError(adminErrorText(failure));
    }
  }

  const ready = loadState.kind === 'ready' ? loadState : null;
  const inputDescribedBy = error === null ? undefined : 'pricing-error';

  return (
    <div data-screen={loadState.kind}>
      <h1 className={pageTitleClass}>Pricing</h1>

      {loadState.kind === 'loading' && <p className="mt-2 text-ink-muted">Loading</p>}

      {loadState.kind === 'failed' && (
        <section className={`${cardClass} mt-4 max-w-xl`}>
          <p className="text-ink-muted">Could not reach PhirSe. Check your connection and try again.</p>
          <button
            className={`mt-4 ${secondaryButtonClass}`}
            disabled={loadBusy}
            onClick={() => { void load(); }}
            type="button"
          >
            {loadBusy ? 'Trying again' : 'Try again'}
          </button>
        </section>
      )}

      {ready !== null && (
        <div className="mt-4 max-w-2xl space-y-4">
          <section aria-labelledby="current-price-heading" className={cardClass}>
            <h2 className={headingClass} id="current-price-heading">
              Monthly plan price
            </h2>
            {current === null ? (
              <p className="mt-2 text-ink-muted">
                No price yet. Save the first price below. The platform cannot go live until a price is set.
              </p>
            ) : (
              <p className="mt-2 text-ink">
                <span className="font-mono">{formatPlanPaise(current.planPaise)}</span>
                {current.planPaise === 0 ? ' · cafes pay nothing for the month' : ' per month'}
              </p>
            )}
          </section>

          {ready.versions.length > 0 && (
            <section aria-labelledby="versions-heading" className={cardClass}>
              <h2 className={headingClass} id="versions-heading">
                Price history
              </h2>
              <div className="mt-2 overflow-x-auto">
                <table className="w-full border-collapse">
                  <thead>
                    <tr className="border-b border-border">
                      <th className="py-2 pr-4 text-left text-sm font-semibold text-ink-muted" scope="col">Active from (UTC)</th>
                      <th className="py-2 text-right text-sm font-semibold text-ink-muted" scope="col">Monthly plan</th>
                    </tr>
                  </thead>
                  <tbody>
                    {ready.versions.map((version, index) => (
                      <tr className="border-b border-border last:border-b-0" key={version.id}>
                        <td className="py-2 pr-4 font-mono text-ink">
                          {new Date(version.activeFrom).toLocaleString('en-IN', { day: 'numeric', month: 'long', year: 'numeric', hour: 'numeric', minute: '2-digit', timeZone: 'Asia/Kolkata' })}
                          {index === 0 && <span className="ml-2 font-sans text-sm text-ink-muted">Current</span>}
                        </td>
                        <td className="py-2 text-right font-mono text-ink">{formatPlanPaise(version.planPaise)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          )}

          <section aria-labelledby="save-heading" className={cardClass}>
            <h2 className={headingClass} id="save-heading">
              {current === null ? 'Save first price' : 'Save new price'}
            </h2>
            <form
              aria-describedby={inputDescribedBy}
              className="mt-4"
              noValidate
              onSubmit={(event) => { submit(event); }}
            >
              <label className={labelClass} htmlFor="plan-price">
                Monthly plan price, rupees
              </label>
              <input
                aria-describedby={inputDescribedBy}
                aria-invalid={error !== null}
                autoComplete="off"
                className={inputClass}
                id="plan-price"
                inputMode="decimal"
                onChange={(event) => { changeField(event.target.value); }}
                type="text"
                value={field}
              />
              {converted?.planPaise === 0 && (
                <p className={hintClass}>0 makes the plan free. Cafes pay nothing for the month.</p>
              )}

              <button
                aria-describedby={inputDescribedBy}
                className={`mt-4 ${primaryButtonClass}`}
                disabled={saveDisabled}
                type="submit"
              >
                {saving ? 'Saving' : 'Save new price'}
              </button>
              {error !== null && (
                <p className={errorClass} id="pricing-error" role="alert">
                  {error}
                </p>
              )}
              {statusLine !== null && (
                <p className={statusClass} role="status">
                  {statusLine}
                </p>
              )}
            </form>
          </section>
        </div>
      )}

      <ConfirmDialog
        busy={saving}
        busyLabel="Saving"
        confirmLabel="Save price"
        heading="Save new monthly price?"
        onCancel={() => {
          setDialogOpen(false);
          setPendingBody(null);
        }}
        onConfirm={() => { void confirmSave(); }}
        open={dialogOpen}
        text="This becomes the monthly price as soon as you confirm. Earlier prices stay in the history."
      />
    </div>
  );
}
