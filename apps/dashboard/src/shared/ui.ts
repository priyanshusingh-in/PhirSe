// Class strings used by every screen, so a control looks the same everywhere (DESIGN.md: 10px controls, 16px panels).

export const cardClass = 'rounded-md border border-border bg-surface p-6';
export const pageTitleClass = 'text-3xl font-extrabold tracking-tight text-ink';
export const headingClass = 'text-xl font-extrabold tracking-tight text-ink';
export const labelClass = 'block text-sm font-semibold text-ink';
export const hintClass = 'mt-1 text-sm text-ink-muted';
export const inputClass =
  'mt-1 w-full min-h-12 rounded-sm border border-control bg-surface px-3 py-2 text-base text-ink disabled:bg-canvas';
export const primaryButtonClass =
  'inline-flex min-h-12 items-center justify-center rounded-sm bg-marigold px-6 text-sm font-extrabold text-ink hover:bg-ink hover:text-canvas disabled:cursor-not-allowed disabled:bg-border disabled:text-ink-muted';
export const secondaryButtonClass =
  'inline-flex min-h-11 items-center justify-center rounded-sm border-2 border-ink bg-surface px-4 text-sm font-bold text-ink hover:bg-canvas disabled:cursor-not-allowed disabled:text-control';
export const dangerButtonClass =
  'inline-flex min-h-11 items-center justify-center rounded-sm bg-danger px-4 text-sm font-semibold text-surface disabled:cursor-not-allowed disabled:bg-control';
export const navLinkClass =
  'inline-flex min-h-11 items-center whitespace-nowrap rounded-sm px-3 font-bold text-ink hover:bg-leaf aria-[current=page]:bg-brand aria-[current=page]:text-surface';
/** `role="alert"` goes with it. */
export const errorClass = 'mt-3 text-sm text-danger';
/** `role="status"` goes with it. */
export const statusClass = 'mt-3 text-sm text-ink-muted';
export const tagOnClass = 'rounded-sm bg-leaf px-2 py-1 text-sm font-semibold text-brand';
export const tagOffClass = 'rounded-sm border border-border bg-canvas px-2 py-1 text-sm font-semibold text-ink-muted';
