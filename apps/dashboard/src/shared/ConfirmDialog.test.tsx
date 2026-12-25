import { fireEvent, render, screen } from '@testing-library/react';
import { useState } from 'react';
import { describe, expect, it, vi } from 'vitest';

import { ConfirmDialog } from './ConfirmDialog';

function Harness(props: {
  onConfirm?: () => void;
  onCancel?: () => void;
  busy?: boolean;
  danger?: boolean;
}) {
  const [open, setOpen] = useState(false);
  return (
    <div>
      <button onClick={() => { setOpen(true); }} type="button">
        Open dialog
      </button>
      <ConfirmDialog
        busy={props.busy ?? false}
        busyLabel="Working"
        confirmLabel="Do it"
        danger={props.danger ?? false}
        heading="Do it?"
        onCancel={() => {
          setOpen(false);
          props.onCancel?.();
        }}
        onConfirm={() => {
          props.onConfirm?.();
        }}
        open={open}
        text="It takes effect right away."
      />
    </div>
  );
}

function openDialog() {
  const opener = screen.getByRole('button', { name: 'Open dialog' });
  opener.focus();
  fireEvent.click(opener);
  return opener;
}

describe('ConfirmDialog', () => {
  it('renders nothing while closed', () => {
    render(<Harness />);
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('moves focus to Cancel on open and exposes the dialog semantics', () => {
    render(<Harness />);
    openDialog();
    const dialog = screen.getByRole('dialog');
    expect(dialog.getAttribute('aria-modal')).toBe('true');
    const labelledBy = dialog.getAttribute('aria-labelledby');
    expect(labelledBy).toBeTruthy();
    expect(document.getElementById(labelledBy ?? '')?.textContent).toBe('Do it?');
    expect(screen.getByText('It takes effect right away.')).toBeTruthy();
    expect(document.activeElement?.textContent).toBe('Cancel');
  });

  it('Escape closes without acting and returns focus to the opener', () => {
    const onConfirm = vi.fn();
    const onCancel = vi.fn();
    render(<Harness onCancel={onCancel} onConfirm={onConfirm} />);
    const opener = openDialog();
    fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Escape' });
    expect(onCancel).toHaveBeenCalledTimes(1);
    expect(onConfirm).not.toHaveBeenCalled();
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(document.activeElement).toBe(opener);
  });

  it('a scrim click closes without acting, a click inside the panel does not', () => {
    const onCancel = vi.fn();
    render(<Harness onCancel={onCancel} />);
    openDialog();
    fireEvent.click(screen.getByRole('dialog'));
    expect(onCancel).not.toHaveBeenCalled();
    fireEvent.click(screen.getByTestId('dialog-scrim'));
    expect(onCancel).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('Cancel closes without acting and returns focus to the opener', () => {
    const onConfirm = vi.fn();
    render(<Harness onConfirm={onConfirm} />);
    const opener = openDialog();
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(onConfirm).not.toHaveBeenCalled();
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(document.activeElement).toBe(opener);
  });

  it('Tab and Shift+Tab wrap between Cancel and Confirm only', () => {
    render(<Harness />);
    openDialog();
    const dialog = screen.getByRole('dialog');
    const cancel = screen.getByRole('button', { name: 'Cancel' });
    const confirm = screen.getByRole('button', { name: 'Do it' });
    expect(document.activeElement).toBe(cancel);
    fireEvent.keyDown(dialog, { key: 'Tab' });
    expect(document.activeElement).toBe(confirm);
    fireEvent.keyDown(dialog, { key: 'Tab' });
    expect(document.activeElement).toBe(cancel);
    fireEvent.keyDown(dialog, { key: 'Tab', shiftKey: true });
    expect(document.activeElement).toBe(confirm);
    fireEvent.keyDown(dialog, { key: 'Tab', shiftKey: true });
    expect(document.activeElement).toBe(cancel);
  });

  it('Confirm calls onConfirm', () => {
    const onConfirm = vi.fn();
    render(<Harness onConfirm={onConfirm} />);
    openDialog();
    fireEvent.click(screen.getByRole('button', { name: 'Do it' }));
    expect(onConfirm).toHaveBeenCalledTimes(1);
  });

  it('while busy both buttons are disabled and Confirm shows its busy text', () => {
    render(<Harness busy />);
    openDialog();
    const cancel = screen.getByRole<HTMLButtonElement>('button', { name: 'Cancel' });
    const confirm = screen.getByRole<HTMLButtonElement>('button', { name: 'Working' });
    expect(cancel.disabled).toBe(true);
    expect(confirm.disabled).toBe(true);
    expect(confirm.textContent).toBe('Working');
  });

  it('the confirm button uses the danger style when asked', () => {
    render(<Harness danger />);
    openDialog();
    expect(screen.getByRole('button', { name: 'Do it' }).className).toContain('bg-danger');
  });
});
