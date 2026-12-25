import { useCallback, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router';
import {
  adminOverviewSchema,
  adminPlatformConfigSchema,
  type AdminOverview,
  type AdminPlatformConfig,
} from '@phirse/shared';

import { ComingSoonForm } from './ComingSoonForm';
import { ConfirmDialog } from '../shared/ConfirmDialog';
import { adminErrorText } from './errors';
import { useAdminRequest } from './session';

type LoadState =
  | { kind: 'loading' }
  | { kind: 'failed' }
  | { kind: 'ready'; config: AdminPlatformConfig; overview: AdminOverview };

type DialogKind = 'go-live' | 'close';

const cardClass = 'rounded-md border border-border bg-surface p-6';
const primaryButtonClass =
  'inline-flex min-h-11 items-center justify-center rounded-sm bg-brand px-4 text-sm font-semibold text-surface hover:bg-brand-hover disabled:cursor-not-allowed disabled:bg-control';
const secondaryButtonClass =
  'inline-flex min-h-11 items-center justify-center rounded-sm border border-control bg-surface px-4 text-sm font-semibold text-ink hover:bg-canvas disabled:cursor-not-allowed disabled:text-control';
const dangerButtonClass =
  'inline-flex min-h-11 items-center justify-center rounded-sm bg-danger px-4 text-sm font-semibold text-surface hover:bg-danger disabled:cursor-not-allowed disabled:bg-control';
const liveTagClass = 'rounded-sm bg-leaf px-2 py-1 text-sm font-semibold text-brand';
const closedTagClass = 'rounded-sm border border-border bg-canvas px-2 py-1 text-sm font-semibold text-ink-muted';
const errorClass = 'mt-3 text-sm text-danger';

const COUNT_ROWS: Array<{ label: string; value: (kpis: AdminOverview['kpis']) => number }> = [
  { label: 'Active cafes', value: (kpis) => kpis.activeTenants },
  { label: 'Suspended cafes', value: (kpis) => kpis.suspendedTenants },
  { label: 'Players', value: (kpis) => kpis.players },
  { label: 'Games completed', value: (kpis) => kpis.gameSessionsCompleted },
  { label: 'Vouchers issued', value: (kpis) => kpis.vouchersIssued },
  { label: 'Vouchers redeemed', value: (kpis) => kpis.vouchersRedeemed },
  { label: 'OTP codes verified in the last 30 days', value: (kpis) => kpis.otpVerifiedLast30Days },
];

/**
 * The Launch gate page: platform status with the audited switch, the readiness
 * checklist, the Coming Soon texts form and the platform counts. Every read and
 * write goes through `useAdminRequest`, so a 401 ends the session (sign-in screen
 * with the "Your session ended" note). The page never calls `/v1/platform/status`.
 */
export function LaunchGate() {
  const request = useAdminRequest();
  const [loadState, setLoadState] = useState<LoadState>({ kind: 'loading' });
  const [loadBusy, setLoadBusy] = useState(false);
  const [dialog, setDialog] = useState<DialogKind | null>(null);
  const [switchBusy, setSwitchBusy] = useState(false);
  const [switchError, setSwitchError] = useState<string | null>(null);
  const [statusLine, setStatusLine] = useState<string | null>(null);
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const load = useCallback(async () => {
    setLoadBusy(true);
    try {
      const [config, overview] = await Promise.all([
        request('/platform/config', {}, adminPlatformConfigSchema),
        request('/overview', {}, adminOverviewSchema),
      ]);
      if (mountedRef.current) setLoadState({ kind: 'ready', config, overview });
    } catch {
      if (mountedRef.current) setLoadState({ kind: 'failed' });
    } finally {
      if (mountedRef.current) setLoadBusy(false);
    }
  }, [request]);

  useEffect(() => {
    void load();
  }, [load]);

  async function confirmSwitch() {
    if (dialog === null) return;
    const live = dialog === 'go-live';
    setSwitchError(null);
    setSwitchBusy(true);
    try {
      await request(
        '/platform/config',
        { method: 'PATCH', body: { isPlatformLive: live } },
        adminPlatformConfigSchema,
      );
      setDialog(null);
      setStatusLine(live ? 'The platform is live.' : 'The platform is closed.');
      await load();
    } catch (error) {
      setDialog(null);
      setSwitchError(adminErrorText(error));
    } finally {
      setSwitchBusy(false);
    }
  }

  const ready = loadState.kind === 'ready' ? loadState : null;
  const live = ready?.config.isPlatformLive ?? false;
  const pricingConfigured = ready?.overview.readiness.pricingConfigured ?? false;

  return (
    <div data-screen={loadState.kind}>
      <h1 className="text-2xl font-bold text-ink">Launch gate</h1>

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

      {ready !== null && (
        <div className="mt-4 space-y-4">
          <section aria-labelledby="platform-status-heading" className={cardClass}>
            <h2 className="text-xl font-bold text-ink" id="platform-status-heading">
              Platform status
            </h2>
            <p className="mt-2">
              {live ? (
                <span className={liveTagClass}>Live</span>
              ) : (
                <span className={closedTagClass}>Closed</span>
              )}
            </p>
            <p className="mt-2 text-ink-muted">
              {live
                ? 'Live. Players and cafe owners can use PhirSe.'
                : 'Closed. Players and cafe owners see the Coming Soon screens.'}
            </p>
            {live ? (
              <button
                aria-describedby={switchError === null ? undefined : 'switch-error'}
                className={`mt-4 ${dangerButtonClass}`}
                disabled={switchBusy}
                onClick={() => {
                  setSwitchError(null);
                  setDialog('close');
                }}
                type="button"
              >
                Close platform
              </button>
            ) : (
              <>
                <button
                  aria-describedby={switchError === null ? undefined : 'switch-error'}
                  className={`mt-4 ${primaryButtonClass}`}
                  disabled={!pricingConfigured || switchBusy}
                  onClick={() => {
                    setSwitchError(null);
                    setDialog('go-live');
                  }}
                  type="button"
                >
                  Go live
                </button>
                {!pricingConfigured && (
                  <Link
                    className="mt-2 inline-block text-sm font-semibold text-brand hover:text-brand-hover"
                    to="/admin/pricing"
                  >
                    Set pricing before going live.
                  </Link>
                )}
              </>
            )}
            {switchError !== null && (
              <p className={errorClass} id="switch-error" role="alert">
                {switchError}
              </p>
            )}
            {statusLine !== null && (
              <p className="mt-3 text-sm text-ink-muted" role="status">
                {statusLine}
              </p>
            )}
          </section>

          <section aria-labelledby="readiness-heading" className={cardClass}>
            <h2 className="text-xl font-bold text-ink" id="readiness-heading">
              Readiness
            </h2>
            <dl className="mt-2 space-y-1">
              <div className="flex justify-between gap-4">
                <dt className="text-ink-muted">Pricing</dt>
                <dd className="font-semibold text-ink">
                  {ready.overview.readiness.pricingConfigured ? 'Set' : 'Not set'}
                </dd>
              </div>
              <div className="flex justify-between gap-4">
                <dt className="text-ink-muted">Saved secrets</dt>
                <dd className="font-mono text-ink">
                  {ready.overview.readiness.secretsConfigured.length > 0
                    ? ready.overview.readiness.secretsConfigured.join(', ')
                    : 'None yet'}
                </dd>
              </div>
            </dl>
          </section>

          <ComingSoonForm
            config={ready.config}
            onSaved={() => {
              void load();
            }}
          />

          <section aria-labelledby="counts-heading" className={cardClass}>
            <h2 className="text-xl font-bold text-ink" id="counts-heading">
              Platform counts
            </h2>
            <dl className="mt-2 space-y-1">
              {COUNT_ROWS.map((row) => (
                <div className="flex justify-between gap-4" key={row.label}>
                  <dt className="text-ink-muted">{row.label}</dt>
                  <dd className="text-right font-mono text-ink">{String(row.value(ready.overview.kpis))}</dd>
                </div>
              ))}
            </dl>
          </section>
        </div>
      )}

      <ConfirmDialog
        busy={switchBusy}
        busyLabel={dialog === 'go-live' ? 'Going live' : 'Closing'}
        confirmLabel={dialog === 'go-live' ? 'Go live' : 'Close platform'}
        danger={dialog === 'close'}
        heading={dialog === 'go-live' ? 'Go live?' : 'Close the platform?'}
        onCancel={() => {
          setDialog(null);
        }}
        onConfirm={() => {
          void confirmSwitch();
        }}
        open={dialog !== null}
        text={
          dialog === 'go-live'
            ? 'Players and cafe owners can use PhirSe as soon as you confirm.'
            : 'Players and cafe owners see the Coming Soon screens as soon as you confirm. Super-Admin stays available.'
        }
      />
    </div>
  );
}
