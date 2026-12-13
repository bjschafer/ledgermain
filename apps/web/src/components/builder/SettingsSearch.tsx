import { useEffect, useId, useRef, useState, type KeyboardEvent } from "react";
import { flushSync } from "react-dom";

import { searchSettings, type SearchTarget } from "../../model/settingsSearch.js";
import { useNavSections, type Section } from "../SectionNav.js";
import { SETTINGS_NAV_SELECTOR } from "./SettingsNav.js";

/** Most rows shown at once; a longer list is a vaguer query, not more to read. */
const MAX_RESULTS = 8;
/** How long the found control stays marked. */
const HIT_MS = 2200;
/** Panels whose body is prose or list data, so only the panel itself is searchable. */
const PROSE_SECTIONS = new Set([
  "settings-whats-new",
  "settings-coverage",
  "settings-about",
  "settings-support",
]);
const CONTROL_SELECTOR =
  "button, label, h3, h4, summary, select, input:not([type='file']):not([type='hidden'])";

type Target = SearchTarget<HTMLElement>;

function controlLabel(el: HTMLElement): string {
  if (el instanceof HTMLInputElement || el instanceof HTMLSelectElement) {
    return el.getAttribute("aria-label") ?? el.labels?.[0]?.textContent?.trim() ?? "";
  }
  return (el.textContent ?? "").replace(/\s+/g, " ").trim();
}

/** What is rendered in the panels right now: each panel, plus the labelled controls inside it. */
function collectTargets(sections: readonly Section[]): Target[] {
  const targets: Target[] = [];
  for (const section of sections) {
    const root = document.getElementById(section.id);
    if (!root) continue;
    const title = root.querySelector(".panel > header h2")?.textContent?.trim() ?? section.label;
    const base = {
      sectionId: section.id,
      group: section.group,
      sectionLabel: section.label,
      sectionTitle: title,
    };
    targets.push({ ...base, label: section.label, kind: "section", ref: root });
    if (PROSE_SECTIONS.has(section.id)) continue;
    const seen = new Set([section.label.toLowerCase(), title.toLowerCase()]);
    for (const el of root.querySelectorAll<HTMLElement>(CONTROL_SELECTOR)) {
      if (el.closest(".panel-resize-handle, [hidden]") || el.classList.contains("panel-caret-btn"))
        continue;
      const label = controlLabel(el);
      const key = label.toLowerCase();
      if (!label || seen.has(key)) continue;
      seen.add(key);
      targets.push({ ...base, label, kind: "control", ref: el });
    }
  }
  return targets;
}

function inView(el: HTMLElement): boolean {
  const top =
    parseFloat(
      getComputedStyle(document.documentElement).getPropertyValue("--section-scroll-offset"),
    ) || 0;
  const r = el.getBoundingClientRect();
  return r.top >= top && r.bottom <= window.innerHeight;
}

/**
 * Find-a-setting box above the Settings panels. It searches only what is
 * rendered (so class- or account-specific panels that are absent never
 * appear), scrolls to the match and marks it, and never activates a control:
 * focus lands on the panel, not on the button that was found.
 */
export function SettingsSearch({ revision }: { revision: unknown }) {
  const sections = useNavSections(SETTINGS_NAV_SELECTOR, revision);
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState(false);
  const [targets, setTargets] = useState<Target[]>([]);
  const [active, setActive] = useState(0);
  const [announce, setAnnounce] = useState("");
  const hitRef = useRef<{ el: HTMLElement; timer: number } | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const listId = useId();
  const optionId = (i: number) => `${listId}-${i}`;

  // Rescans after every doc change: switching characters or flipping a rule
  // can add or remove a panel or a control.
  const searching = query.trim() !== "";
  useEffect(() => {
    setTargets(searching ? collectTargets(sections) : []);
  }, [searching, sections, revision]);

  useEffect(
    () => () => {
      if (hitRef.current) {
        window.clearTimeout(hitRef.current.timer);
        hitRef.current.el.removeAttribute("data-search-hit");
      }
    },
    [],
  );

  const results = searching ? searchSettings(targets, query).slice(0, MAX_RESULTS) : [];
  const showList = open && searching;
  const current = Math.min(active, Math.max(results.length - 1, 0));

  function mark(el: HTMLElement) {
    if (hitRef.current) {
      window.clearTimeout(hitRef.current.timer);
      hitRef.current.el.removeAttribute("data-search-hit");
    }
    el.setAttribute("data-search-hit", "");
    hitRef.current = {
      el,
      timer: window.setTimeout(() => el.removeAttribute("data-search-hit"), HIT_MS),
    };
  }

  function reveal(hit: Target) {
    const section = document.getElementById(hit.sectionId);
    if (!section) return;
    const target = hit.ref.isConnected ? hit.ref : section;
    // Open what is folded, never operate it.
    section.querySelector<HTMLElement>(".panel.is-collapsed .panel-caret-btn")?.click();
    for (let d = target.closest("details"); d; d = d.parentElement?.closest("details") ?? null) {
      d.open = true;
    }
    flushSync(() => setOpen(false));
    section.scrollIntoView({ block: "start", behavior: "auto" });
    if (target !== section && !inView(target)) target.scrollIntoView({ block: "center" });
    mark(target);
    section.focus({ preventScroll: true });
    setAnnounce(
      hit.kind === "section"
        ? `Showing ${hit.sectionLabel}`
        : `Showing ${hit.label} in ${hit.sectionLabel}`,
    );
  }

  function onKeyDown(e: KeyboardEvent<HTMLInputElement>) {
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      if (!searching) return;
      e.preventDefault();
      if (!open) {
        setOpen(true);
        return;
      }
      const n = results.length;
      if (n > 0) setActive((current + (e.key === "ArrowDown" ? 1 : n - 1)) % n);
    } else if (e.key === "Enter") {
      e.preventDefault();
      const hit = results[current];
      if (showList && hit && !e.repeat) reveal(hit);
    } else if (e.key === "Escape" && (query || open)) {
      e.stopPropagation();
      if (open && searching) setOpen(false);
      else clear();
    }
  }

  function clear() {
    setQuery("");
    setOpen(false);
    setAnnounce("");
    inputRef.current?.focus();
  }

  return (
    <div className="settings-search" role="search">
      <label className="settings-search-label" htmlFor={`${listId}-input`}>
        Find a setting
      </label>
      <div className="settings-search-field">
        <input
          ref={inputRef}
          id={`${listId}-input`}
          type="text"
          role="combobox"
          aria-expanded={showList && results.length > 0}
          aria-controls={listId}
          aria-autocomplete="list"
          aria-activedescendant={showList && results.length > 0 ? optionId(current) : undefined}
          autoComplete="off"
          spellCheck={false}
          placeholder="XP, rest, export, delete…"
          value={query}
          onChange={(e) => {
            setQuery(e.target.value);
            setActive(0);
            setOpen(true);
          }}
          onFocus={() => setOpen(true)}
          onBlur={() => setOpen(false)}
          onKeyDown={onKeyDown}
        />
        {query ? (
          <button
            type="button"
            className="settings-search-clear"
            aria-label="Clear search"
            // Keep focus in the input so the blur handler doesn't swallow the click.
            onMouseDown={(e) => e.preventDefault()}
            onClick={clear}
          >
            ×
          </button>
        ) : null}
      </div>
      <div
        id={listId}
        className="settings-search-results"
        role="listbox"
        aria-label="Matching settings"
        hidden={!showList || results.length === 0}
      >
        {results.map((hit, i) => (
          // Keyboard operation is the combobox input's (arrows + Enter); rows are the pointer path.
          // eslint-disable-next-line jsx-a11y/click-events-have-key-events
          <div
            key={`${hit.sectionId}:${hit.kind}:${hit.label}`}
            id={optionId(i)}
            role="option"
            aria-selected={i === current}
            className={`settings-search-result${i === current ? " active" : ""}`}
            // Keep focus in the input; the click below does the jump.
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => reveal(hit)}
          >
            <span className="settings-search-result-label">{hit.label}</span>
            <span className="settings-search-result-context">
              {hit.kind === "control" ? `${hit.group} \u00b7 ${hit.sectionLabel}` : hit.group}
            </span>
          </div>
        ))}
      </div>
      {showList && results.length === 0 ? (
        <p className="hint settings-search-empty">
          Nothing in Settings matches "{query.trim()}". Try a rule or panel name (HP, XP, rest, text
          size), or an action (export, import, delete). Clear the box to browse every group.
        </p>
      ) : null}
      <div className="settings-search-live" role="status" aria-live="polite">
        {announce ||
          (searching && open
            ? results.length === 0
              ? "No matching settings"
              : `${results.length} matching ${results.length === 1 ? "setting" : "settings"}`
            : "")}
      </div>
    </div>
  );
}
