import { useEffect, useMemo, useRef } from "react";

import {
  attentionBadges,
  visibleBuildSections,
  type AttentionBadges,
} from "../../model/buildSections.js";
import { SectionIndex } from "../SectionIndex.js";
import { useActiveSection } from "../../state/useActiveSection.js";
import type { BuilderProps } from "./types.js";

/**
 * Section-jump navigation for Build mode. A single `<nav>` whose CSS shape
 * changes at the 940px breakpoint — a sticky vertical rail on wide viewports,
 * a sticky horizontal chip row under that on narrow ones (see styles.css's
 * "Build nav" section).
 *
 * Anchors are `id="section-<id>"` wrapper `div`s that `App.tsx`'s Workbench
 * places around each of the 12 build panels. Active-section tracking and jump
 * alignment are `useActiveSection`, shared with the Play and Settings rails.
 *
 * The section list and the badge counts are `model/buildSections.ts` — the
 * mode tab and the level-up toast read the same answers.
 */

/** React binding for `attentionBadges`; the math itself is pure and lives in the model. */
export function useAttentionBadges({
  doc,
  refData,
}: Pick<BuilderProps, "doc" | "refData">): AttentionBadges {
  return useMemo(() => attentionBadges(doc, refData), [doc, refData]);
}

export function BuildNav({
  doc,
  refData,
  onActiveChange,
}: BuilderProps & { onActiveChange?: (sectionId: string) => void }) {
  const badges = useAttentionBadges({ doc, refData });
  const navRef = useRef<HTMLElement>(null);

  const sections = useMemo(() => visibleBuildSections(doc, refData), [doc, refData]);
  const ids = useMemo(() => sections.map((s) => s.id), [sections]);
  const { active, jumpTo } = useActiveSection(navRef, ids);

  useEffect(() => {
    if (active) onActiveChange?.(active);
  }, [active, onActiveChange]);

  return (
    <nav ref={navRef} className="build-nav" aria-label="Jump to build section">
      <SectionIndex
        groups={[
          {
            label: "",
            entries: sections.map((s) => ({
              id: s.id,
              label: s.label,
              step: s.step,
              badge: badges[s.id],
            })),
          },
        ]}
        active={active}
        onJump={jumpTo}
      />
      {sections.map((section) => {
        const badge = badges[section.id];
        return (
          <button
            key={section.id}
            type="button"
            className={`build-nav-item${active === section.id ? " active" : ""}`}
            onClick={() => jumpTo(section.id)}
            aria-current={active === section.id ? "true" : undefined}
            title={badge ? badge.title : section.label}
          >
            <span className="build-nav-step">{section.step}</span>
            <span className="build-nav-label">{section.label}</span>
            {badge ? (
              <span className={`build-nav-badge build-nav-badge--${badge.tone}`}>
                {badge.count}
              </span>
            ) : null}
          </button>
        );
      })}
    </nav>
  );
}
