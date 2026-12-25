import { useCallback, useEffect, useState } from 'react';
import { NavLink, Navigate, Route, Routes, useLocation } from 'react-router';
import { okResponseSchema, ownerCafeSchema, type OwnerCafe } from '@phirse/shared';

import { ApiError } from '../shared/request';
import { cardClass, headingClass, navLinkClass, primaryButtonClass, secondaryButtonClass } from '../shared/ui';
import { OwnerContext, ownerRequest } from './api';
import { ForgotPassword, Login, Register, ResetPassword, VerifyEmail } from './AuthPages';
import { CafeGames } from './CafeGames';
import { CafeSettings } from './CafeSettings';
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
      <nav aria-label="Partner" className="mb-6 flex flex-wrap items-center gap-2">
        <NavLink className={navLinkClass} end to="/">Your cafe</NavLink>
        <NavLink className={navLinkClass} to="/games">Games</NavLink>
        <NavLink className={navLinkClass} to="/redeem">Redeem</NavLink>
        <NavLink className={navLinkClass} to="/poster">QR and posters</NavLink>
        <button className={`ml-auto ${secondaryButtonClass}`} onClick={signOut} type="button">Sign out</button>
      </nav>
      <Routes>
        {open}
        <Route element={<Navigate replace to={from} />} path="login" />
        <Route element={<CafeSettings />} index />
        <Route element={<CafeGames />} path="games" />
        <Route element={<Redeem />} path="redeem" />
        <Route element={<Poster />} path="poster" />
        <Route element={<Navigate replace to="/" />} path="*" />
      </Routes>
    </OwnerContext.Provider>
  );
}
