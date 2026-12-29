import { useEffect, useState, type SubmitEvent } from 'react';
import { Link, useLocation, useNavigate } from 'react-router';
import { okResponseSchema, ownerCafeSchema, type OwnerCafe } from '@phirse/shared';

import { cardClass, errorClass, inputClass, labelClass, headingClass, primaryButtonClass, statusClass } from '../shared/ui';
import { errorText, ownerRequest } from './api';

const linkClass = 'inline-flex min-h-11 items-center font-bold text-link';

interface Field {
  name: string;
  label: string;
  type: 'text' | 'email' | 'password';
  autoComplete: string;
}

const EMAIL: Field = { name: 'email', label: 'Email', type: 'email', autoComplete: 'email' };
const PASSWORD: Field = { name: 'password', label: 'Password', type: 'password', autoComplete: 'current-password' };
const NEW_PASSWORD: Field = { ...PASSWORD, label: 'Password (at least 10 characters)', autoComplete: 'new-password' };

function AuthForm({ heading, fields, action, submit, children }: {
  heading: string;
  fields: Field[];
  action: string;
  submit: (values: Record<string, string>) => Promise<string | undefined>;
  children?: React.ReactNode;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [done, setDone] = useState('');

  function onSubmit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    const values = Object.fromEntries(
      [...new FormData(event.currentTarget)].map(([key, value]) => [key, typeof value === 'string' ? value : '']),
    );
    setBusy(true);
    setError('');
    setDone('');
    submit(values)
      .then((message) => { setDone(message ?? ''); })
      .catch((failure: unknown) => { setError(errorText(failure)); })
      .finally(() => { setBusy(false); });
  }

  return (
    <div className="mx-auto grid max-w-md gap-12 lg:max-w-none lg:grid-cols-[minmax(0,1fr)_28rem] lg:items-center">
    <section className={`lg:order-2 ${cardClass}`}>
      <h1 className={headingClass}>{heading}</h1>
      <form onSubmit={onSubmit}>
        {fields.map((field) => (
          <div className="mt-4" key={field.name}>
            <label className={labelClass} htmlFor={field.name}>{field.label}</label>
            <input autoComplete={field.autoComplete} className={inputClass} id={field.name} name={field.name} required type={field.type} />
          </div>
        ))}
        <button className={`mt-4 ${primaryButtonClass}`} disabled={busy} type="submit">{action}</button>
        {error !== '' && <p className={errorClass} role="alert">{error}</p>}
        {done !== '' && <p className={statusClass} role="status">{done}</p>}
      </form>
      <div className="mt-2 flex flex-wrap gap-4">{children}</div>
    </section>
    <aside className="hidden lg:block">
      <h2 className="text-5xl font-extrabold leading-[1.08] tracking-tight text-brand">Give regulars a reason to return.</h2>
      <p className="mt-4 max-w-md text-lg font-semibold text-ink">Choose your own rewards. Email offers to players who opt in.</p>
      <img alt="" className="mt-8 h-72 w-auto" height={400} src="/art/chotu-welcome.webp" width={256} />
    </aside>
    </div>
  );
}

export function Login({ onSignedIn }: { onSignedIn: (cafe: OwnerCafe) => void }) {
  return (
    <AuthForm
      action="Sign in"
      fields={[EMAIL, PASSWORD]}
      heading="Sign in to your cafe"
      submit={async (values) => {
        const cafe = await ownerRequest('/auth/login', { method: 'POST', body: values }, ownerCafeSchema);
        onSignedIn(cafe);
        return undefined;
      }}
    >
      <Link className={linkClass} to="/register">Register your cafe</Link>
      <Link className={linkClass} to="/forgot-password">Forgot password</Link>
    </AuthForm>
  );
}

export function Register({ onSignedIn }: { onSignedIn: (cafe: OwnerCafe) => void }) {
  const navigate = useNavigate();
  return (
    <AuthForm
      action="Create account"
      fields={[
        { name: 'cafeName', label: 'Cafe name', type: 'text', autoComplete: 'organization' },
        { name: 'slug', label: 'Player address (for example chai-corner): letters, digits and hyphens. It cannot change later.', type: 'text', autoComplete: 'off' },
        EMAIL,
        NEW_PASSWORD,
      ]}
      heading="Register your cafe"
      submit={async (values) => {
        const cafe = await ownerRequest('/auth/register', { method: 'POST', body: values }, ownerCafeSchema);
        onSignedIn(cafe);
        await navigate('/', { replace: true });
        return undefined;
      }}
    >
      <Link className={linkClass} to="/login">I already have an account</Link>
    </AuthForm>
  );
}

export function ForgotPassword() {
  return (
    <AuthForm
      action="Send reset link"
      fields={[EMAIL]}
      heading="Reset your password"
      submit={async (values) => {
        await ownerRequest('/auth/forgot-password', { method: 'POST', body: values }, okResponseSchema);
        return 'If that email has an account, a reset link is on its way.';
      }}
    >
      <Link className={linkClass} to="/login">Back to sign in</Link>
    </AuthForm>
  );
}

const tokenFromHash = (hash: string) => new URLSearchParams(hash.slice(1)).get('token') ?? '';

export function ResetPassword() {
  const token = tokenFromHash(useLocation().hash);
  return (
    <AuthForm
      action="Set new password"
      fields={[NEW_PASSWORD]}
      heading="Choose a new password"
      submit={async (values) => {
        await ownerRequest('/auth/reset-password', { method: 'POST', body: { ...values, token } }, okResponseSchema);
        return 'Password changed. Sign in with the new one.';
      }}
    >
      <Link className={linkClass} to="/login">Sign in</Link>
    </AuthForm>
  );
}

export function VerifyEmail({ onVerified }: { onVerified: () => void }) {
  const token = tokenFromHash(useLocation().hash);
  const [message, setMessage] = useState('Checking your link');

  useEffect(() => {
    ownerRequest('/auth/verify-email', { method: 'POST', body: { token } }, okResponseSchema)
      .then(() => {
        setMessage('Email confirmed.');
        onVerified();
      })
      .catch((failure: unknown) => { setMessage(errorText(failure)); });
  }, [token, onVerified]);

  return (
    <section className={`max-w-md ${cardClass}`}>
      <h1 className={headingClass}>Email confirmation</h1>
      <p className={statusClass} role="status">{message}</p>
      <Link className={linkClass} to="/">Continue</Link>
    </section>
  );
}
