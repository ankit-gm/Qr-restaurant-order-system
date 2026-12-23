'use client';

import { useEffect, useRef, useState } from 'react';

interface ConfirmDialogProps {
  open: boolean;
  title: string;
  description: string;
  confirmLabel: string;
  confirmVariant?: 'primary' | 'danger' | 'success';
  requireReason?: boolean;
  optionalReason?: boolean;
  reasonLabel?: string;
  reasonPlaceholder?: string;
  busy?: boolean;
  onCancel: () => void;
  onConfirm: (reason: string) => void | Promise<void>;
}

const VARIANT_CLASS: Record<'primary' | 'danger' | 'success', string> = {
  primary: 'bg-amber-700 hover:bg-amber-800 text-white',
  danger: 'bg-red-700 hover:bg-red-800 text-white',
  success: 'bg-emerald-700 hover:bg-emerald-800 text-white',
};

/**
 * Reusable confirmation modal with synchronous double-click guard (inFlightRef)
 * and optional/required reason input for destructive or billing actions.
 */
export function ConfirmDialog({
  open,
  title,
  description,
  confirmLabel,
  confirmVariant = 'primary',
  requireReason = false,
  optionalReason = false,
  reasonLabel = 'Reason',
  reasonPlaceholder = 'Enter a brief reason…',
  busy = false,
  onCancel,
  onConfirm,
}: ConfirmDialogProps) {
  const [reason, setReason] = useState('');
  const [validationError, setValidationError] = useState<string | null>(null);
  const inFlightRef = useRef(false);

  useEffect(() => {
    if (!open) {
      inFlightRef.current = false;
    }
  }, [open]);

  if (!open) return null;

  const showReasonField = requireReason || optionalReason;

  async function handleConfirm() {
    if (busy || inFlightRef.current) return;

    const trimmed = reason.trim();
    if (requireReason && trimmed.length < 3) {
      setValidationError('Please enter a reason (at least 3 characters).');
      return;
    }

    setValidationError(null);
    inFlightRef.current = true;
    try {
      await onConfirm(trimmed);
      setReason('');
    } finally {
      inFlightRef.current = false;
    }
  }

  function handleCancel() {
    if (busy || inFlightRef.current) return;
    setValidationError(null);
    setReason('');
    onCancel();
  }

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="confirm-dialog-title"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
    >
      <div className="w-full max-w-sm rounded-2xl bg-white p-5 shadow-2xl">
        <h2
          id="confirm-dialog-title"
          className="text-base font-bold text-stone-900"
        >
          {title}
        </h2>
        <p className="mt-1.5 text-sm leading-5 text-stone-600">{description}</p>

        {showReasonField && (
          <div className="mt-4">
            <label
              htmlFor="confirm-dialog-reason"
              className="block text-xs font-semibold text-stone-700"
            >
              {reasonLabel} {requireReason ? '*' : '(optional)'}
            </label>
            <textarea
              id="confirm-dialog-reason"
              rows={2}
              maxLength={500}
              disabled={busy}
              value={reason}
              onChange={(e) => {
                setReason(e.target.value);
                if (validationError) setValidationError(null);
              }}
              placeholder={reasonPlaceholder}
              className="mt-1 w-full rounded-xl border border-stone-300 bg-stone-50 px-3 py-2 text-sm text-stone-900 placeholder:text-stone-400 focus:border-amber-600 focus:outline-none focus:ring-2 focus:ring-amber-600/20"
            />
            {validationError && (
              <p className="mt-1 text-xs font-medium text-red-700">
                {validationError}
              </p>
            )}
          </div>
        )}

        <div className="mt-5 flex justify-end gap-2">
          <button
            type="button"
            disabled={busy}
            onClick={handleCancel}
            className="rounded-xl border border-stone-300 bg-white px-4 py-2 text-sm font-medium text-stone-700 hover:bg-stone-50 disabled:opacity-50"
          >
            Back
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={() => void handleConfirm()}
            className={`rounded-xl px-4 py-2 text-sm font-bold transition disabled:cursor-not-allowed disabled:opacity-60 ${VARIANT_CLASS[confirmVariant]}`}
          >
            {busy ? 'Processing…' : confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
}
