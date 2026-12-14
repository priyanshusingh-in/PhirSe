import { useState } from 'react';
import { Navigate, Outlet, Route, Routes } from 'react-router';

import { AdminLayout } from './admin/AdminLayout';
import { Games } from './admin/Games';
import { Integrations } from './admin/Integrations';
import { LaunchGate } from './admin/LaunchGate';
import { Pricing } from './admin/Pricing';
import { SignIn } from './admin/SignIn';
import { AdminSessionProvider, useAdminSession } from './admin/session';
import { PartnerArea } from './partner/PartnerArea';

const buttonClass =
  'inline-flex min-h-11 items-center justify-center rounded-md bg-brand px-4 text-sm font-semibold text-surface hover:bg-brand-hover disabled:cursor-not-allowed disabled:bg-control';

/** Guards everything under `/admin` except the sign-in screen. */
function RequireAdmin() {
  const { state, check } = useAdminSession();
  const [busy, setBusy] = useState(false);

  if (state.kind === 'loading') {
    return (
      <main className="mx-auto max-w-6xl px-4 py-8" data-screen="loading">
        <h1 className="text-2xl font-bold text-ink">Loading</h1>
      </main>
    );
  }

  if (state.kind === 'unavailable') {
    return (
      <main className="mx-auto max-w-6xl px-4 py-8" data-screen="unavailable">
        <section className="max-w-xl rounded-md border border-border bg-surface p-6">
          <h1 className="text-2xl font-bold text-ink">We could not reach PhirSe</h1>
          <p className="mt-2 text-ink-muted">Check your connection and try again.</p>
          <button
            className={`mt-4 ${buttonClass}`}
            disabled={busy}
            onClick={() => {
              setBusy(true);
              void check().finally(() => { setBusy(false); });
            }}
            type="button"
          >
            {busy ? 'Trying again' : 'Try again'}
          </button>
        </section>
      </main>
    );
  }

  if (state.kind === 'signed-out') {
    return <Navigate replace state={{ ended: state.ended }} to="/admin/sign-in" />;
  }

  return <AdminLayout />;
}

export function App() {
  return (
    <Routes>
      <Route
        element={
          <AdminSessionProvider>
            <Outlet />
          </AdminSessionProvider>
        }
        path="/admin"
      >
        <Route element={<SignIn />} path="sign-in" />
        <Route element={<RequireAdmin />}>
          <Route element={<LaunchGate />} index />
          <Route element={<Pricing />} path="pricing" />
          <Route element={<Integrations />} path="integrations" />
          <Route element={<Games />} path="games" />
          <Route element={<LaunchGate />} path="*" />
        </Route>
      </Route>
      <Route element={<PartnerArea />} path="*" />
    </Routes>
  );
}
