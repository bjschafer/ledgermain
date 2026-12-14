/**
 * Quiet text link from a sheet detail to the same entry on the Reference site.
 * Opens in a new tab so live session state is never navigated away from.
 * Renders nothing when there is no `href`: the builders in
 * `model/referenceLinks.ts` return null for anything they cannot name exactly.
 * The click stops here because some hosts (a feature row) toggle on any click.
 */
export function ReferenceEntryLink({
  href,
  subject,
  label = "Reference",
  className,
}: {
  href: string | null;
  /** What a generic label opens, for the accessible name; omit when `label` already says. */
  subject?: string;
  label?: string;
  className?: string;
}) {
  if (href === null) return null;
  return (
    <a
      className={className ? `ref-entry-link ${className}` : "ref-entry-link"}
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      aria-label={
        subject ? `${label}: ${subject} (opens in a new tab)` : `${label} (opens in a new tab)`
      }
      onClick={(event) => event.stopPropagation()}
    >
      {label}
    </a>
  );
}
