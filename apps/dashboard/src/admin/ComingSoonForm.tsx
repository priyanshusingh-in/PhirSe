import { useEffect, useState, type SubmitEvent } from 'react';
import {
  adminPlatformConfigPatchSchema,
  adminPlatformConfigSchema,
  type AdminPlatformConfig,
} from '@phirse/shared';

import { adminErrorText } from './errors';
import { useAdminRequest } from './session';

interface ComingSoonFormProps {
  config: AdminPlatformConfig;
  /** Called after a successful save so the page reloads what the server says. */
  onSaved: () => void;
}

const cardClass = 'rounded-md border border-border bg-surface p-6';
const labelClass = 'block text-sm font-semibold text-ink';
const inputClass =
  'mt-1 w-full min-h-11 rounded-sm border border-control bg-surface px-3 py-2 text-base text-ink';
const textareaClass = `${inputClass} resize-y`;
const primaryButtonClass =
  'inline-flex min-h-11 items-center justify-center rounded-sm bg-brand px-4 text-sm font-semibold text-surface hover:bg-brand-hover disabled:cursor-not-allowed disabled:bg-control';
const errorClass = 'mt-3 text-sm text-danger';

interface Fields {
  playerComingSoonHeadline: string;
  playerComingSoonSubtext: string;
  partnerComingSoonHeadline: string;
  partnerComingSoonSubtext: string;
  supportEmail: string;
  grievanceName: string;
  grievanceEmail: string;
}

function fieldsOf(config: AdminPlatformConfig): Fields {
  return {
    playerComingSoonHeadline: config.playerComingSoonHeadline,
    playerComingSoonSubtext: config.playerComingSoonSubtext,
    partnerComingSoonHeadline: config.partnerComingSoonHeadline,
    partnerComingSoonSubtext: config.partnerComingSoonSubtext,
    supportEmail: config.supportEmail,
    grievanceName: config.grievanceName,
    grievanceEmail: config.grievanceEmail,
  };
}

/**
 * The Coming Soon texts form. Local state only; nothing is sent on every keystroke.
 * On submit only the fields that differ from the saved config are sent, after a
 * client-side check with the shared patch schema.
 */
export function ComingSoonForm({ config, onSaved }: ComingSoonFormProps) {
  const request = useAdminRequest();
  const [fields, setFields] = useState<Fields>(() => fieldsOf(config));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);

  // When the saved config changes (after a save and reload), reset the fields to it. The status line is left alone:
  // the save that triggered the reload set it.
  useEffect(() => {
    setFields(fieldsOf(config));
  }, [config]);

  const savedFields = fieldsOf(config);
  const dirty = (Object.keys(fields) as Array<keyof Fields>).some(
    (key) => fields[key].trim() !== savedFields[key].trim(),
  );
  const describedBy = error === null ? undefined : 'coming-soon-error';

  async function submit(event: SubmitEvent) {
    event.preventDefault();
    setError(null);
    setSaved(false);

    const patch: Record<string, string> = {};
    for (const key of Object.keys(fields) as Array<keyof Fields>) {
      const value = fields[key].trim();
      if (value !== savedFields[key].trim()) patch[key] = value;
    }
    const parsed = adminPlatformConfigPatchSchema.safeParse(patch);
    if (!parsed.success) {
      setError('Check the fields and try again.');
      return;
    }

    setBusy(true);
    try {
      await request('/platform/config', { method: 'PATCH', body: parsed.data }, adminPlatformConfigSchema);
      setSaved(true);
      onSaved();
    } catch (error_) {
      setError(adminErrorText(error_));
    } finally {
      setBusy(false);
    }
  }

  function setField(key: keyof Fields, value: string) {
    setFields((current) => ({ ...current, [key]: value }));
  }

  return (
    <section aria-labelledby="coming-soon-heading" className={cardClass} data-testid="coming-soon-form">
      <h2 className="text-xl font-bold text-ink" id="coming-soon-heading">
        Coming Soon text
      </h2>
      <form className="mt-4" noValidate onSubmit={(event) => { void submit(event); }}>
        <label className={labelClass} htmlFor="player-headline">
          Player headline
        </label>
        <input
          aria-describedby={describedBy}
          aria-invalid={error !== null}
          className={inputClass}
          id="player-headline"
          maxLength={80}
          onChange={(event) => { setField('playerComingSoonHeadline', event.target.value); }}
          type="text"
          value={fields.playerComingSoonHeadline}
        />

        <label className={`${labelClass} mt-4`} htmlFor="player-text">
          Player text
        </label>
        <textarea
          aria-describedby={describedBy}
          aria-invalid={error !== null}
          className={textareaClass}
          id="player-text"
          maxLength={240}
          onChange={(event) => { setField('playerComingSoonSubtext', event.target.value); }}
          rows={3}
          value={fields.playerComingSoonSubtext}
        />

        <label className={`${labelClass} mt-4`} htmlFor="partner-headline">
          Partner headline
        </label>
        <input
          aria-describedby={describedBy}
          aria-invalid={error !== null}
          className={inputClass}
          id="partner-headline"
          maxLength={80}
          onChange={(event) => { setField('partnerComingSoonHeadline', event.target.value); }}
          type="text"
          value={fields.partnerComingSoonHeadline}
        />

        <label className={`${labelClass} mt-4`} htmlFor="partner-text">
          Partner text
        </label>
        <textarea
          aria-describedby={describedBy}
          aria-invalid={error !== null}
          className={textareaClass}
          id="partner-text"
          maxLength={240}
          onChange={(event) => { setField('partnerComingSoonSubtext', event.target.value); }}
          rows={3}
          value={fields.partnerComingSoonSubtext}
        />

        <label className={`${labelClass} mt-4`} htmlFor="support-email">
          Support email
        </label>
        <input
          aria-describedby={describedBy}
          aria-invalid={error !== null}
          autoComplete="off"
          className={inputClass}
          id="support-email"
          onChange={(event) => { setField('supportEmail', event.target.value); }}
          type="email"
          value={fields.supportEmail}
        />

        <label className={`${labelClass} mt-4`} htmlFor="grievance-name">
          Grievance officer name (shown on the privacy page)
        </label>
        <input
          aria-describedby={describedBy}
          aria-invalid={error !== null}
          autoComplete="off"
          className={inputClass}
          id="grievance-name"
          maxLength={80}
          onChange={(event) => { setField('grievanceName', event.target.value); }}
          type="text"
          value={fields.grievanceName}
        />

        <label className={`${labelClass} mt-4`} htmlFor="grievance-email">
          Grievance officer email
        </label>
        <input
          aria-describedby={describedBy}
          aria-invalid={error !== null}
          autoComplete="off"
          className={inputClass}
          id="grievance-email"
          onChange={(event) => { setField('grievanceEmail', event.target.value); }}
          type="email"
          value={fields.grievanceEmail}
        />

        {error !== null && (
          <p className={errorClass} id="coming-soon-error" role="alert">
            {error}
          </p>
        )}
        {saved && (
          <p className="mt-3 text-sm text-ink-muted" role="status">
            Saved.
          </p>
        )}
        <button className={`mt-4 ${primaryButtonClass}`} disabled={!dirty || busy} type="submit">
          {busy ? 'Saving' : 'Save text'}
        </button>
      </form>
    </section>
  );
}
