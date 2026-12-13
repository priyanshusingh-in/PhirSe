import { useState } from 'react';
import { Link, Outlet } from 'react-router';

import { TopBar } from '../shared/TopBar';
import { useAdminSession } from './session';

const overviewLinkClass =
  'inline-flex min-h-11 items-center rounded-md px-2 font-semibold text-ink hover:bg-leaf';
const signOutButtonClass =
  'inline-flex min-h-11 items-center justify-center rounded-md border border-control bg-surface px-4 text-sm font-semibold text-ink hover:bg-canvas disabled:cursor-not-allowed disabled:text-control';

function SignOutButton() {
  const { signOut } = useAdminSession();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  return (
    <>
      <button
        className={signOutButtonClass}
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

function AdminLinks() {
  return (
    <ul className="flex flex-col gap-1">
      <li>
        <Link aria-current="page" className={overviewLinkClass} to="/admin">
          Overview
        </Link>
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
          <AdminLinks />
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
            <AdminLinks />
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
