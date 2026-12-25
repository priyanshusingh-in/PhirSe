import { useState } from 'react';
import { NavLink, Outlet } from 'react-router';

import { TopBar } from '../shared/TopBar';
import { navLinkClass, secondaryButtonClass } from '../shared/ui';
import { useAdminSession } from './session';

function SignOutButton() {
  const { signOut } = useAdminSession();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  return (
    <>
      <button
        className={secondaryButtonClass}
        disabled={busy}
        onClick={() => {
          setError(null);
          setBusy(true);
          signOut()
            .catch(() => {
              setError('Could not reach PhirSe. Check your connection and try again.');
            })
            .finally(() => {
              setBusy(false);
            });
        }}
        type="button"
      >
        {busy ? 'Signing out' : 'Sign out'}
      </button>
      {error !== null && (
        <p className="mt-2 text-sm text-danger" role="alert">
          {error}
        </p>
      )}
    </>
  );
}

function AdminLinks({ className }: { className: string }) {
  return (
    <ul className={className}>
      <li>
        <NavLink end className={navLinkClass} to="/admin">
          Launch gate
        </NavLink>
      </li>
      <li>
        <NavLink className={navLinkClass} to="/admin/pricing">
          Pricing
        </NavLink>
      </li>
      <li>
        <NavLink className={navLinkClass} to="/admin/coupons">
          Coupons
        </NavLink>
      </li>
      <li>
        <NavLink className={navLinkClass} to="/admin/integrations">
          AI and integrations
        </NavLink>
      </li>
      <li>
        <NavLink className={navLinkClass} to="/admin/games">
          Game catalog
        </NavLink>
      </li>
      <li>
        <NavLink className={navLinkClass} to="/admin/cities">
          Cities
        </NavLink>
      </li>
      <li>
        <NavLink className={navLinkClass} to="/admin/cafes">
          Cafes
        </NavLink>
      </li>
      <li>
        <NavLink className={navLinkClass} to="/admin/campaigns">
          Campaigns
        </NavLink>
      </li>
      <li>
        <NavLink className={navLinkClass} to="/admin/compliance">
          Compliance
        </NavLink>
      </li>
    </ul>
  );
}

/** Super-Admin layout: only reachable with a valid admin session. */
export function AdminLayout() {
  const { state } = useAdminSession();
  const email = state.kind === 'signed-in' ? state.admin.email : '';

  return (
    <div className="min-h-screen">
      <TopBar label="Super-Admin" />
      <div className="mx-auto flex max-w-6xl items-start">
        <nav aria-label="Super-Admin" className="admin-sidebar border-r border-border px-4 py-6">
          <AdminLinks className="flex flex-col gap-1" />
          <p className="mt-4 break-all text-sm text-ink-muted">{email}</p>
          <div className="mt-2">
            <SignOutButton />
          </div>
        </nav>
        <div className="min-w-0 flex-1">
          <nav
            aria-label="Super-Admin menu"
            className="admin-topmenu flex-wrap items-center gap-4 border-b border-border px-4 py-3"
          >
            <AdminLinks className="flex flex-wrap items-center gap-2" />
            <SignOutButton />
          </nav>
          <main className="px-4 py-8">
            <Outlet />
          </main>
        </div>
      </div>
    </div>
  );
}
