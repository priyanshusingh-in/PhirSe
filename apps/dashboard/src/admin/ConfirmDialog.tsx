import { useEffect, useRef, type KeyboardEvent } from 'react';

interface ConfirmDialogProps {
  open: boolean;
  heading: string;
  text: string;
  confirmLabel: string;
  busyLabel: string;
  busy: boolean;
  /** Danger style for the confirm button (for example closing the platform). */
  danger?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}

const panelClass = 'w-full max-w-md rounded-md border border-border bg-surface p-6';
const secondaryButtonClass =
  'inline-flex min-h-11 items-center justify-center rounded-md border border-control bg-surface px-4 text-sm font-semibold text-ink hover:bg-canvas disabled:cursor-not-allowed disabled:text-control';
const primaryButtonClass =
  'inline-flex min-h-11 items-center justify-center rounded-md bg-brand px-4 text-sm font-semibold text-surface hover:bg-brand-hover disabled:cursor-not-allowed disabled:bg-control';
const dangerButtonClass =
  'inline-flex min-h-11 items-center justify-center rounded-md bg-danger px-4 text-sm font-semibold text-surface hover:bg-danger disabled:cursor-not-allowed disabled:bg-control';

/**
 * Confirmation dialog: a fixed solid scrim with a centred panel. On open, focus moves to
 * Cancel; Tab and Shift+Tab wrap between Cancel and Confirm only; Escape, the scrim and
 * Cancel close it without acting; on close, focus returns to the element that opened it.
 */
export function ConfirmDialog({
  open,
  heading,
  text,
  confirmLabel,
  busyLabel,
  busy,
  danger = false,
  onConfirm,
  onCancel,
}: ConfirmDialogProps) {
  const cancelRef = useRef<HTMLButtonElement>(null);
  const confirmRef = useRef<HTMLButtonElement>(null);
  const openerRef = useRef<Element | null>(null);
  const headingId = 'confirm-dialog-heading';

  useEffect(() => {
    if (!open) return;
    openerRef.current = document.activeElement;
    cancelRef.current?.focus();
    return () => {
      if (openerRef.current instanceof HTMLElement) openerRef.current.focus();
    };
  }, [open]);

  if (!open) return null;

  function onKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    if (event.key === 'Escape') {
      event.preventDefault();
      onCancel();
      return;
    }
    if (event.key === 'Tab') {
      event.preventDefault();
      const cancel = cancelRef.current;
      const confirm = confirmRef.current;
      if (cancel === null || confirm === null) return;
      if (event.shiftKey) {
        if (document.activeElement === cancel) confirm.focus();
        else cancel.focus();
      } else {
        if (document.activeElement === confirm) cancel.focus();
        else confirm.focus();
      }
    }
  }

  return (
    <div
      className="fixed inset-0 flex items-center justify-center bg-ink/50 p-4"
      data-testid="dialog-scrim"
      onClick={(event) => {
        if (event.target === event.currentTarget) onCancel();
      }}
      onKeyDown={onKeyDown}
    >
      <div
        aria-labelledby={headingId}
        aria-modal="true"
        className={panelClass}
        role="dialog"
      >
        <h2 className="text-xl font-bold text-ink" id={headingId}>
          {heading}
        </h2>
        <p className="mt-2 text-ink-muted">{text}</p>
        <div className="mt-4 flex justify-end gap-2">
          <button
            className={secondaryButtonClass}
            disabled={busy}
            onClick={onCancel}
            ref={cancelRef}
            type="button"
          >
            Cancel
          </button>
          <button
            className={danger ? dangerButtonClass : primaryButtonClass}
            disabled={busy}
            onClick={onConfirm}
            ref={confirmRef}
            type="button"
          >
            {busy ? busyLabel : confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
}
