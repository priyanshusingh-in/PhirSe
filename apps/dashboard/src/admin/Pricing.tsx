import { useCallback, useEffect, useRef, useState, type SubmitEvent } from 'react';
import {
  pricingInputSchema,
  pricingListResponseSchema,
  pricingVersionSchema,
  type PricingInput,
  type PricingVersion,
} from '@phirse/shared';

import { ConfirmDialog } from '../shared/ConfirmDialog';
import { adminErrorText } from './errors';
import { formatPaise, paiseToInput, quotaFromText, rupeesToPaise } from '../shared/money';
import { useAdminRequest } from './session';

type LoadState =
  | { kind: 'loading' }
  | { kind: 'failed' }
  | { kind: 'ready'; versions: PricingVersion[] };

interface FieldValues {
  basePlan: string;
  proPlan: string;
  baseOtpQuota: string;
  proOtpQuota: string;
  otpOverage: string;
  whatsappMarketing: string;
}

const EMPTY_FIELDS: FieldValues = {
  basePlan: '',
  proPlan: '',
  baseOtpQuota: '',
  proOtpQuota: '',
  otpOverage: '',
  whatsappMarketing: '',
};

function fieldsFrom(version: PricingVersion): FieldValues {
  return {
    basePlan: paiseToInput(version.basePlanPaise),
    proPlan: paiseToInput(version.proPlanPaise),
    baseOtpQuota: String(version.baseOtpQuota),
    proOtpQuota: String(version.proOtpQuota),
    otpOverage: paiseToInput(version.otpOveragePaise),
    whatsappMarketing: paiseToInput(version.whatsappMarketingPaise),
  };
}

function fieldsOf(version: PricingVersion | null): FieldValues {
  return version === null ? EMPTY_FIELDS : fieldsFrom(version);
}

const cardClass = 'rounded-md border border-border bg-surface p-6';
const headingClass = 'text-xl font-bold text-ink';
const labelClass = 'block text-sm font-semibold text-ink';
const inputClass =
  'mt-1 w-full min-h-11 rounded-sm border border-control bg-surface px-3 py-2 text-base text-ink';
const primaryButtonClass =
  'inline-flex min-h-11 items-center justify-center rounded-sm bg-brand px-4 text-sm font-semibold text-surface hover:bg-brand-hover disabled:cursor-not-allowed disabled:bg-control';
const secondaryButtonClass =
  'inline-flex min-h-11 items-center justify-center rounded-sm border border-control bg-surface px-4 text-sm font-semibold text-ink hover:bg-canvas disabled:cursor-not-allowed disabled:text-control';
const errorClass = 'mt-3 text-sm text-danger';

interface FieldDef {
  id: string;
  key: keyof FieldValues;
  label: string;
  inputMode: 'decimal' | 'numeric';
}

const FIELDS: FieldDef[] = [
  { id: 'base-plan', key: 'basePlan', label: 'Base plan, rupees per month', inputMode: 'decimal' },
  { id: 'pro-plan', key: 'proPlan', label: 'Pro plan, rupees per month', inputMode: 'decimal' },
  { id: 'base-otp-quota', key: 'baseOtpQuota', label: 'Base plan OTP codes per month', inputMode: 'numeric' },
  { id: 'pro-otp-quota', key: 'proOtpQuota', label: 'Pro plan OTP codes per month', inputMode: 'numeric' },
  { id: 'otp-overage', key: 'otpOverage', label: 'Extra OTP code, rupees', inputMode: 'decimal' },
  { id: 'whatsapp-message', key: 'whatsappMarketing', label: 'WhatsApp marketing message, rupees', inputMode: 'decimal' },
];

/**
 * The Pricing tab: the current pricing, the earlier versions and a form that saves a new version.
 * Versions are never edited — every save inserts a row and the newest row is current at once.
 * The admin types rupees and the form converts to paise with integer string maths.
 */
export function Pricing() {
  const request = useAdminRequest();
  const [loadState, setLoadState] = useState<LoadState>({ kind: 'loading' });
  const [fields, setFields] = useState<FieldValues>(EMPTY_FIELDS);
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
        setFields(fieldsOf(body.versions[0] ?? null));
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

  function convertedValues(): PricingInput | null {
    const basePlan = rupeesToPaise(fields.basePlan);
    const proPlan = rupeesToPaise(fields.proPlan);
    const baseQuota = quotaFromText(fields.baseOtpQuota);
    const proQuota = quotaFromText(fields.proOtpQuota);
    const overage = rupeesToPaise(fields.otpOverage);
    const whatsapp = rupeesToPaise(fields.whatsappMarketing);
    if (
      basePlan === null ||
      proPlan === null ||
      baseQuota === null ||
      proQuota === null ||
      overage === null ||
      whatsapp === null
    ) {
      return null;
    }
    const parsed = pricingInputSchema.safeParse({
      basePlanPaise: basePlan,
      proPlanPaise: proPlan,
      baseOtpQuota: baseQuota,
      proOtpQuota: proQuota,
      otpOveragePaise: overage,
      whatsappMarketingPaise: whatsapp,
    });
    return parsed.success ? parsed.data : null;
  }

  const converted = convertedValues();
  const nothingToSave =
    current !== null &&
    converted !== null &&
    converted.basePlanPaise === current.basePlanPaise &&
    converted.proPlanPaise === current.proPlanPaise &&
    converted.baseOtpQuota === current.baseOtpQuota &&
    converted.proOtpQuota === current.proOtpQuota &&
    converted.otpOveragePaise === current.otpOveragePaise &&
    converted.whatsappMarketingPaise === current.whatsappMarketingPaise;
  const anyFieldEmpty = (Object.values(fields) as string[]).some((value) => value.trim() === '');
  const saveDisabled = saving || anyFieldEmpty || nothingToSave;

  function setField(key: keyof FieldValues, value: string) {
    setFields((currentFields) => ({ ...currentFields, [key]: value }));
    setError(null);
    setStatusLine(null);
    setPendingBody(null);
    setDialogOpen(false);
  }

  function submit(event: SubmitEvent) {
    event.preventDefault();
    if (saving) return;
    const body = convertedValues();
    if (body === null) {
      setError('Check the fields and try again.');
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
      setStatusLine('Saved. This is now the current pricing.');
      await load();
    } catch (error) {
      if (!mountedRef.current) return;
      setDialogOpen(false);
      setPendingBody(null);
      setSaving(false);
      setStatusLine(null);
      setError(adminErrorText(error));
    }
  }

  const ready = loadState.kind === 'ready' ? loadState : null;
  const olderVersions = ready === null ? [] : ready.versions.slice(1);

  const inputDescribedBy = error === null ? undefined : 'pricing-error';

  return (
    <div data-screen={loadState.kind}>
      <h1 className="text-2xl font-bold text-ink">Pricing</h1>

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
        <div className="mt-4 space-y-4">
          <section aria-labelledby="current-pricing-heading" className={cardClass}>
            <h2 className={headingClass} id="current-pricing-heading">
              Current pricing
            </h2>
            {current === null ? (
              <p className="mt-2 text-ink-muted">
                No pricing yet. Save the first version below. The platform cannot go live until pricing is set.
              </p>
            ) : (
              <dl className="mt-2 space-y-1">
                <div className="flex justify-between gap-4">
                  <dt className="text-ink-muted">Base plan per month</dt>
                  <dd className="font-mono text-ink">{formatPaise(current.basePlanPaise)}</dd>
                </div>
                <div className="flex justify-between gap-4">
                  <dt className="text-ink-muted">Pro plan per month</dt>
                  <dd className="font-mono text-ink">{formatPaise(current.proPlanPaise)}</dd>
                </div>
                <div className="flex justify-between gap-4">
                  <dt className="text-ink-muted">Base plan OTP codes per month</dt>
                  <dd className="font-mono text-ink">{new Intl.NumberFormat('en-IN').format(current.baseOtpQuota)}</dd>
                </div>
                <div className="flex justify-between gap-4">
                  <dt className="text-ink-muted">Pro plan OTP codes per month</dt>
                  <dd className="font-mono text-ink">{new Intl.NumberFormat('en-IN').format(current.proOtpQuota)}</dd>
                </div>
                <div className="flex justify-between gap-4">
                  <dt className="text-ink-muted">Extra OTP code</dt>
                  <dd className="font-mono text-ink">{formatPaise(current.otpOveragePaise)}</dd>
                </div>
                <div className="flex justify-between gap-4">
                  <dt className="text-ink-muted">WhatsApp marketing message</dt>
                  <dd className="font-mono text-ink">{formatPaise(current.whatsappMarketingPaise)}</dd>
                </div>
              </dl>
            )}
          </section>

          {olderVersions.length > 0 && (
            <section aria-labelledby="earlier-versions-heading" className={cardClass}>
              <h2 className={headingClass} id="earlier-versions-heading">
                Earlier versions
              </h2>
              <div className="mt-2 overflow-x-auto">
                <table className="w-full border-collapse">
                  <thead>
                    <tr className="border-b border-border">
                      <th className="py-2 pr-4 text-left text-sm font-semibold text-ink-muted" scope="col">Saved (UTC)</th>
                      <th className="py-2 pr-4 text-right text-sm font-semibold text-ink-muted" scope="col">Base plan</th>
                      <th className="py-2 pr-4 text-right text-sm font-semibold text-ink-muted" scope="col">Pro plan</th>
                      <th className="py-2 pr-4 text-right text-sm font-semibold text-ink-muted" scope="col">Base OTP codes</th>
                      <th className="py-2 pr-4 text-right text-sm font-semibold text-ink-muted" scope="col">Pro OTP codes</th>
                      <th className="py-2 pr-4 text-right text-sm font-semibold text-ink-muted" scope="col">Extra OTP code</th>
                      <th className="py-2 text-right text-sm font-semibold text-ink-muted" scope="col">WhatsApp message</th>
                    </tr>
                  </thead>
                  <tbody>
                    {olderVersions.map((version) => (
                      <tr className="border-b border-border last:border-b-0" key={version.id}>
                        <td className="py-2 pr-4 font-mono text-ink">
                          {new Date(version.activeFrom).toISOString().slice(0, 10)}
                        </td>
                        <td className="py-2 pr-4 text-right font-mono text-ink">{formatPaise(version.basePlanPaise)}</td>
                        <td className="py-2 pr-4 text-right font-mono text-ink">{formatPaise(version.proPlanPaise)}</td>
                        <td className="py-2 pr-4 text-right font-mono text-ink">
                          {new Intl.NumberFormat('en-IN').format(version.baseOtpQuota)}
                        </td>
                        <td className="py-2 pr-4 text-right font-mono text-ink">
                          {new Intl.NumberFormat('en-IN').format(version.proOtpQuota)}
                        </td>
                        <td className="py-2 pr-4 text-right font-mono text-ink">{formatPaise(version.otpOveragePaise)}</td>
                        <td className="py-2 text-right font-mono text-ink">{formatPaise(version.whatsappMarketingPaise)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          )}

          <section aria-labelledby="save-heading" className={cardClass}>
            <h2 className={headingClass} id="save-heading">
              {current === null ? 'Save first version' : 'Save new version'}
            </h2>
            <form
              aria-describedby={inputDescribedBy}
              className="mt-4"
              noValidate
              onSubmit={(event) => { submit(event); }}
            >
              {FIELDS.map((field) => (
                <div className="mt-4 first:mt-0" key={field.id}>
                  <label className={labelClass} htmlFor={field.id}>
                    {field.label}
                  </label>
                  <input
                    aria-describedby={inputDescribedBy}
                    aria-invalid={error !== null}
                    autoComplete="off"
                    className={inputClass}
                    id={field.id}
                    inputMode={field.inputMode}
                    onChange={(event) => { setField(field.key, event.target.value); }}
                    type="text"
                    value={fields[field.key]}
                  />
                </div>
              ))}

              <button
                aria-describedby={inputDescribedBy}
                className={`mt-4 ${primaryButtonClass}`}
                disabled={saveDisabled}
                type="submit"
              >
                {saving ? 'Saving' : 'Save new version'}
              </button>
              {error !== null && (
                <p className={errorClass} id="pricing-error" role="alert">
                  {error}
                </p>
              )}
              {statusLine !== null && (
                <p className="mt-3 text-sm text-ink-muted" role="status">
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
        confirmLabel="Save pricing"
        heading="Save new pricing?"
        onCancel={() => {
          setDialogOpen(false);
          setPendingBody(null);
        }}
        onConfirm={() => { void confirmSave(); }}
        open={dialogOpen}
        text="This becomes the current pricing as soon as you confirm. Earlier versions stay in the list."
      />
    </div>
  );
}
