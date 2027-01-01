import { useEffect, useMemo, useRef, useState } from "react";

import { useActiveSection } from "../state/useActiveSection.js";
import { SectionIndex, type IndexGroup } from "./SectionIndex.js";

/**
 * Section-jump navigation driven by the DOM rather than a hand-maintained list
 * — shared by the Play and Settings tabs (Build keeps its own static list,
 * since its steps are numbered and never self-hide).
 *
 * Presence is discovered by scanning for `[data-nav-label]` anchors that
 * actually rendered a `.panel`, so panels that return `null` when they don't
 * apply (no familiar, non-caster, …) stay the single source of truth and the
 * nav can never list a jump target that leads nowhere.
 *
 * Same CSS shape as BuildNav (it reuses the `build-nav*` classes): a sticky
 * vertical rail on wide viewports, a sticky horizontal chip row on narrow ones.
 */

type NavBadgeTone = "gold" | "dim" | "warn";

export interface NavBadge {
  count: number;
  tone: NavBadgeTone;
  title: string;
}

export interface Section {
  id: string;
  label: string;
  group: string;
}

function sameSections(a: readonly Section[], b: readonly Section[]): boolean {
  return a.length === b.length && a.every((s, i) => s.id === b[i]!.id && s.group === b[i]!.group);
}

/**
 * The destinations currently rendered under `containerSelector`, in document
 * order. Also the list the Settings search reads.
 */
export function useNavSections(containerSelector: string, revision: unknown): Section[] {
  const [sections, setSections] = useState<Section[]>([]);

  // Rescan on every revision change: a panel can appear or vanish live (summon
  // a familiar, drop the last prepared spell), and the panels commit before
  // this effect runs, so the DOM already reflects the new set.
  useEffect(() => {
    const nodes = document.querySelectorAll<HTMLElement>(containerSelector);
    const present: Section[] = [];
    for (const el of nodes) {
      if (!el.querySelector(".panel")) continue;
      present.push({
        id: el.id,
        label: el.dataset.navLabel ?? el.id,
        group: el.dataset.navGroup ?? "",
      });
    }
    setSections((prev) => (sameSections(prev, present) ? prev : present));
  }, [containerSelector, revision]);

  return sections;
}

function groupSections(sections: readonly Section[]) {
  const order: string[] = [];
  const byGroup = new Map<string, Section[]>();
  for (const section of sections) {
    let bucket = byGroup.get(section.group);
    if (!bucket) {
      bucket = [];
      byGroup.set(section.group, bucket);
      order.push(section.group);
    }
    bucket.push(section);
  }
  return order.map((group) => ({ group, items: byGroup.get(group)! }));
}

export function SectionNav({
  containerSelector,
  revision,
  ariaLabel,
  className,
  badges,
  inert,
  onActiveChange,
}: {
  /** Selector for the anchors to list, e.g. `".tracker-col [data-nav-label]"`. */
  containerSelector: string;
  /** Any value that changes when a panel may have appeared or vanished. */
  revision: unknown;
  ariaLabel: string;
  className?: string;
  badges?: Partial<Record<string, NavBadge>>;
  /** Shows the list without letting it be used. */
  inert?: boolean;
  /** Notified as the reader scrolls, so the app can remember the place. */
  onActiveChange?: (sectionId: string) => void;
}) {
  const sections = useNavSections(containerSelector, revision);
  const navRef = useRef<HTMLElement>(null);

  const ids = useMemo(() => sections.map((s) => s.id), [sections]);
  const { active, jumpTo } = useActiveSection(navRef, ids);

  useEffect(() => {
    if (active) onActiveChange?.(active);
  }, [active, onActiveChange]);

  const groups = useMemo(() => groupSections(sections), [sections]);
  const indexGroups = useMemo<IndexGroup[]>(
    () =>
      groups.map(({ group, items }) => ({
        label: group,
        entries: items.map((s) => ({ id: s.id, label: s.label, badge: badges?.[s.id] })),
      })),
    [groups, badges],
  );

  return (
    <nav
      ref={navRef}
      className={`build-nav${className ? ` ${className}` : ""}`}
      aria-label={ariaLabel}
      inert={inert}
    >
      <SectionIndex groups={indexGroups} active={active} onJump={jumpTo} />
      {groups.map(({ group, items }) => (
        <div className="play-nav-group-block" key={group}>
          {group ? <div className="play-nav-group">{group}</div> : null}
          {items.map((section) => {
            const badge = badges?.[section.id];
            return (
              <button
                key={section.id}
                type="button"
                className={`build-nav-item${active === section.id ? " active" : ""}`}
                onClick={() => jumpTo(section.id)}
                aria-current={active === section.id ? "true" : undefined}
                title={badge ? badge.title : section.label}
              >
                <span className="build-nav-label">{section.label}</span>
                {badge ? (
                  <span className={`build-nav-badge build-nav-badge--${badge.tone}`}>
                    {badge.count}
                  </span>
                ) : null}
              </button>
            );
          })}
        </div>
      ))}
    </nav>
  );
}
