/**
 * The Build tab's sections, in the order they are laid out, and the
 * "unfinished business" badge each one carries.
 *
 * Pure and DOM-free so three callers can share one answer: the Build nav rail
 * that draws the badges, the mode tab that sums them into a single cue, the
 * Build review panel, and the level-up toast, which needs to know where to
 * send a player who has just earned a feat and a pile of skill ranks. The
 * badge layer reads the same review the panel lists (see
 * `model/buildReview.ts`), so the two can never disagree about what is
 * outstanding; the review in turn reads the model functions each section's
 * own header already shows.
 */
import type { CharacterDoc, RefData } from "@pf1/schema";

import { buildReview } from "./buildReview.js";
import { spellsPanelVisible } from "./spellcasting.js";

export interface BuildSection {
  /** DOM id of the anchor `App.tsx`'s Workbench wraps the panel in. */
  id: string;
  label: string;
  /** The step numeral the nav rail and the panel header print. */
  step: string;
}

const ROMAN_NUMERALS = ["i", "ii", "iii", "iv", "v", "vi", "vii", "viii", "ix", "x", "xi", "xii"];

/**
 * Numbered by position. Spells is last and the only section that hides, so the
 * visible steps stay consecutive without renumbering per character.
 */
export const BUILD_SECTIONS: readonly BuildSection[] = [
  { id: "section-identity", label: "Identity" },
  { id: "section-abilities", label: "Abilities" },
  { id: "section-race", label: "Race" },
  { id: "section-traits", label: "Traits" },
  { id: "section-classes", label: "Classes" },
  { id: "section-hp", label: "Hit Points" },
  { id: "section-skills", label: "Skills" },
  { id: "section-feats", label: "Feats" },
  { id: "section-custom-abilities", label: "Custom" },
  { id: "section-gear", label: "Gear" },
  { id: "section-weapons", label: "Weapons" },
  { id: "section-spells", label: "Spells" },
].map((s, i) => ({ ...s, step: ROMAN_NUMERALS[i]! }));

/** The numeral a section's panel header prints, matching the nav rail. */
export function sectionStep(sectionId: string): string | undefined {
  return BUILD_SECTIONS.find((s) => s.id === sectionId)?.step;
}

export type BadgeTone = "gold" | "dim" | "warn";

export interface Badge {
  count: number;
  tone: BadgeTone;
  title: string;
}

export type AttentionBadges = Partial<Record<string, Badge>>;

/** The sections to draw for this character: the Spells panel hides itself for a non-caster. */
export function visibleBuildSections(doc: CharacterDoc, refData: RefData): BuildSection[] {
  return BUILD_SECTIONS.filter(
    (s) => s.id !== "section-spells" || spellsPanelVisible(doc, refData),
  );
}

/**
 * Per-section rollup of the Build review: one badge per section with
 * something outstanding. `problem` entries read warn, `decision` gold,
 * `reminder` dim — so optional or table-dependent items never count toward
 * the mode-tab cue or a level-up jump. A section only ever carries one badge:
 * the most serious kind present, with the count summed across its entries.
 */
export function attentionBadges(doc: CharacterDoc, refData: RefData): AttentionBadges {
  const badges: AttentionBadges = {};
  for (const entry of buildReview(doc, refData)) {
    if (entry.kind === "reminder") continue;
    const section = entry.target.section;
    const tone: BadgeTone = entry.kind === "problem" ? "warn" : "gold";
    const existing = badges[section];
    if (!existing) {
      badges[section] = { count: 1, tone, title: entry.title };
    } else if (existing.tone !== "warn" && tone === "warn") {
      badges[section] = { count: existing.count + 1, tone, title: entry.title };
    } else {
      existing.count += 1;
    }
  }
  return badges;
}

/**
 * How many open build choices to cue on the Build mode tab. Dim/informational
 * badges (traits) don't count; the tab cue only fires for things the player
 * almost certainly wants to spend.
 */
export function attentionTotal(badges: AttentionBadges): number {
  return Object.values(badges)
    .filter((b) => b != null && b.tone !== "dim")
    .reduce((sum, b) => sum + b!.count, 0);
}

/**
 * The topmost section with something worth spending, in layout order, or
 * `undefined` when nothing is outstanding. Dim badges are skipped for the same
 * reason `attentionTotal` skips them: a trait short of the expected count is
 * not somewhere to send a player who just levelled.
 */
export function firstAttentionSection(badges: AttentionBadges): string | undefined {
  return BUILD_SECTIONS.find((s) => {
    const badge = badges[s.id];
    return badge != null && badge.tone !== "dim";
  })?.id;
}
