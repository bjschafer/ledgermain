import type { CollectionId } from "./collections.js";

/**
 * A hand-curated answer to the question a page leaves open: the label is the
 * table question, the target is the passage that answers it. Keys are
 * `<collection>:<id>`, matching the URL the page already has.
 */
export interface RelatedRuleLink {
  label: string;
  collection: CollectionId;
  id: string;
  /** `?s=` anchor on a rules or class-option page. */
  section?: string;
}

export const RELATED_RULES: Readonly<Record<string, readonly RelatedRuleLink[]>> = {
  "conditions:grappled": [
    {
      label: "Escape a grapple",
      collection: "rules",
      id: "grapple",
      section: "if-you-are-grappled",
    },
    // The paragraph on maintaining the hold is the page's introduction, before its first heading.
    { label: "Keep a grapple going", collection: "rules", id: "grapple" },
    {
      label: "Cast while grappled",
      collection: "rules",
      id: "concentration",
      section: "grappled-or-pinned",
    },
  ],
  "conditions:prone": [
    { label: "Stand up", collection: "rules", id: "stand-up" },
    {
      label: "Provoking an attack of opportunity",
      collection: "rules",
      id: "attacks-of-opportunity",
      section: "provoking-an-attack-of-opportunity",
    },
    { label: "Crawl", collection: "rules", id: "move", section: "crawling" },
  ],
  "conditions:unconscious": [
    { label: "Dying at negative hit points", collection: "rules", id: "dying-negative-hit-points" },
    { label: "Stabilize", collection: "rules", id: "stable-characters-and-recovery" },
    {
      label: "Healing a dying character",
      collection: "rules",
      id: "healing",
      section: "magical-healing",
    },
  ],
  "spells:invisibility": [
    { label: "Spot an invisible creature", collection: "rules", id: "invisibility" },
    {
      label: "Total concealment and miss chance",
      collection: "rules",
      id: "concealment",
      section: "total-concealment",
    },
    { label: "Attack an unseen foe", collection: "rules", id: "conditions", section: "invisible" },
  ],
  "rules:invisibility": [
    { label: "The invisibility spell", collection: "spells", id: "invisibility" },
    { label: "Seeing the unseen", collection: "spells", id: "see-invisibility" },
    {
      label: "Total concealment and miss chance",
      collection: "rules",
      id: "concealment",
      section: "total-concealment",
    },
  ],
  "spells:haste": [
    { label: "Counter it with slow", collection: "spells", id: "slow" },
    { label: "Extra attack on a full attack", collection: "rules", id: "full-attack" },
    {
      label: "Which bonuses stack",
      collection: "rules",
      id: "combining-magic-effects",
      section: "stacking-effects",
    },
  ],
  // Prerequisites and follow-on feats already have their own sections on a feat
  // page, so this set stays on the damage rules those sections do not cover.
  "feats:power-attack": [
    {
      label: "Wielding a weapon two-handed",
      collection: "rules",
      id: "damage",
      section: "wielding-a-weapon-two-handed",
    },
    { label: "Melee attack bonus", collection: "rules", id: "attack-bonus", section: "melee" },
  ],
};
