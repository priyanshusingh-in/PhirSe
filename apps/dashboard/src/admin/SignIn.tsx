import { useEffect, useRef, useState, type SubmitEvent } from 'react';
import { Navigate, useLocation, useNavigate } from 'react-router';
import {
  adminEnrolConfirmResponseSchema,
  adminEnrolStartResponseSchema,
  adminLoginResponseSchema,
} from '@phirse/shared';

import { TopBar } from '../shared/TopBar';
import { AdminApiError, adminRequest } from './api';
import { QrCode } from '../shared/QrCode';
import { useAdminSession } from './session';

type Step =
  | { kind: 'credentials' }
  | { kind: 'code'; email: string; password: string }
  | { kind: 'setup'; email: string; password: string; secret: string; otpauthUri: string }
  | { kind: 'recovery'; recoveryCodes: string[] };

const cardClass = 'rounded-md border border-border bg-surface p-6';
const headingClass = 'text-2xl font-bold text-ink outline-none';
const labelClass = 'block text-sm font-semibold text-ink';
const inputClass =
  'mt-1 w-full min-h-11 rounded-sm border border-control bg-surface px-3 py-2 text-base text-ink';
const primaryButtonClass =
  'inline-flex min-h-11 w-full items-center justify-center rounded-md bg-brand px-4 text-sm font-semibold text-surface hover:bg-brand-hover disabled:cursor-not-allowed disabled:bg-control';
const secondaryButtonClass =
  'inline-flex min-h-11 items-center justify-center rounded-sm border border-control bg-surface px-4 text-sm font-semibold text-ink hover:bg-canvas disabled:cursor-not-allowed disabled:text-control';
const errorClass = 'mt-3 text-sm text-danger';

/** Map an API failure to the exact copy from the task. */
export function errorText(error: unknown): string {
  if (error instanceof AdminApiError) {
    switch (error.code) {
      case 'INVALID_CREDENTIALS':
        return 'Email, password or code is wrong. Check them and try again.';
      case 'RATE_LIMITED': {
        const seconds = error.retryAfterSeconds;
        if (seconds === undefined) return 'Too many attempts. Try again later.';
        const minutes = Math.max(1, Math.ceil(seconds / 60));
        return `Too many attempts. Try again in ${String(minutes)} minute${minutes === 1 ? '' : 's'}.`;
      }
      case 'VALIDATION_ERROR':
        return 'Check the fields and try again.';
      case 'CONFLICT':
        return 'The authenticator is already set up. Sign in with your code.';
      case 'NETWORK':
        return 'Could not reach PhirSe. Check your connection and try again.';
      default:
        return 'Something went wrong. Try again.';
    }
  }
  return 'Something went wrong. Try again.';
}

/** Group a setup key in blocks of 4 for reading; the underlying text stays ungrouped. */
export function groupKey(secret: string): string {
  return secret.match(/.{1,4}/g)?.join(' ') ?? secret;
}

export function SignIn() {
  const navigate = useNavigate();
  const location = useLocation();
  const { state, signedIn } = useAdminSession();

  const [step, setStep] = useState<Step>({ kind: 'credentials' });
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [code, setCode] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState(false);
  const [copyError, setCopyError] = useState<string | null>(null);
  const headingRef = useRef<HTMLHeadingElement>(null);

  // The password lives only in this state; clear it when the page unmounts.
  useEffect(() => {
    return () => {
      setPassword('');
      setCode('');
    };
  }, []);

  // Land keyboard and screen reader users on the new step's heading.
  useEffect(() => {
    headingRef.current?.focus();
  }, [step]);

  const locationState: unknown = location.state;
  const locationEnded =
    typeof locationState === 'object' &&
    locationState !== null &&
    'ended' in locationState &&
    locationState.ended === true;
  const showEnded = locationEnded || (state.kind === 'signed-out' && state.ended);

  // An already signed-in admin is sent to /admin, except while the recovery codes are shown.
  if (state.kind === 'signed-in' && step.kind !== 'recovery') {
    return <Navigate replace to="/admin" />;
  }

  async function submitCredentials(event: SubmitEvent) {
    event.preventDefault();
    setError(null);
    setBusy(true);
    const trimmedEmail = email.trim();
    try {
      const body = await adminRequest(
        '/auth/login',
        { method: 'POST', body: { email: trimmedEmail, password } },
        adminLoginResponseSchema,
      );
      signedIn(body.admin);
      setPassword('');
      setCode('');
      void navigate('/admin');
    } catch (error_) {
      if (error_ instanceof AdminApiError && error_.code === 'TOTP_REQUIRED') {
        setStep({ kind: 'code', email: trimmedEmail, password });
      } else if (error_ instanceof AdminApiError && error_.code === 'TOTP_ENROLMENT_REQUIRED') {
        try {
          const started = await adminRequest(
            '/auth/enrol/start',
            { method: 'POST', body: { email: trimmedEmail, password } },
            adminEnrolStartResponseSchema,
          );
          setStep({
            kind: 'setup',
            email: trimmedEmail,
            password,
            secret: started.secret,
            otpauthUri: started.otpauthUri,
          });
        } catch (startError) {
          if (startError instanceof AdminApiError && startError.code === 'CONFLICT') {
            setStep({ kind: 'credentials' });
          }
          setError(errorText(startError));
        }
      } else {
        setError(errorText(error_));
      }
    } finally {
      setBusy(false);
    }
  }

  async function submitCode(event: SubmitEvent) {
    event.preventDefault();
    if (step.kind !== 'code') return;
    setError(null);
    setBusy(true);
    try {
      const body = await adminRequest(
        '/auth/login',
        { method: 'POST', body: { email: step.email, password: step.password, code: code.trim() } },
        adminLoginResponseSchema,
      );
      signedIn(body.admin);
      setPassword('');
      setCode('');
      void navigate('/admin');
    } catch (error_) {
      setError(errorText(error_));
    } finally {
      setBusy(false);
    }
  }

  async function submitSetup(event: SubmitEvent) {
    event.preventDefault();
    if (step.kind !== 'setup') return;
    const trimmedCode = code.trim();
    if (!/^\d{6}$/.test(trimmedCode)) {
      setError('Check the fields and try again.');
      return;
    }
    setError(null);
    setBusy(true);
    try {
      const body = await adminRequest(
        '/auth/enrol/confirm',
        { method: 'POST', body: { email: step.email, password: step.password, code: trimmedCode } },
        adminEnrolConfirmResponseSchema,
      );
      signedIn(body.admin);
      setPassword('');
      setCode('');
      setStep({ kind: 'recovery', recoveryCodes: body.recoveryCodes });
    } catch (error_) {
      if (error_ instanceof AdminApiError && error_.code === 'CONFLICT') {
        setStep({ kind: 'credentials' });
      }
      setError(errorText(error_));
    } finally {
      setBusy(false);
    }
  }

  function useDifferentAccount() {
    setStep({ kind: 'credentials' });
    setPassword('');
    setCode('');
    setError(null);
  }

  async function copyText(text: string) {
    setCopyError(null);
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      setCopyError('Could not copy. Select the text and copy it yourself.');
    }
  }

  const describedBy = error === null ? undefined : 'sign-in-error';

  return (
    <div className="min-h-screen">
      <TopBar label="Super-Admin" />
      <main className="mx-auto max-w-md px-4 py-8">
        <section className={cardClass} data-screen={step.kind}>
          {showEnded && (
            <p className="mb-4 text-sm text-ink-muted" role="status">
              Your session ended. Sign in again.
            </p>
          )}

          {step.kind === 'credentials' && (
            <>
              <h1 className={headingClass} ref={headingRef} tabIndex={-1}>
                Sign in to Super-Admin
              </h1>
              <form className="mt-4" noValidate onSubmit={(event) => { void submitCredentials(event); }}>
                <label className={labelClass} htmlFor="signin-email">
                  Email
                </label>
                <input
                  aria-describedby={describedBy}
                  aria-invalid={error !== null}
                  autoComplete="username"
                  className={inputClass}
                  id="signin-email"
                  onChange={(event) => { setEmail(event.target.value); }}
                  type="email"
                  value={email}
                />
                <label className={`${labelClass} mt-4`} htmlFor="signin-password">
                  Password
                </label>
                <input
                  aria-describedby={describedBy}
                  aria-invalid={error !== null}
                  autoComplete="current-password"
                  className={inputClass}
                  id="signin-password"
                  onChange={(event) => { setPassword(event.target.value); }}
                  type="password"
                  value={password}
                />
                {error !== null && (
                  <p className={errorClass} id="sign-in-error" role="alert">
                    {error}
                  </p>
                )}
                <button className={`mt-4 ${primaryButtonClass}`} disabled={busy} type="submit">
                  {busy ? 'Checking' : 'Continue'}
                </button>
              </form>
            </>
          )}

          {step.kind === 'code' && (
            <>
              <h1 className={headingClass} ref={headingRef} tabIndex={-1}>
                Enter your code
              </h1>
              <p className="mt-2 text-ink-muted">
                Open your authenticator app and type the 6-digit code for PhirSe. You can also use a
                recovery code.
              </p>
              <form className="mt-4" noValidate onSubmit={(event) => { void submitCode(event); }}>
                <label className={labelClass} htmlFor="signin-code">
                  Code
                </label>
                <input
                  aria-describedby={describedBy}
                  aria-invalid={error !== null}
                  autoComplete="one-time-code"
                  className={inputClass}
                  id="signin-code"
                  inputMode="text"
                  onChange={(event) => { setCode(event.target.value); }}
                  type="text"
                  value={code}
                />
                {error !== null && (
                  <p className={errorClass} id="sign-in-error" role="alert">
                    {error}
                  </p>
                )}
                <button className={`mt-4 ${primaryButtonClass}`} disabled={busy} type="submit">
                  {busy ? 'Signing in' : 'Sign in'}
                </button>
                <button className={`mt-2 ${secondaryButtonClass}`} onClick={useDifferentAccount} type="button">
                  Use a different account
                </button>
              </form>
            </>
          )}

          {step.kind === 'setup' && (
            <>
              <h1 className={headingClass} ref={headingRef} tabIndex={-1}>
                Set up your authenticator app
              </h1>
              <ol className="mt-2 list-decimal space-y-1 pl-5 text-ink-muted">
                <li>
                  In your authenticator app, scan this QR code, or choose &apos;Enter a setup key&apos;
                  and type the key below.
                </li>
                <li>Type the 6-digit code the app shows.</li>
              </ol>
              <div className="mt-4">
                <QrCode label="QR code for the authenticator app" value={step.otpauthUri} />
              </div>
              <label className={`${labelClass} mt-4`} htmlFor="signin-setup-key">
                Setup key
              </label>
              <p className="mt-1 select-all break-all font-mono text-base text-ink" id="signin-setup-key">
                {groupKey(step.secret)}
              </p>
              <button
                className={`mt-2 ${secondaryButtonClass}`}
                onClick={() => { void copyText(step.secret); }}
                type="button"
              >
                Copy key
              </button>
              {copyError !== null && (
                <p className={errorClass} role="alert">
                  {copyError}
                </p>
              )}
              <form className="mt-4" noValidate onSubmit={(event) => { void submitSetup(event); }}>
                <label className={labelClass} htmlFor="signin-setup-code">
                  Code
                </label>
                <input
                  aria-describedby={describedBy}
                  aria-invalid={error !== null}
                  autoComplete="one-time-code"
                  className={inputClass}
                  id="signin-setup-code"
                  inputMode="numeric"
                  onChange={(event) => { setCode(event.target.value); }}
                  type="text"
                  value={code}
                />
                {error !== null && (
                  <p className={errorClass} id="sign-in-error" role="alert">
                    {error}
                  </p>
                )}
                <button className={`mt-4 ${primaryButtonClass}`} disabled={busy} type="submit">
                  {busy ? 'Confirming' : 'Confirm code'}
                </button>
              </form>
            </>
          )}

          {step.kind === 'recovery' && (
            <>
              <h1 className={headingClass} ref={headingRef} tabIndex={-1}>
                Save your recovery codes
              </h1>
              <p className="mt-2 text-ink-muted">
                Each code works once if you lose your phone. You will not see them again.
              </p>
              <ul className="mt-4 space-y-1">
                {step.recoveryCodes.map((recoveryCode) => (
                  <li className="select-all font-mono text-base text-ink" key={recoveryCode}>
                    {recoveryCode}
                  </li>
                ))}
              </ul>
              <button
                className={`mt-4 ${secondaryButtonClass}`}
                onClick={() => { void copyText(step.recoveryCodes.join('\n')); }}
                type="button"
              >
                Copy codes
              </button>
              {copyError !== null && (
                <p className={errorClass} role="alert">
                  {copyError}
                </p>
              )}
              <label className="mt-4 flex min-h-11 items-center gap-2 text-sm font-semibold text-ink">
                <input
                  checked={saved}
                  className="h-5 w-5 accent-brand"
                  onChange={(event) => { setSaved(event.target.checked); }}
                  type="checkbox"
                />
                I have saved these codes
              </label>
              <button
                className={`mt-4 ${primaryButtonClass}`}
                disabled={!saved || busy}
                onClick={() => {
                  setStep({ kind: 'credentials' });
                  void navigate('/admin');
                }}
                type="button"
              >
                Continue to Super-Admin
              </button>
            </>
          )}
        </section>
      </main>
    </div>
  );
}
