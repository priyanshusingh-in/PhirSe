import { useEffect, useState, type SubmitEvent } from 'react';
import {
  couponCodeSchema,
  couponListResponseSchema,
  couponSchema,
  type Coupon,
  type CouponCreate,
} from '@phirse/shared';

import {
  cardClass,
  dangerButtonClass,
  errorClass,
  headingClass,
  hintClass,
  inputClass,
  labelClass,
  pageTitleClass,
  primaryButtonClass,
  secondaryButtonClass,
  statusClass,
  tagOffClass,
  tagOnClass,
} from '../shared/ui';
import { AdminApiError } from './api';
import { adminErrorText } from './errors';
import { useAdminRequest } from './session';
import { longDay } from '../shared/dates';

interface CouponForm {
  code: string;
  percentOff: string;
  startsOn: string;
  expiresOn: string;
  maxUses: string;
}

const EMPTY_FORM: CouponForm = { code: '', percentOff: '', startsOn: '', expiresOn: '', maxUses: '' };

/** A whole number typed by the admin, or null. */
function wholeNumber(text: string): number | null {
  const trimmed = text.trim();
  return /^\d+$/.test(trimmed) ? Number(trimmed) : null;
}

type Draft = { ok: true; body: CouponCreate } | { ok: false; message: string };

/** The form as the API takes it, or the first thing to fix. */
function draftFrom(form: CouponForm): Draft {
  const code = couponCodeSchema.safeParse(form.code);
  if (!code.success) return { ok: false, message: 'The code is 3 to 40 letters, numbers, - or _.' };
  const percentOff = wholeNumber(form.percentOff);
  if (percentOff === null || percentOff < 1 || percentOff > 100) {
    return { ok: false, message: 'Percent off is a whole number from 1 to 100.' };
  }
  if (form.expiresOn === '') return { ok: false, message: 'Choose the expiry date.' };
  if (form.startsOn !== '' && form.startsOn > form.expiresOn) {
    return { ok: false, message: 'The start date must be on or before the expiry date.' };
  }
  const maxUses = wholeNumber(form.maxUses);
  if (maxUses === null || maxUses < 1 || maxUses > 1_000_000) {
    return { ok: false, message: 'Max uses is a whole number from 1 to 1,000,000.' };
  }
  return {
    ok: true,
    body: {
      code: code.data,
      percentOff,
      startsOn: form.startsOn === '' ? null : form.startsOn,
      expiresOn: form.expiresOn,
      maxUses,
    },
  };
}

function couponErrorText(error: unknown): string {
  if (error instanceof AdminApiError) {
    if (error.code === 'CONFLICT') return 'That code is already in use. Choose another code.';
    if (error.code === 'VALIDATION_ERROR') return 'The dates or numbers are not valid. Check them and try again.';
  }
  return adminErrorText(error);
}

/**
 * Coupons: create one, see how often each has been used, and switch it off.
 * A coupon cannot be switched back on. Every control is locked while a request runs.
 */
export function Coupons() {
  const request = useAdminRequest();
  const [coupons, setCoupons] = useState<Coupon[] | null>(null);
  // Bumped after each change so the list is read again; an answer to an earlier read is dropped.
  const [version, setVersion] = useState(0);
  const [form, setForm] = useState<CouponForm>(EMPTY_FORM);
  const [formError, setFormError] = useState('');
  const [status, setStatus] = useState('');
  const [error, setError] = useState('');
  const [asking, setAsking] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let current = true;
    request('/coupons', {}, couponListResponseSchema)
      .then((body) => {
        if (!current) return;
        setError('');
        setCoupons(body.coupons);
      })
      .catch((failure: unknown) => {
        if (current) setError(couponErrorText(failure));
      });
    return () => {
      current = false;
    };
  }, [request, version]);

  function setField(key: keyof CouponForm, value: string) {
    setForm((previous) => ({ ...previous, [key]: value }));
    setFormError('');
  }

  function create(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const draft = draftFrom(form);
    if (!draft.ok) {
      setStatus('');
      setFormError(draft.message);
      return;
    }
    setFormError('');
    setError('');
    setStatus('');
    setBusy(true);
    request('/coupons', { method: 'POST', body: draft.body }, couponSchema)
      .then((created) => {
        // The form clears with the save; the confirmation stays until the next change.
        setForm(EMPTY_FORM);
        setStatus(`Coupon ${created.code} is saved.`);
        setVersion((now) => now + 1);
      })
      .catch((failure: unknown) => {
        setFormError(couponErrorText(failure));
      })
      .finally(() => {
        setBusy(false);
      });
  }

  function switchOff(coupon: Coupon) {
    if (busy) return;
    setError('');
    setStatus('');
    setAsking('');
    setBusy(true);
    request(`/coupons/${coupon.id}`, { method: 'PATCH', body: { isActive: false } }, couponSchema)
      .then(() => {
        setVersion((now) => now + 1);
      })
      .catch((failure: unknown) => {
        setError(couponErrorText(failure));
      })
      .finally(() => {
        setBusy(false);
      });
  }

  const field = (key: keyof CouponForm, id: string, label: string, props: { type?: string; inputMode?: 'numeric'; className?: string; maxLength?: number }) => (
    <div>
      <label className={labelClass} htmlFor={id}>{label}</label>
      <input
        autoComplete="off"
        className={`${inputClass} ${props.className ?? ''}`}
        disabled={busy}
        id={id}
        inputMode={props.inputMode}
        maxLength={props.maxLength}
        onChange={(event) => { setField(key, event.target.value); }}
        type={props.type ?? 'text'}
        value={form[key]}
      />
    </div>
  );

  return (
    <div className="max-w-3xl space-y-4">
      <h1 className={pageTitleClass}>Coupons</h1>

      <section aria-labelledby="new-coupon-heading" className={cardClass}>
        <h2 className={headingClass} id="new-coupon-heading">New coupon</h2>
        <form className="mt-4 space-y-4" noValidate onSubmit={create}>
          {field('code', 'coupon-code', 'Code', { className: 'uppercase', maxLength: 40 })}
          {field('percentOff', 'coupon-percent', 'Percent off (1 to 100)', { inputMode: 'numeric', maxLength: 3 })}
          {field('startsOn', 'coupon-starts', 'Start date (optional)', { type: 'date' })}
          {field('expiresOn', 'coupon-expires', 'Expiry date', { type: 'date' })}
          {field('maxUses', 'coupon-max-uses', 'Total uses allowed', { inputMode: 'numeric', maxLength: 7 })}
          <p className={hintClass}>Each cafe can use a code once. The code is saved in capitals.</p>
          <button className={primaryButtonClass} disabled={busy} type="submit">
            {busy ? 'Saving' : 'Create coupon'}
          </button>
          {formError !== '' && <p className={errorClass} role="alert">{formError}</p>}
          {status !== '' && <p className={statusClass} role="status">{status}</p>}
        </form>
      </section>

      <section aria-labelledby="coupon-list-heading" className={cardClass}>
        <h2 className={headingClass} id="coupon-list-heading">All coupons</h2>
        {error !== '' && <p className={errorClass} role="alert">{error}</p>}
        {coupons === null && error === '' && <p className="mt-2 text-ink-muted">Loading</p>}
        {coupons?.length === 0 && <p className="mt-2 text-ink-muted">No coupons yet.</p>}
        <ul className="mt-2 space-y-3">
          {coupons?.map((coupon) => (
            <li aria-label={coupon.code} className="border-t border-border pt-3" key={coupon.id}>
              <div className="flex flex-wrap items-center gap-2">
                <p className="mr-auto font-mono font-bold text-ink">{coupon.code}</p>
                <span className={coupon.isActive ? tagOnClass : tagOffClass}>
                  {coupon.isActive ? 'Active' : 'Switched off'}
                </span>
              </div>
              <p className="mt-1 text-sm text-ink">
                {coupon.percentOff}% off · {coupon.startsOn === null ? 'no start date' : `from ${longDay(coupon.startsOn)}`} · expires{' '}
                {longDay(coupon.expiresOn)}
              </p>
              <p className="mt-1 text-sm text-ink-muted">
                Used {coupon.usedCount} of {coupon.maxUses}. Reserved {coupon.reservedCount} until paid.
              </p>
              {coupon.isActive &&
                (asking === coupon.id ? (
                  <div className="mt-3 flex flex-wrap items-center gap-2">
                    <span className="text-sm text-ink">Cafes can no longer use {coupon.code}. This cannot be undone.</span>
                    <button className={dangerButtonClass} disabled={busy} onClick={() => { switchOff(coupon); }} type="button">
                      Yes, switch off
                    </button>
                    <button className={secondaryButtonClass} disabled={busy} onClick={() => { setAsking(''); }} type="button">
                      Keep on
                    </button>
                  </div>
                ) : (
                  <button className={`mt-3 ${secondaryButtonClass}`} disabled={busy} onClick={() => { setAsking(coupon.id); }} type="button">
                    Switch off
                  </button>
                ))}
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}
