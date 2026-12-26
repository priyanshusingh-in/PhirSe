import { useState } from 'react';
import { Navigate, Outlet, Route, Routes } from 'react-router';

import { AdminLayout } from './admin/AdminLayout';
import { Cafes } from './admin/Cafes';
import { Cities } from './admin/Cities';
import { Coupons } from './admin/Coupons';
import { Compliance } from './admin/Compliance';
import { Moderation } from './admin/Moderation';
import { Games } from './admin/Games';
import { Integrations } from './admin/Integrations';
import { LaunchGate } from './admin/LaunchGate';
import { Pricing } from './admin/Pricing';
import { SignIn } from './admin/SignIn';
import { AdminSessionProvider, useAdminSession } from './admin/session';
import { About, Contact, PlanPrice, Privacy, Refunds, Terms } from './legal/LegalPages';
import { PartnerArea } from './partner/PartnerArea';
import { primaryButtonClass } from './shared/ui';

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
            className={`mt-4 ${primaryButtonClass}`}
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
  // On Super-Admin's own host (admin-...) there is no partner portal.
  const adminHost = window.location.hostname.startsWith('admin-');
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
          <Route element={<Coupons />} path="coupons" />
          <Route element={<Integrations />} path="integrations" />
          <Route element={<Games />} path="games" />
          <Route element={<Cities />} path="cities" />
          <Route element={<Cafes />} path="cafes" />
          <Route element={<Moderation />} path="campaigns" />
          <Route element={<Compliance />} path="compliance" />
          <Route element={<LaunchGate />} path="*" />
        </Route>
      </Route>
      <Route element={<About />} path="/about" />
      <Route element={<Contact />} path="/contact" />
      <Route element={<PlanPrice />} path="/pricing" />
      <Route element={<Terms />} path="/terms" />
      <Route element={<Refunds />} path="/refunds" />
      <Route element={<Privacy />} path="/privacy" />
      <Route element={adminHost ? <Navigate replace to="/admin" /> : <PartnerArea />} path="*" />
    </Routes>
  );
}
