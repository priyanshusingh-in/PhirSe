import type { ReactNode } from 'react';
import { Link } from 'react-router';

import { TopBar } from '../shared/TopBar';

const PAGES = [
  ['/about', 'About'],
  ['/contact', 'Contact'],
  ['/pricing', 'Pricing'],
  ['/terms', 'Terms'],
  ['/refunds', 'Refunds'],
  ['/privacy', 'Privacy'],
] as const;

interface PartnerLayoutProps {
  children: ReactNode;
}

export function PartnerLayout({ children }: PartnerLayoutProps) {
  return (
    <div className="min-h-screen">
      <TopBar label="Partner portal" />
      <main className="mx-auto max-w-6xl px-4 py-8">{children}</main>
      <footer className="mx-auto max-w-6xl px-4 pb-8">
        <nav aria-label="About PhirSe" className="flex flex-wrap gap-x-4 border-t border-border pt-2">
          {PAGES.map(([to, label]) => (
            <Link className="inline-flex min-h-11 min-w-11 items-center text-sm text-ink-muted underline underline-offset-2 hover:text-ink" key={to} to={to}>
              {label}
            </Link>
          ))}
        </nav>
      </footer>
    </div>
  );
}
