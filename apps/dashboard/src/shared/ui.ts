// Class strings used by every screen, so a control looks the same everywhere (DESIGN.md: 6px controls, 10px panels).

export const cardClass = 'rounded-md border border-border bg-surface p-6';
export const pageTitleClass = 'text-2xl font-bold text-ink';
export const headingClass = 'text-xl font-bold text-ink';
export const labelClass = 'block text-sm font-semibold text-ink';
export const hintClass = 'mt-1 text-sm text-ink-muted';
export const inputClass =
  'mt-1 w-full min-h-11 rounded-sm border border-control bg-surface px-3 py-2 text-base text-ink disabled:bg-canvas';
export const primaryButtonClass =
  'inline-flex min-h-11 items-center justify-center rounded-sm bg-brand px-4 text-sm font-semibold text-surface hover:bg-brand-hover disabled:cursor-not-allowed disabled:bg-control';
export const secondaryButtonClass =
  'inline-flex min-h-11 items-center justify-center rounded-sm border border-control bg-surface px-4 text-sm font-semibold text-ink hover:bg-canvas disabled:cursor-not-allowed disabled:text-control';
export const dangerButtonClass =
  'inline-flex min-h-11 items-center justify-center rounded-sm bg-danger px-4 text-sm font-semibold text-surface disabled:cursor-not-allowed disabled:bg-control';
export const navLinkClass =
  'inline-flex min-h-11 items-center rounded-sm px-2 font-semibold text-ink hover:bg-leaf aria-[current=page]:bg-leaf aria-[current=page]:text-brand';
/** `role="alert"` goes with it. */
export const errorClass = 'mt-3 text-sm text-danger';
/** `role="status"` goes with it. */
export const statusClass = 'mt-3 text-sm text-ink-muted';
export const tagOnClass = 'rounded-sm bg-leaf px-2 py-1 text-sm font-semibold text-brand';
export const tagOffClass = 'rounded-sm border border-border bg-canvas px-2 py-1 text-sm font-semibold text-ink-muted';
