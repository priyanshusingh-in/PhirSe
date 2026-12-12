import { Link, Outlet } from 'react-router';

import { TopBar } from '../shared/TopBar';

const overviewLinkClass =
  'inline-flex min-h-11 items-center rounded-md px-2 font-semibold text-ink hover:bg-leaf';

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

/** Super-Admin layout: separate from the partner area and never gated. */
export function AdminLayout() {
  return (
    <div className="min-h-screen">
      <TopBar label="Super-Admin" />
      <div className="mx-auto flex max-w-6xl items-start">
        <nav aria-label="Super-Admin" className="admin-sidebar border-r border-border px-4 py-6">
          <AdminLinks />
        </nav>
        <div className="min-w-0 flex-1">
          <nav
            aria-label="Super-Admin menu"
            className="admin-topmenu flex-wrap border-b border-border px-4 py-3"
          >
            <AdminLinks />
          </nav>
          <main className="px-4 py-8">
            <Outlet />
          </main>
        </div>
      </div>
    </div>
  );
}
