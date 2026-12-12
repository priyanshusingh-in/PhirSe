import { useEffect, useState } from 'react';

import { MascotPlaceholder } from '../shared/MascotPlaceholder';
import { loadPartnerStatus, type PartnerStatus } from '../shared/status';
import { PartnerLayout } from './PartnerLayout';

const cardClass = 'rounded-md border border-border bg-surface p-6';
const headingClass = 'text-2xl font-bold text-ink';
const buttonClass =
  'inline-flex min-h-11 items-center justify-center rounded-md bg-brand px-4 text-sm font-semibold text-surface hover:bg-brand-hover disabled:cursor-not-allowed disabled:bg-control';

interface ScreenProps {
  busy: boolean;
  onRetry: () => void;
}

function LoadingScreen() {
  return (
    <section className="max-w-xl" data-screen="loading">
      <div className={cardClass}>
        <h1 className={headingClass}>Loading</h1>
      </div>
    </section>
  );
}

function ComingSoonScreen({
  headline,
  subtext,
  supportEmail,
}: Extract<PartnerStatus, { kind: 'coming-soon' }>) {
  return (
    <section className="max-w-xl" data-screen="coming-soon">
      <div className={cardClass}>
        <MascotPlaceholder />
        <h1 className={`mt-4 ${headingClass}`}>{headline}</h1>
        <p className="mt-2 text-ink-muted">{subtext}</p>
        <p className="mt-4">
          <a
            className="inline-flex min-h-11 items-center font-semibold text-brand underline underline-offset-2 hover:text-brand-hover"
            href={`mailto:${supportEmail}`}
          >
            Write to support
          </a>
        </p>
      </div>
    </section>
  );
}

function LiveScreen() {
  return (
    <section className="max-w-xl" data-screen="live">
      <div className={cardClass}>
        <h1 className={headingClass}>Sign-in opens soon</h1>
        <p className="mt-2 text-ink-muted">Your cafe account will be available here shortly.</p>
      </div>
    </section>
  );
}

function UnavailableScreen({ busy, onRetry }: ScreenProps) {
  return (
    <section className="max-w-xl" data-screen="unavailable">
      <div className={cardClass}>
        <h1 className={headingClass}>We could not reach PhirSe</h1>
        <p className="mt-2 text-ink-muted">Check your connection and try again.</p>
        <button className={`mt-4 ${buttonClass}`} disabled={busy} onClick={onRetry} type="button">
          {busy ? 'Trying again' : 'Try again'}
        </button>
      </div>
    </section>
  );
}

function Screen({ status, busy, onRetry }: { status: PartnerStatus } & ScreenProps) {
  switch (status.kind) {
    case 'loading':
      return <LoadingScreen />;
    case 'coming-soon':
      return <ComingSoonScreen {...status} />;
    case 'live':
      return <LiveScreen />;
    case 'unavailable':
      return <UnavailableScreen busy={busy} onRetry={onRetry} />;
  }
}

/** The partner area. The only place that asks the Launch Gate. */
export function PartnerArea() {
  const [status, setStatus] = useState<PartnerStatus>({ kind: 'loading' });
  const [attempt, setAttempt] = useState(0);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let cancelled = false;

    loadPartnerStatus()
      .then((next) => {
        if (!cancelled) {
          setStatus(next);
          setBusy(false);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setStatus({ kind: 'unavailable' });
          setBusy(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [attempt]);

  const retry = () => {
    setBusy(true);
    setAttempt((value) => value + 1);
  };

  return (
    <PartnerLayout>
      <Screen busy={busy} onRetry={retry} status={status} />
    </PartnerLayout>
  );
}
