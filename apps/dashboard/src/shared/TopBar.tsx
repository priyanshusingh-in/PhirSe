interface TopBarProps {
  label: string;
}

/** Wordmark plus which area of the dashboard is open. */
export function TopBar({ label }: TopBarProps) {
  return (
    <header>
      <div className="mx-auto flex max-w-6xl items-center justify-between gap-4 px-4 py-3">
        <span className="flex items-center gap-2 text-2xl font-extrabold tracking-tight text-ink">
          <span aria-hidden="true" className="h-9 w-10 bg-[url(/art/phirse-mark.webp)] bg-contain bg-center bg-no-repeat" />
          PhirSe
        </span>
        <span className="text-sm font-bold text-ink-muted">{label}</span>
      </div>
    </header>
  );
}
