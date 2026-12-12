import type { ReactNode } from 'react';

import { TopBar } from '../shared/TopBar';

interface PartnerLayoutProps {
  children: ReactNode;
}

export function PartnerLayout({ children }: PartnerLayoutProps) {
  return (
    <div className="min-h-screen">
      <TopBar label="Partner portal" />
      <main className="mx-auto max-w-6xl px-4 py-8">{children}</main>
    </div>
  );
}
