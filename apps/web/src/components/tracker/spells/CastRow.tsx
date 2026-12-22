/**
 * The layout every castable spell row shares: the name and its main action on
 * one line, then the at-the-table facts with the row's other actions beside
 * them. Tapping the name opens the spell's full details.
 *
 * The rows are short on purpose. A prepared caster's list is the longest thing
 * on Play, and on a phone each extra line per spell is another screen to scroll.
 */
import { useId, useState, type ComponentProps, type ReactNode } from "react";

import type { Spell } from "@pf1/schema";

import { SpellDetail } from "../../SpellDetail.js";

export function CastRow({
  name,
  spokenName = name,
  groupLabel,
  className,
  tags,
  action,
  extras,
  spell,
  detail,
  children,
}: {
  name: string;
  /** Names the details button when `name` alone is ambiguous (a metamagic variant). */
  spokenName?: string;
  /** Names the row as a group; omit where the name alone is enough. */
  groupLabel?: string;
  className?: string;
  /** Pin, copy count and badges, after the name. */
  tags?: ReactNode;
  /** Cast, Recover, or "at will". */
  action: ReactNode;
  /** Secondary actions, beside the facts. */
  extras?: ReactNode;
  /** Undefined when the id is no longer in the reference data: the row still casts. */
  spell: Spell | undefined;
  detail: Omit<ComponentProps<typeof SpellDetail>, "spell" | "expanded" | "aside">;
  /** Metamagic controls, under the facts. */
  children?: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const detailId = useId();
  const aside = extras ? <div className="prep-controls">{extras}</div> : undefined;

  return (
    <div
      className={`prep-row cast-row${className ? ` ${className}` : ""}`}
      role={groupLabel ? "group" : undefined}
      aria-label={groupLabel}
    >
      <div className="cast-row-head">
        <div className="prep-name-line">
          {spell ? (
            <button
              type="button"
              className="prep-name cast-row-name"
              aria-expanded={open}
              aria-controls={detailId}
              aria-label={`${spokenName} details`}
              onClick={() => setOpen((o) => !o)}
            >
              {name}
            </button>
          ) : (
            <span className="prep-name">{name}</span>
          )}
          {tags}
        </div>
        {action}
      </div>
      <div id={detailId} className="cast-row-facts">
        {spell ? <SpellDetail {...detail} spell={spell} expanded={open} aside={aside} /> : aside}
      </div>
      {children}
    </div>
  );
}
