import { useCallback, useEffect, useState } from 'react';
import { Link, NavLink, Navigate, Route, Routes, useLocation } from 'react-router';
import { SUPPORT_EMAIL, okResponseSchema, ownerCafeSchema, type OwnerCafe } from '@phirse/shared';

import { ApiError } from '../shared/request';
import { cardClass, headingClass, navLinkClass, primaryButtonClass, secondaryButtonClass } from '../shared/ui';
import { Analytics } from './Analytics';
import { OwnerContext, ownerRequest } from './api';
import { Billing } from './Billing';
import { ForgotPassword, Login, Register, ResetPassword, VerifyEmail } from './AuthPages';
import { CafeGames } from './CafeGames';
import { CafeSettings } from './CafeSettings';
import { Offers } from './Offers';
import { Poster } from './Poster';
import { Redeem } from './Redeem';

type Session = { kind: 'loading' } | { kind: 'signed-out' } | { kind: 'unavailable' } | { kind: 'signed-in'; cafe: OwnerCafe };

/** The partner portal once the platform is live. */
export function PartnerPortal() {
  const [session, setSession] = useState<Session>({ kind: 'loading' });
  const location = useLocation();

  const load = useCallback(() => {
    ownerRequest('/tenant', {}, ownerCafeSchema)
      .then((cafe) => { setSession({ kind: 'signed-in', cafe }); })
      .catch((error: unknown) => {
        const signedOut = error instanceof ApiError && error.status === 401;
        setSession({ kind: signedOut ? 'signed-out' : 'unavailable' });
      });
  }, []);
  useEffect(load, [load]);

  const setCafe = useCallback((cafe: OwnerCafe | null) => {
    setSession(cafe === null ? { kind: 'signed-out' } : { kind: 'signed-in', cafe });
  }, []);

  if (session.kind === 'loading') return <p className="text-ink-muted">Loading</p>;
  if (session.kind === 'unavailable') {
    return (
      <section className={`max-w-xl ${cardClass}`}>
        <h1 className={headingClass}>We could not reach PhirSe</h1>
        <button className={`mt-4 ${primaryButtonClass}`} onClick={load} type="button">Try again</button>
      </section>
    );
  }

  const open = (
    <>
      <Route element={<VerifyEmail onVerified={load} />} path="verify-email" />
      <Route element={<ResetPassword />} path="reset-password" />
    </>
  );

  if (session.kind === 'signed-out') {
    const from = `${location.pathname}${location.hash}`;
    return (
      <Routes>
        {open}
        <Route element={<Login onSignedIn={setCafe} />} path="login" />
        <Route element={<Register onSignedIn={setCafe} />} path="register" />
        <Route element={<ForgotPassword />} path="forgot-password" />
        <Route element={<Navigate replace state={{ from }} to="/login" />} path="*" />
      </Routes>
    );
  }

  const signOut = () => {
    void ownerRequest('/auth/logout', { method: 'POST' }, okResponseSchema).then(() => { setCafe(null); });
  };

  // Sign-in finishes on /login: from here go to the page that asked for it, hash and all.
  const from = (location.state as { from?: string } | null)?.from ?? '/';

  return (
    <OwnerContext.Provider value={{ cafe: session.cafe, setCafe }}>
      <div className="lg:grid lg:grid-cols-[12rem_minmax(0,1fr)] lg:items-start lg:gap-10">
      <nav aria-label="Partner" className="-mx-4 mb-6 flex items-center gap-1 overflow-x-auto px-4 py-1 lg:mx-0 lg:mb-0 lg:flex-col lg:items-stretch lg:overflow-visible lg:px-0">
        <NavLink className={navLinkClass} end to="/">Your cafe</NavLink>
        <NavLink className={navLinkClass} to="/games">Games</NavLink>
        <NavLink className={navLinkClass} to="/redeem">Redeem</NavLink>
        <NavLink className={navLinkClass} to="/poster">QR and posters</NavLink>
        <NavLink className={navLinkClass} to="/offers">Offers</NavLink>
        <NavLink className={navLinkClass} to="/analytics">Analytics</NavLink>
        <NavLink className={navLinkClass} to="/billing">Billing</NavLink>
        <button className={`ml-auto shrink-0 lg:ml-0 lg:mt-6 ${secondaryButtonClass}`} onClick={signOut} type="button">Sign out</button>
      </nav>
      <div className="min-w-0">
      {session.cafe.status === 'SUSPENDED' && (
        <p className="mb-4 rounded-md border border-danger bg-surface p-4 text-danger" role="alert">
          Your cafe is suspended: players cannot play here and offers and payments are off. Write to{' '}
          <a className="font-semibold underline" href={`mailto:${SUPPORT_EMAIL}`}>{SUPPORT_EMAIL}</a>.
        </p>
      )}
      {session.cafe.plan.state !== 'PAID' && location.pathname !== '/billing' && (
        <p className="mb-4 rounded-md border border-border bg-surface p-4 text-ink" role="status">
          {session.cafe.plan.state === 'GRACE' ? 'Your plan has ended.' : 'Players cannot play until your plan is paid.'}{' '}
          <Link className="font-semibold text-brand underline" to="/billing">Pay now</Link>
        </p>
      )}
      <Routes>
        {open}
        <Route element={<Navigate replace to={from} />} path="login" />
        <Route element={<CafeSettings />} index />
        <Route element={<CafeGames />} path="games" />
        <Route element={<Redeem />} path="redeem" />
        <Route element={<Poster />} path="poster" />
        <Route element={<Offers />} path="offers" />
        <Route element={<Analytics />} path="analytics" />
        <Route element={<Billing />} path="billing" />
        <Route element={<Navigate replace to="/" />} path="*" />
      </Routes>
      </div>
      </div>
    </OwnerContext.Provider>
  );
}
