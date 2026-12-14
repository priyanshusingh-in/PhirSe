import { useState } from 'react';
import {
  integrationSecretSchema,
  putSecretRequestSchema,
  type IntegrationSecret,
} from '@phirse/shared';

import { AdminApiError } from './api';
import { ConfirmDialog } from './ConfirmDialog';
import { adminErrorText } from './errors';
import { useAdminRequest } from './session';

interface SecretRowProps {
  item: IntegrationSecret;
  onChanged: () => void;
}

const labelClass = 'block text-sm font-semibold text-ink';
const inputClass =
  'mt-1 w-full min-h-11 rounded-md border border-control bg-surface px-3 py-2 text-base text-ink';
const primaryButtonClass =
  'inline-flex min-h-11 items-center justify-center rounded-md bg-brand px-4 text-sm font-semibold text-surface hover:bg-brand-hover disabled:cursor-not-allowed disabled:bg-control';
const errorClass = 'mt-3 text-sm text-danger';

export function SecretRow({ item, onChanged }: SecretRowProps) {
  const request = useAdminRequest();
  const [value, setValue] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [status, setStatus] = useState<string | null>(null);
  const [dialogOpen, setDialogOpen] = useState(false);

  // Clear value when the secret is saved elsewhere (future reload will provide new item).
  // We also clear the status line after a new item arrives so old "Saved." doesn't linger inappropriately? Spec says after success a status line appears in the row. It should remain until next action? We'll clear error/status on value change.

  const isConfigured = item.configured;
  const inputId = `secret-${item.keyName}`;
  const errorId = `${inputId}-error`;
  const describedBy = error !== null ? errorId : undefined;

  function onInputChange(next: string) {
    setValue(next);
    if (error !== null) setError(null);
    if (status !== null) setStatus(null);
    if (dialogOpen) setDialogOpen(false);
  }

  async function doPut(toSend: string) {
    setBusy(true);
    setError(null);
    setStatus(null);
    try {
      const parsed = putSecretRequestSchema.safeParse({ keyName: item.keyName, value: toSend });
      if (!parsed.success) {
        setError('Check the value and try again.');
        setBusy(false);
        return;
      }
      await request('/integrations/secrets', { method: 'PUT', body: parsed.data }, integrationSecretSchema);
      if (dialogOpen) setDialogOpen(false);
      setValue('');
      setStatus('Saved.');
      onChanged();
    } catch (err) {
      if (err instanceof AdminApiError && err.code === 'UNAUTHENTICATED') {
        setValue('');
      }
      if (dialogOpen) setDialogOpen(false);
      setError(adminErrorText(err));
    } finally {
      setBusy(false);
    }
  }

  function handleClick() {
    if (busy) return;
    const trimmed = value.trim();
    // quick client check so empty shows disabled anyway; still validate
    const parsed = putSecretRequestSchema.safeParse({ keyName: item.keyName, value: trimmed });
    if (!parsed.success) {
      setError('Check the value and try again.');
      return;
    }
    if (isConfigured) {
      setDialogOpen(true);
    } else {
      void doPut(trimmed);
    }
  }

  function handleConfirm() {
    const trimmed = value.trim();
    void doPut(trimmed);
  }

  function handleCancel() {
    setDialogOpen(false);
  }

  // When dialog opens, focus is handled by ConfirmDialog (Cancel).
  // We keep value untouched on cancel.

  return (
    <div className="mt-4 first:mt-0 border-b border-border pb-4 last:border-b-0 last:pb-0">
      <div className="flex flex-wrap items-center gap-2">
        <span className="font-mono text-sm text-ink">{item.keyName}</span>
        {isConfigured ? (
          <>
            <span className="rounded-sm bg-leaf px-2 py-1 text-sm font-semibold text-brand">Saved</span>
            {item.maskedHint !== null && (
              <span className="font-mono text-sm text-ink-muted">{item.maskedHint}</span>
            )}
          </>
        ) : (
          <span className="rounded-sm border border-border bg-canvas px-2 py-1 text-sm font-semibold text-ink-muted">
            Not saved
          </span>
        )}
      </div>

      <div className="mt-2">
        <label className={labelClass} htmlFor={inputId}>
          New value for {item.keyName}
        </label>
        <input
          aria-describedby={describedBy}
          aria-invalid={error !== null}
          autoComplete="off"
          className={inputClass}
          disabled={busy}
          id={inputId}
          onChange={(event) => { onInputChange(event.target.value); }}
          type="password"
          value={value}
        />
      </div>

      <button
        aria-label={`${isConfigured ? 'Replace' : 'Save'} ${item.keyName}`}
        className={`mt-3 ${primaryButtonClass}`}
        disabled={busy || value.trim() === ''}
        onClick={handleClick}
        type="button"
      >
        {busy ? 'Saving' : isConfigured ? 'Replace' : 'Save'}
      </button>

      {error !== null && (
        <p className={errorClass} id={errorId} role="alert">
          {error}
        </p>
      )}
      {status !== null && (
        <p className="mt-3 text-sm text-ink-muted" role="status">
          {status}
        </p>
      )}

      <ConfirmDialog
        busy={busy}
        busyLabel="Replacing"
        confirmLabel="Replace key"
        heading="Replace this key?"
        onCancel={handleCancel}
        onConfirm={handleConfirm}
        open={dialogOpen}
        text="The saved key stops being used as soon as you confirm. This cannot be undone."
      />
    </div>
  );
}
