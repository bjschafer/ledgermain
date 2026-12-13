/**
 * The controls the Cast views share: the Cast | Prepare switch, the name
 * search with its Ready only toggle and level jump chips, and the collapsed
 * cantrips line. None of it touches the document: search, filter and mode are
 * component state, so flipping any of them never spends or restores a slot.
 */

import { useCallback, useState, type ReactNode } from "react";

import { prefersReducedMotion } from "../../../state/motion.js";

export type SpellMode = "cast" | "prepare";

/** Where "open" sends the player: a level's picker, in the class slots or a bonus track. */
export interface PrepareTarget {
  part: "class" | "domain" | "school";
  level: number;
}

/** DOM id of a section in one mode's view, for jump chips and scroll targets. */
export function spellSectionId(mode: SpellMode, casterTag: string, key: string | number): string {
  return `spells-${mode}-${casterTag}-${key}`;
}

export interface SpellFilter {
  query: string;
  setQuery: (query: string) => void;
  readyOnly: boolean;
  setReadyOnly: (readyOnly: boolean) => void;
  /** A name search is typed. */
  searching: boolean;
  /** Anything is narrowing the list. */
  active: boolean;
  clear: () => void;
}

export function useSpellFilter(): SpellFilter {
  const [query, setQuery] = useState("");
  const [readyOnly, setReadyOnly] = useState(false);
  const clear = useCallback(() => {
    setQuery("");
    setReadyOnly(false);
  }, []);
  return {
    query,
    setQuery,
    readyOnly,
    setReadyOnly,
    searching: query.trim() !== "",
    active: query.trim() !== "" || readyOnly,
    clear,
  };
}

export function nameMatches(name: string, query: string): boolean {
  const q = query.trim().toLowerCase();
  return q === "" || name.toLowerCase().includes(q);
}

/** Scroll a level section into view under the sticky chrome (the anchors carry `scroll-margin-top`). */
export function jumpToSpellSection(id: string) {
  document
    .getElementById(id)
    ?.scrollIntoView({ behavior: prefersReducedMotion() ? "auto" : "smooth", block: "start" });
}

export function SpellModeToggle({
  mode,
  onMode,
  prepareBadge,
  prepareBadgeTitle,
}: {
  mode: SpellMode;
  onMode: (mode: SpellMode) => void;
  prepareBadge?: ReactNode;
  prepareBadgeTitle?: string;
}) {
  return (
    <div className="spell-mode-toggle" role="tablist" aria-label="Spell mode">
      <button
        type="button"
        role="tab"
        aria-selected={mode === "cast"}
        className={`spell-mode-btn${mode === "cast" ? " is-active" : ""}`}
        onClick={() => onMode("cast")}
      >
        Cast
      </button>
      <button
        type="button"
        role="tab"
        aria-selected={mode === "prepare"}
        className={`spell-mode-btn${mode === "prepare" ? " is-active" : ""}`}
        onClick={() => onMode("prepare")}
      >
        Prepare
        {prepareBadge ? (
          <span className="spell-mode-count" title={prepareBadgeTitle}>
            {prepareBadge}
          </span>
        ) : null}
      </button>
    </div>
  );
}

export interface SpellJump {
  id: string;
  label: string;
}

/** Name search, Ready only, and a chip per level section to jump to. */
export function SpellFilterBar({
  filter,
  jumps,
  searchLabel = "Search spells",
}: {
  filter: SpellFilter;
  jumps: readonly SpellJump[];
  searchLabel?: string;
}) {
  return (
    <div className="spell-filter-bar">
      <div className="spell-filter-row">
        <input
          type="text"
          className="spell-filter-search"
          placeholder={`${searchLabel}…`}
          aria-label={searchLabel}
          value={filter.query}
          onChange={(e) => filter.setQuery(e.target.value)}
        />
        <button
          type="button"
          className="filter-toggle"
          aria-pressed={filter.readyOnly}
          onClick={() => filter.setReadyOnly(!filter.readyOnly)}
        >
          Ready only
        </button>
      </div>
      {jumps.length > 1 && (
        <nav className="spell-jump-chips" aria-label="Jump to spell level">
          {jumps.map((j) => (
            <button
              key={j.id}
              type="button"
              className="spell-jump"
              onClick={() => jumpToSpellSection(j.id)}
            >
              {j.label}
            </button>
          ))}
        </nav>
      )}
    </div>
  );
}

/** Shown in place of the level sections when the filter hides all of them. */
export function SpellFilterMiss({
  filter,
  what,
}: {
  filter: SpellFilter;
  /** What the unfiltered list holds, e.g. "prepared spells". */
  what: string;
}) {
  return (
    <p className="hint spell-hint-line spell-filter-miss">
      {filter.searching
        ? `No ${what} match "${filter.query.trim()}"`
        : `Nothing ready among your ${what}`}
      {filter.readyOnly && filter.searching ? " that is ready" : ""}.{" "}
      <button type="button" className="spell-link" onClick={filter.clear}>
        Show everything
      </button>
    </p>
  );
}

/**
 * The cantrips as one collapsed line: they are at-will, always available, and
 * otherwise take the first screen. A search opens them when it matches.
 */
export function CantripsLine({
  count,
  open,
  onToggle,
  id,
  children,
}: {
  count: number;
  open: boolean;
  onToggle: () => void;
  id: string;
  children: ReactNode;
}) {
  return (
    <section id={id} className="prep-level spell-cantrips">
      <button
        type="button"
        className="prep-head spell-cantrips-toggle"
        aria-expanded={open}
        onClick={onToggle}
      >
        <span className="prep-head-label">Cantrips</span>
        <span className="prep-count">
          {count} at will <span aria-hidden="true">{open ? "▾" : "▸"}</span>
        </span>
      </button>
      {open && children}
    </section>
  );
}
