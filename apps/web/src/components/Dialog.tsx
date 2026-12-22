import type { ReactNode, RefObject } from "react";
import { useEffect, useRef } from "react";
import { createPortal } from "react-dom";

/**
 * Last element focused outside any dialog. Tracked by an always-on module
 * listener: by the time a dialog's mount effect runs, `autoFocus` on its
 * search input has already moved focus inside, so `document.activeElement`
 * can no longer name the opener to restore to on close.
 */
let lastOutsideDialog: HTMLElement | null = null;
document.addEventListener("focusin", (e) => {
  const el = e.target as HTMLElement | null;
  if (el && !el.closest(".dialog-surface")) lastOutsideDialog = el;
});

const FOCUSABLE =
  'a[href], button:not(:disabled), input:not(:disabled), select:not(:disabled), textarea:not(:disabled), summary, [tabindex]:not([tabindex="-1"])';

/** Keeps Tab/Shift+Tab inside the surface by wrapping at its first and last control. */
function trapTab(e: KeyboardEvent, surface: HTMLElement | null) {
  if (!surface) return;
  const controls = Array.from(surface.querySelectorAll<HTMLElement>(FOCUSABLE)).filter(
    (el) => el.checkVisibility?.({ visibilityProperty: true }) ?? true,
  );
  const first = controls[0];
  const last = controls[controls.length - 1];
  if (!first || !last) return;
  const active = document.activeElement;
  if (e.shiftKey && (active === first || active === surface)) {
    e.preventDefault();
    last.focus();
  } else if (!e.shiftKey && active === last) {
    e.preventDefault();
    first.focus();
  }
}

/**
 * A full-screen modal surface: portalled to `document.body`, closed by Escape,
 * by a backdrop click, or by the header's ✕. While open, the page behind is
 * scroll-locked and focus is moved into the dialog, then restored to whatever
 * was focused before on close.
 *
 * Deliberately not a `<dialog>` element — `showModal()` puts the element in the
 * top layer, where it escapes the app's CSS custom-property scope and the
 * ::backdrop is styled through a separate pseudo-element. A portalled div keeps
 * the theme variables and the existing `.feedback-backdrop` idiom.
 */
export function Dialog({
  title,
  subtitle,
  right,
  onClose,
  children,
  compact,
  atTop,
  initialFocus,
}: {
  title: string;
  subtitle?: ReactNode;
  /** Header content between the title and the close button. */
  right?: ReactNode;
  onClose: () => void;
  children: ReactNode;
  /** Shrink the surface to fit its content instead of filling the viewport
   *  (see `.dialog-surface.compact` in dialogs.css) — for short confirms
   *  rather than full-screen pickers. */
  compact?: boolean;
  /** Sit at the top of the screen, clear of a phone's on-screen keyboard. */
  atTop?: boolean;
  /** What takes focus on opening, instead of the surface itself. */
  initialFocus?: RefObject<HTMLElement | null>;
}) {
  const surfaceRef = useRef<HTMLDivElement>(null);
  // Callers pass an inline `onClose`; depending on it directly would re-run the
  // mount effect on every parent render, yanking focus back to the surface.
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  const initialFocusRef = useRef(initialFocus);

  useEffect(() => {
    const previouslyFocused = lastOutsideDialog;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.stopPropagation();
        onCloseRef.current();
      } else if (e.key === "Tab") {
        trapTab(e, surfaceRef.current);
      }
    };
    document.addEventListener("keydown", onKeyDown);

    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";

    (initialFocusRef.current?.current ?? surfaceRef.current)?.focus();

    return () => {
      document.removeEventListener("keydown", onKeyDown);
      document.body.style.overflow = prevOverflow;
      previouslyFocused?.focus?.();
    };
  }, []);

  return createPortal(
    <div
      className={atTop ? "dialog-backdrop dialog-backdrop--top" : "dialog-backdrop"}
      role="presentation"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        className={compact ? "dialog-surface compact" : "dialog-surface"}
        role="dialog"
        aria-modal="true"
        aria-label={title}
        tabIndex={-1}
        ref={surfaceRef}
      >
        <header className="dialog-header">
          <h2 className="dialog-title">{title}</h2>
          {subtitle ? <span className="dialog-subtitle">{subtitle}</span> : null}
          <div className="dialog-header-right">{right}</div>
          <button type="button" className="dialog-close" onClick={onClose} aria-label="Close">
            ✕
          </button>
        </header>
        <div className="dialog-body">{children}</div>
      </div>
    </div>,
    document.body,
  );
}
