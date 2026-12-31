import { useEffect, useId, useRef, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { X } from 'lucide-react';

interface ModalProps {
  title: string;
  subtitle?: string;
  icon?: ReactNode;
  className?: string;
  onClose: () => void;
  children: ReactNode;
  /** Render without the standard header (used by the search palette). */
  bare?: boolean;
  /** Accessible name when the header is hidden. */
  ariaLabel?: string;
}

const FOCUSABLE =
  'button:not(:disabled), [href], input:not(:disabled), select:not(:disabled), textarea:not(:disabled), [tabindex]:not([tabindex="-1"])';

/**
 * Accessible portal modal: Escape/backdrop close, focus restore, simple focus
 * trap and automatic focus on the first field.
 */
export function Modal({
  title,
  subtitle,
  icon,
  className = '',
  onClose,
  children,
  bare = false,
  ariaLabel,
}: ModalProps) {
  const dialogRef = useRef<HTMLDivElement>(null);
  const titleId = useId();
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => {
    const previous = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const dialog = dialogRef.current;
    if (dialog) {
      const target =
        dialog.querySelector<HTMLElement>('[data-autofocus]') ??
        dialog.querySelector<HTMLElement>('input:not([type="checkbox"]):not([type="file"]), textarea') ??
        dialog;
      window.requestAnimationFrame(() => {
        if (!dialog.contains(document.activeElement)) {
          try {
            target.focus({ preventScroll: true });
          } catch {
            target.focus();
          }
        }
      });
    }
    return () => {
      if (previous && previous !== document.body && document.contains(previous)) {
        try {
          previous.focus({ preventScroll: true });
        } catch {
          previous.focus();
        }
      }
    };
  }, []);

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        onCloseRef.current();
        return;
      }
      if (event.key !== 'Tab') return;
      const dialog = dialogRef.current;
      if (!dialog) return;
      const focusable = Array.from(dialog.querySelectorAll<HTMLElement>(FOCUSABLE)).filter(
        (el) => el.offsetParent !== null || el === document.activeElement,
      );
      if (focusable.length === 0) {
        event.preventDefault();
        dialog.focus();
        return;
      }
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      const active = document.activeElement;
      if (event.shiftKey) {
        if (active === first || !dialog.contains(active)) {
          event.preventDefault();
          last.focus();
        }
      } else if (active === last || !dialog.contains(active)) {
        event.preventDefault();
        first.focus();
      }
    };
    document.addEventListener('keydown', handleKeyDown, true);
    return () => document.removeEventListener('keydown', handleKeyDown, true);
  }, []);

  return createPortal(
    <div
      className="dialog-backdrop"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onCloseRef.current();
      }}
    >
      <div
        ref={dialogRef}
        className={`feature-modal ${className}`.trim()}
        role="dialog"
        aria-modal="true"
        aria-labelledby={bare ? undefined : titleId}
        aria-label={bare ? ariaLabel ?? title : undefined}
        tabIndex={-1}
      >
        {!bare && (
          <header className="feature-modal-head">
            {icon && (
              <span className="feature-modal-icon" aria-hidden="true">
                {icon}
              </span>
            )}
            <div className="feature-modal-titles">
              <h2 id={titleId}>{title}</h2>
              {subtitle && <p>{subtitle}</p>}
            </div>
            <button
              type="button"
              className="feature-modal-close"
              onClick={() => onCloseRef.current()}
              aria-label="Close dialog"
              title="Close"
            >
              <X size={18} aria-hidden="true" />
            </button>
          </header>
        )}
        <div className="feature-modal-body">{children}</div>
      </div>
    </div>,
    document.body,
  );
}
