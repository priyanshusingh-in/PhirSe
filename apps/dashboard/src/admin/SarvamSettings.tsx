import { useEffect, useState, type SubmitEvent } from 'react';
import {
  SARVAM_MODELS,
  sarvamSettingsPatchSchema,
  sarvamSettingsSchema,
  type SarvamModel,
  type SarvamSettings as SarvamSettingsShape,
} from '@phirse/shared';

import { adminErrorText } from './errors';
import { useAdminRequest } from './session';

interface SarvamSettingsProps {
  settings: SarvamSettingsShape;
  sarvamKeyConfigured: boolean;
  onSaved: () => void;
}

const cardClass = 'rounded-md border border-border bg-surface p-6';
const headingClass = 'text-xl font-bold text-ink';
const labelClass = 'block text-sm font-semibold text-ink';
const inputClass =
  'mt-1 w-full min-h-11 rounded-sm border border-control bg-surface px-3 py-2 text-base text-ink';
const primaryButtonClass =
  'inline-flex min-h-11 items-center justify-center rounded-sm bg-brand px-4 text-sm font-semibold text-surface hover:bg-brand-hover disabled:cursor-not-allowed disabled:bg-control';
const errorClass = 'mt-3 text-sm text-danger';

interface Fields {
  model: SarvamModel;
  dailyLimitPerTenant: string;
  enabled: boolean;
}

function fieldsOf(settings: SarvamSettingsShape): Fields {
  return {
    model: settings.model,
    dailyLimitPerTenant: String(settings.dailyLimitPerTenant),
    enabled: settings.enabled,
  };
}

export function SarvamSettings({ settings, sarvamKeyConfigured, onSaved }: SarvamSettingsProps) {
  const request = useAdminRequest();
  const [fields, setFields] = useState<Fields>(() => fieldsOf(settings));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [status, setStatus] = useState<string | null>(null);

  // Reset the fields when the saved settings change, but keep a "Saved." line
  // set by this form: the reload after a successful save must not erase it.
  useEffect(() => {
    setFields(fieldsOf(settings));
  }, [settings]);

  const savedFields = fieldsOf(settings);
  const dirty =
    fields.model !== savedFields.model ||
    fields.dailyLimitPerTenant.trim() !== savedFields.dailyLimitPerTenant ||
    fields.enabled !== savedFields.enabled;

  const checkboxDisabled = !sarvamKeyConfigured && !settings.enabled;

  const describedBy = error !== null ? 'sarvam-settings-error' : undefined;

  function setField<K extends keyof Fields>(key: K, value: Fields[K]) {
    setFields((current) => ({ ...current, [key]: value }));
    setError(null);
    setStatus(null);
  }

  async function submit(event: SubmitEvent) {
    event.preventDefault();
    if (busy) return;
    setError(null);
    setStatus(null);

    const patch: Record<string, unknown> = {};
    if (fields.model !== savedFields.model) patch['model'] = fields.model;
    const limitText = fields.dailyLimitPerTenant.trim();
    if (limitText !== savedFields.dailyLimitPerTenant) {
      patch['dailyLimitPerTenant'] = Number(limitText);
    }
    if (fields.enabled !== savedFields.enabled) patch['enabled'] = fields.enabled;

    if (Object.keys(patch).length === 0) {
      return;
    }

    const parsedPatch = sarvamSettingsPatchSchema.safeParse(patch);
    if (!parsedPatch.success) {
      setError('Check the fields and try again.');
      return;
    }

    setBusy(true);
    try {
      await request('/integrations/sarvam', { method: 'PATCH', body: parsedPatch.data }, sarvamSettingsSchema);
      setStatus('Saved.');
      onSaved();
    } catch (err) {
      setError(adminErrorText(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <section aria-labelledby="sarvam-settings-heading" className={cardClass}>
      <h2 className={headingClass} id="sarvam-settings-heading">
        Sarvam AI
      </h2>
      <form aria-describedby={describedBy} className="mt-4" noValidate onSubmit={(event) => { void submit(event); }}>
        <label className={labelClass} htmlFor="sarvam-model">
          Model
        </label>
        <select
          aria-describedby={describedBy}
          aria-invalid={error !== null}
          className={inputClass}
          id="sarvam-model"
          onChange={(event) => { setField('model', event.target.value as SarvamModel); }}
          value={fields.model}
        >
          {SARVAM_MODELS.map((model) => (
            <option key={model} value={model}>
              {model}
            </option>
          ))}
        </select>
        <p className="mt-1 text-sm text-ink-muted">
          sarvam-105b is the general model with reasoning off. sarvam-105b-conversations writes crisp, colloquial Hindi
          and Hinglish.
        </p>

        <label className={`${labelClass} mt-4`} htmlFor="sarvam-limit">
          Daily AI copy limit per cafe
        </label>
        <input
          aria-describedby={describedBy}
          aria-invalid={error !== null}
          autoComplete="off"
          className={inputClass}
          id="sarvam-limit"
          inputMode="numeric"
          onChange={(event) => { setField('dailyLimitPerTenant', event.target.value); }}
          type="text"
          value={fields.dailyLimitPerTenant}
        />

        <div className="mt-4">
          <label className={`${labelClass} flex min-h-11 cursor-pointer items-center gap-2`}>
            <input
              aria-describedby={checkboxDisabled ? 'sarvam-enabled-help' : describedBy}
              aria-invalid={error !== null}
              checked={fields.enabled}
              className="h-5 w-5 accent-brand"
              disabled={checkboxDisabled || busy}
              onChange={(event) => { setField('enabled', event.target.checked); }}
              type="checkbox"
            />
            Turn Sarvam on
          </label>
          {checkboxDisabled && (
            <p className="mt-1 text-sm text-ink-muted" id="sarvam-enabled-help">
              Save the Sarvam API key first.
            </p>
          )}
        </div>

        {error !== null && (
          <p className={errorClass} id="sarvam-settings-error" role="alert">
            {error}
          </p>
        )}
        {status !== null && (
          <p className="mt-3 text-sm text-ink-muted" role="status">
            {status}
          </p>
        )}

        <button className={`mt-4 ${primaryButtonClass}`} disabled={!dirty || busy} type="submit">
          {busy ? 'Saving' : 'Save Sarvam settings'}
        </button>
      </form>
    </section>
  );
}
