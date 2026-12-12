interface TopBarProps {
  label: string;
}

/** Wordmark plus which area of the dashboard is open. */
export function TopBar({ label }: TopBarProps) {
  return (
    <header className="border-b border-border bg-surface">
      <div className="mx-auto flex max-w-6xl items-center justify-between gap-4 px-4 py-3">
        <span className="text-lg font-bold tracking-tight text-brand">PhirSe</span>
        <span className="text-sm text-ink-muted">{label}</span>
      </div>
    </header>
  );
}
