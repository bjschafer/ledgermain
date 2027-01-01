import type { SourceRef } from "@pf1/schema";
import { useEffect, useRef } from "react";

/** Pages with fewer sections than this are short enough to scan without a jump list. */
const MIN_JUMP_LIST = 3;

/**
 * Prose whose sections are stamped `data-section`, with a jump list of them
 * on longer pages. `section` (from `?s=`) scrolls to and marks the heading or
 * paragraph a search hit named.
 */
export function SectionedProse({
  html,
  sections,
  section,
  href,
}: {
  html: string;
  sections: { id: string; title: string }[];
  section?: string;
  href: (sectionId: string) => string;
}) {
  const body = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!section) return;
    const target = body.current?.querySelector(`[data-section="${CSS.escape(section)}"]`);
    if (!target) return;
    target.scrollIntoView({ block: "start" });
    target.classList.add("is-target");
    return () => target.classList.remove("is-target");
  }, [section, html]);

  return (
    <>
      {sections.length >= MIN_JUMP_LIST && (
        <nav className="jump-list" aria-label="On this page">
          {sections.map((s) => (
            <a key={s.id} href={href(s.id)}>
              {s.title}
            </a>
          ))}
        </nav>
      )}

      {html && (
        <div
          ref={body}
          className="prose sectioned-prose"
          dangerouslySetInnerHTML={{ __html: html }}
        />
      )}
    </>
  );
}

/**
 * Pipeline-produced Foundry HTML (p/em/strong/br), with every `@UUID` link
 * already resolved to plain text at data-build time — no markup to interpret and
 * nothing to sanitise beyond what the pipeline already emitted.
 */
export function Description({ html }: { html: string | undefined }) {
  if (!html) return null;
  return <div className="prose sectioned-prose" dangerouslySetInnerHTML={{ __html: html }} />;
}

/** `PZO1110 p. 239` — id and pages verbatim; no product-name table exists. */
export function Sources({ sources }: { sources: SourceRef[] | undefined }) {
  if (!sources || sources.length === 0) return null;
  return (
    <p className="sources">
      {sources.map((s, i) => (
        <span key={`${s.id}-${s.pages ?? i}`}>
          {i > 0 && "; "}
          {s.id}
          {s.pages ? ` p. ${s.pages}` : ""}
        </span>
      ))}
    </p>
  );
}

/** One label/value line in a detail stat block. Renders nothing for empty values. */
export function Row({ label, children }: { label: string; children: React.ReactNode }) {
  if (children === null || children === undefined || children === false || children === "") {
    return null;
  }
  return (
    <div className="row">
      <span className="row-label">{label}</span>
      <span className="row-value">{children}</span>
    </div>
  );
}

/** A compact pill in the always-visible stat strip under an entry's name. */
export function Chip({ children, tone }: { children: React.ReactNode; tone?: "save" | "damage" }) {
  const classes = ["stat-chip"];
  if (tone) classes.push(`is-${tone}`);
  return <span className={classes.join(" ")}>{children}</span>;
}
