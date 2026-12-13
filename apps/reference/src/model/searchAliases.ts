import type { CollectionId } from "../shared/collections.js";

/** An entry an alias resolves to; `anchor` names a section inside a rules page. */
export interface AliasTarget {
  collection: CollectionId;
  id: string;
  anchor?: string;
}

export interface SearchAlias {
  /** The normalized whole query that triggers this alias. */
  query: string;
  /** Where the targets sort against name matches; lower is better. */
  rank: number;
  targets: readonly AliasTarget[];
}

/**
 * Table shorthand is the whole query a player meant, so it sorts just below an
 * exact name and above every substring match. "DR" should reach Damage
 * Reduction, not Drag.
 */
export const SHORTHAND_ALIAS_RANK = 0.5;

/**
 * A related term sorts after names that start with the query and ahead of
 * mid-name substrings: "sneak" keeps the Sneak Attack entries first and puts
 * Stealth right after them, not at the bottom of the page.
 */
export const RELATED_ALIAS_RANK = 1.5;

export const SEARCH_ALIASES: readonly SearchAlias[] = [
  {
    query: "clw",
    rank: SHORTHAND_ALIAS_RANK,
    targets: [{ collection: "spells", id: "cure-light-wounds" }],
  },
  {
    query: "aoo",
    rank: SHORTHAND_ALIAS_RANK,
    targets: [{ collection: "rules", id: "attacks-of-opportunity" }],
  },
  {
    query: "dr",
    rank: SHORTHAND_ALIAS_RANK,
    targets: [
      { collection: "rules", id: "damage-reduction" },
      { collection: "rules", id: "common-terms", anchor: "damage-reduction-dr" },
    ],
  },
  {
    query: "sr",
    rank: SHORTHAND_ALIAS_RANK,
    targets: [
      { collection: "rules", id: "special-abilities-spell-resistance" },
      { collection: "rules", id: "common-terms", anchor: "spell-resistance-sr" },
      { collection: "spells", id: "spell-resistance" },
    ],
  },
  {
    query: "cmd",
    rank: SHORTHAND_ALIAS_RANK,
    targets: [
      {
        collection: "rules",
        id: "special-attacks-combat-maneuvers",
        anchor: "combat-maneuver-defense",
      },
      { collection: "rules", id: "common-terms", anchor: "combat-maneuver-defense-cmd" },
    ],
  },
  {
    query: "twf",
    rank: SHORTHAND_ALIAS_RANK,
    targets: [
      { collection: "rules", id: "two-weapon-fighting" },
      { collection: "feats", id: "two-weapon-fighting" },
    ],
  },
  {
    query: "sneak",
    rank: RELATED_ALIAS_RANK,
    targets: [{ collection: "rules", id: "stealth" }],
  },
];

/** Query words that mean another word in a name ("5 ft step" -> Take 5-Foot Step). */
export const TOKEN_ALIASES: Readonly<Record<string, string>> = {
  ft: "foot",
  feet: "foot",
};
