import { isPlainClick, navigateHash } from "../hooks/useHashRoute.js";
import { markPrintReturn, printOriginState } from "../model/printReturn.js";

/**
 * Opens a print route in place and remembers this page as the return target,
 * scroll offset included, so Back lands where the reader left off. A modified
 * click still opens a new tab; that copy has no return state and links back to
 * the entry itself.
 */
export function PrintLink({
  href,
  className = "print-action",
}: {
  href: string;
  className?: string;
}) {
  return (
    <a
      className={className}
      href={href}
      onClick={(event) => {
        if (!isPlainClick(event)) return;
        event.preventDefault();
        const origin = { href: window.location.hash, scrollY: window.scrollY };
        markPrintReturn(origin);
        navigateHash(href, printOriginState(origin));
      }}
    >
      Print
    </a>
  );
}
