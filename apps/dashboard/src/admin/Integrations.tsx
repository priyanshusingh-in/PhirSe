import { useCallback, useEffect, useRef, useState } from 'react';
import {
  SECRET_NAMES,
  sarvamSettingsSchema,
  secretsListResponseSchema,
  type IntegrationSecret,
  type SarvamSettings as SarvamSettingsShape,
} from '@phirse/shared';

import { SarvamSettings } from './SarvamSettings';
import { SecretRow } from './SecretRow';
import { TestButton } from './TestButton';
import { useAdminRequest } from './session';

type LoadState =
  | { kind: 'loading' }
  | { kind: 'failed' }
  | { kind: 'ready'; secrets: IntegrationSecret[]; settings: SarvamSettingsShape };

const cardClass = 'rounded-md border border-border bg-surface p-6';
const headingClass = 'text-xl font-bold text-ink';
const secondaryButtonClass =
  'inline-flex min-h-11 items-center justify-center rounded-md border border-control bg-surface px-4 text-sm font-semibold text-ink hover:bg-canvas disabled:cursor-not-allowed disabled:text-control';

export function Integrations() {
  const request = useAdminRequest();
  const [loadState, setLoadState] = useState<LoadState>({ kind: 'loading' });
  const [loadBusy, setLoadBusy] = useState(false);
  const [reloadError, setReloadError] = useState(false);
  const mountedRef = useRef(true);
  const hasLoadedRef = useRef(false);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const load = useCallback(async () => {
    setLoadBusy(true);
    try {
      const [secretsBody, settings] = await Promise.all([
        request('/integrations/secrets', {}, secretsListResponseSchema),
        request('/integrations/sarvam', {}, sarvamSettingsSchema),
      ]);
      // The contract is always the six secrets in this fixed order; anything
      // else is a bad body and must show the load failure, not a half page.
      const inOrder =
        secretsBody.secrets.length === SECRET_NAMES.length &&
        secretsBody.secrets.every((item, index) => item.keyName === SECRET_NAMES[index]);
      if (!inOrder) throw new Error('Unexpected secrets list');
      if (mountedRef.current) {
        hasLoadedRef.current = true;
        setReloadError(false);
        setLoadState({ kind: 'ready', secrets: secretsBody.secrets, settings });
      }
    } catch {
      if (mountedRef.current) {
        // A failed reload after a successful change keeps the page and its
        // "Saved." lines; only a failed first load replaces the page.
        if (hasLoadedRef.current) {
          setReloadError(true);
        } else {
          setLoadState({ kind: 'failed' });
        }
      }
    } finally {
      if (mountedRef.current) setLoadBusy(false);
    }
  }, [request]);

  useEffect(() => {
    void load();
  }, [load]);

  const ready = loadState.kind === 'ready' ? loadState : null;

  const sarvamKey = ready?.secrets.find((s) => s.keyName === 'SARVAM_API_KEY');
  const razorpayKeyId = ready?.secrets.find((s) => s.keyName === 'RAZORPAY_KEY_ID');
  const razorpayKeySecret = ready?.secrets.find((s) => s.keyName === 'RAZORPAY_KEY_SECRET');

  const sarvamConfigured = sarvamKey?.configured ?? false;
  const razorpayReady = (razorpayKeyId?.configured ?? false) && (razorpayKeySecret?.configured ?? false);

  function byName(name: string): IntegrationSecret | undefined {
    return ready?.secrets.find((s) => s.keyName === name);
  }

  const sarvamSettings = ready?.settings;

  return (
    <div data-screen={loadState.kind}>
      <h1 className="text-2xl font-bold text-ink">AI and integrations</h1>
      <p className="mt-2 text-ink-muted">
        Keys are saved encrypted and cannot be shown again. To change a key, save a new one.
      </p>

      {loadState.kind === 'loading' && <p className="mt-2 text-ink-muted">Loading</p>}

      {loadState.kind === 'failed' && (
        <section className={`${cardClass} mt-4 max-w-xl`}>
          <p className="text-ink-muted">Could not reach PhirSe. Check your connection and try again.</p>
          <button
            className={`mt-4 ${secondaryButtonClass}`}
            disabled={loadBusy}
            onClick={() => {
              void load();
            }}
            type="button"
          >
            {loadBusy ? 'Trying again' : 'Try again'}
          </button>
        </section>
      )}

      {ready !== null && sarvamSettings !== undefined && (
        <div className="mt-4 space-y-4">
          <SarvamSettings
            sarvamKeyConfigured={sarvamConfigured}
            settings={sarvamSettings}
            onSaved={() => {
              void load();
            }}
          />

          {reloadError && (
            <section className={`${cardClass} max-w-xl`}>
              <p className="text-sm text-danger" role="alert">
                Could not reach PhirSe. Check your connection and try again.
              </p>
              <button
                className={`mt-4 ${secondaryButtonClass}`}
                disabled={loadBusy}
                onClick={() => {
                  void load();
                }}
                type="button"
              >
                {loadBusy ? 'Trying again' : 'Try again'}
              </button>
            </section>
          )}

          <section aria-labelledby="sarvam-keys-heading" className={cardClass}>
            <h2 className={headingClass} id="sarvam-keys-heading">
              Sarvam AI keys
            </h2>
            {byName('SARVAM_API_KEY') !== undefined && (
              <SecretRow
                item={byName('SARVAM_API_KEY') as IntegrationSecret}
                onChanged={() => {
                  void load();
                }}
              />
            )}
            <TestButton
              disabledText="Save the key first."
              enabled={sarvamConfigured}
              vendor="sarvam"
            />
          </section>

          <section aria-labelledby="meta-keys-heading" className={cardClass}>
            <h2 className={headingClass} id="meta-keys-heading">
              Meta WhatsApp keys
            </h2>
            <p className="mt-2 text-ink-muted">No connection test yet.</p>
            {byName('META_WABA_TOKEN') !== undefined && (
              <SecretRow
                item={byName('META_WABA_TOKEN') as IntegrationSecret}
                onChanged={() => {
                  void load();
                }}
              />
            )}
            {byName('META_APP_SECRET') !== undefined && (
              <SecretRow
                item={byName('META_APP_SECRET') as IntegrationSecret}
                onChanged={() => {
                  void load();
                }}
              />
            )}
          </section>

          <section aria-labelledby="razorpay-keys-heading" className={cardClass}>
            <h2 className={headingClass} id="razorpay-keys-heading">
              Razorpay keys
            </h2>
            {byName('RAZORPAY_KEY_ID') !== undefined && (
              <SecretRow
                item={byName('RAZORPAY_KEY_ID') as IntegrationSecret}
                onChanged={() => {
                  void load();
                }}
              />
            )}
            {byName('RAZORPAY_KEY_SECRET') !== undefined && (
              <SecretRow
                item={byName('RAZORPAY_KEY_SECRET') as IntegrationSecret}
                onChanged={() => {
                  void load();
                }}
              />
            )}
            {byName('RAZORPAY_WEBHOOK_SECRET') !== undefined && (
              <SecretRow
                item={byName('RAZORPAY_WEBHOOK_SECRET') as IntegrationSecret}
                onChanged={() => {
                  void load();
                }}
              />
            )}
            <TestButton
              disabledText="Save the key ID and key secret first."
              enabled={razorpayReady}
              vendor="razorpay"
            />
          </section>
        </div>
      )}
    </div>
  );
}
