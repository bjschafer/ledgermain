import { isPlainClick, navigateHash } from "../hooks/useHashRoute.js";
import { markPrintReturn, printOriginState } from "../model/printReturn.js";

/**
 * Opens a print route in place and remembers this page as the return target,
 * scroll offset included, so Back lands where the reader left off. A modified
 * click still opens a new tab; that copy has no return state and links back to
 * the entry itself.
 *
 * `keep` is page state merged into this page's own history entry first: the
 * print view replaces the app shell, so the page remounts on return and reads
 * it back from there.
 */
export function PrintLink({ href, keep }: { href: string; keep?: Record<string, unknown> }) {
  return (
    <a
      className="print-action"
      href={href}
      onClick={(event) => {
        if (!isPlainClick(event)) return;
        event.preventDefault();
        if (keep) {
          const current: unknown = window.history.state;
          window.history.replaceState(
            { ...(typeof current === "object" && current !== null ? current : {}), ...keep },
            "",
          );
        }
        const origin = { href: window.location.hash, scrollY: window.scrollY };
        markPrintReturn(origin);
        navigateHash(href, printOriginState(origin));
      }}
    >
      Print
    </a>
  );
}
