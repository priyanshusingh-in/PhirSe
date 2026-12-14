import { useState } from 'react';
import { integrationTestResultSchema, type IntegrationTestResult } from '@phirse/shared';

import { AdminApiError } from './api';
import { adminErrorText } from './errors';
import { useAdminRequest } from './session';

interface TestButtonProps {
  vendor: 'sarvam' | 'razorpay';
  enabled: boolean;
  disabledText: string | null;
}

const secondaryButtonClass =
  'inline-flex min-h-11 items-center justify-center rounded-md border border-control bg-surface px-4 text-sm font-semibold text-ink hover:bg-canvas disabled:cursor-not-allowed disabled:text-control';

function resultText(vendor: 'sarvam' | 'razorpay', result: IntegrationTestResult): string {
  const isSarvam = vendor === 'sarvam';
  if (result.ok) {
    return isSarvam ? 'Connected. Sarvam accepted the key.' : 'Connected. Razorpay accepted the keys.';
  }
  switch (result.reason) {
    case 'REJECTED_KEY':
      return isSarvam
        ? 'Sarvam refused the key. Check it and save it again.'
        : 'Razorpay refused the keys. Check them and save them again.';
    case 'VENDOR_LIMIT':
      return isSarvam
        ? 'Sarvam is limiting requests. Try again in a few minutes.'
        : 'Razorpay is limiting requests. Try again in a few minutes.';
    case 'UNREACHABLE':
      return isSarvam ? 'Could not reach Sarvam. Try again.' : 'Could not reach Razorpay. Try again.';
    case 'UNEXPECTED_RESPONSE':
      return isSarvam
        ? 'Sarvam answered in a way we did not expect. Try again later.'
        : 'Razorpay answered in a way we did not expect. Try again later.';
    default:
      return 'Something went wrong. Try again.';
  }
}

export function TestButton({ vendor, enabled, disabledText }: TestButtonProps) {
  const request = useAdminRequest();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [statusText, setStatusText] = useState<string | null>(null);

  const label = vendor === 'sarvam' ? 'Test Sarvam connection' : 'Test Razorpay connection';
  const errorId = vendor === 'sarvam' ? 'sarvam-test-error' : 'razorpay-test-error';
  const describedBy = error !== null ? errorId : undefined;

  async function handleClick() {
    if (busy || !enabled) return;
    setError(null);
    setBusy(true);
    try {
      const path = vendor === 'sarvam' ? '/integrations/sarvam/test' : '/integrations/razorpay/test';
      const result = await request(path, { method: 'POST' }, integrationTestResultSchema);
      setStatusText(resultText(vendor, result));
    } catch (err) {
      if (err instanceof AdminApiError && err.code === 'UNAUTHENTICATED') {
        // session ended; useAdminRequest already redirected; still show error? The page will sign out, so error area may not be seen. Keep mapping.
      }
      setStatusText(null);
      setError(adminErrorText(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="mt-4">
      <button
        aria-describedby={describedBy}
        className={secondaryButtonClass}
        disabled={busy || !enabled}
        onClick={() => { void handleClick(); }}
        type="button"
      >
        {busy ? 'Testing' : label}
      </button>
      {!enabled && disabledText !== null && <p className="mt-1 text-sm text-ink-muted">{disabledText}</p>}
      {error !== null && (
        <p className="mt-2 text-sm text-danger" id={errorId} role="alert">
          {error}
        </p>
      )}
      {statusText !== null && (
        <p className="mt-2 text-sm text-ink-muted" role="status">
          {statusText}
        </p>
      )}
    </div>
  );
}
