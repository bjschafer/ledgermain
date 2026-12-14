/**
 * The structured filter dimensions of each searchable collection. Every
 * dimension is a plain value naming a stable id (a class tag, a feat type, a
 * kind label), so the whole state serializes into a hash URL without a
 * translation layer. A new dimension is one field on its
 * collection's state, one clause in its matcher, and one control on the page.
 */

import { optionFacetKind } from "../shared/classOptions.js";
import type { CollectionId } from "../shared/collections.js";
import { featFacetTags } from "../shared/facets.js";
import {
  armorFacetMatches,
  type ArmorFacets,
  itemFacetMatches,
  type ItemFacets,
  weaponFacetMatches,
  type WeaponFacets,
} from "../shared/gearFacets.js";
import type { ClassLevel, IndexEntry } from "../shared/indexCodec.js";
import {
  monsterCrUnits,
  monsterFacetMatches,
  type MonsterFacets,
} from "../shared/monsterFacets.js";
import { spellFacetMatches, type SpellActionFacets } from "../shared/spellFacets.js";

/** `null` means "no restriction" for every dimension. */
export interface SpellFacets extends SpellActionFacets {
  /** A class tag (`summonerUnchained`): filter and sort on that class's own level. */
  class: string | null;
  level: number | null;
}

export interface FeatFacets {
  /** One of `FEAT_TYPES`. */
  type: string | null;
}

export interface ClassOptionFacets {
  /** A class-option kind label. */
  kind: string | null;
}

/** Only collections with a filterable dimension appear here. */
export interface FacetState {
  spells: SpellFacets;
  feats: FeatFacets;
  monsters: MonsterFacets;
  "class-options": ClassOptionFacets;
  items: ItemFacets;
  weapons: WeaponFacets;
  armors: ArmorFacets;
}

export const EMPTY_FACETS: FacetState = {
  spells: { class: null, level: null, school: null, time: null, save: null },
  feats: { type: null },
  monsters: { crMin: null, crMax: null, type: null, size: null, environment: null },
  "class-options": { kind: null },
  items: { min: null, max: null, slot: null, magic: null },
  weapons: { min: null, max: null, proficiency: null, category: null },
  armors: { min: null, max: null, slot: null, proficiency: null },
};

/** Keep one collection's facets and reset every other's: leaving a collection clears its filters. */
export function keepFacets(facets: FacetState, collection: CollectionId | null): FacetState {
  return {
    spells: collection === "spells" ? facets.spells : EMPTY_FACETS.spells,
    feats: collection === "feats" ? facets.feats : EMPTY_FACETS.feats,
    monsters: collection === "monsters" ? facets.monsters : EMPTY_FACETS.monsters,
    "class-options":
      collection === "class-options" ? facets["class-options"] : EMPTY_FACETS["class-options"],
    items: collection === "items" ? facets.items : EMPTY_FACETS.items,
    weapons: collection === "weapons" ? facets.weapons : EMPTY_FACETS.weapons,
    armors: collection === "armors" ? facets.armors : EMPTY_FACETS.armors,
  };
}

/** Whether `entry` (already known to be in `collection`) passes that collection's facets. */
export function matchesFacets(
  entry: IndexEntry,
  collection: CollectionId | null,
  facets: FacetState,
): boolean {
  switch (collection) {
    case "spells":
      return matchesSpell(entry, facets.spells);
    case "feats":
      return facets.feats.type === null || featFacetTags(entry.facet).includes(facets.feats.type);
    case "monsters":
      return monsterFacetMatches(entry.monsterBits ?? 0, facets.monsters);
    case "class-options":
      return (
        facets["class-options"].kind === null ||
        optionFacetKind(entry.facet) === facets["class-options"].kind
      );
    case "items":
      return itemFacetMatches(entry.itemBits ?? 0, facets.items);
    case "weapons":
      return weaponFacetMatches(entry.weaponBits ?? 0, facets.weapons);
    case "armors":
      return armorFacetMatches(entry.armorBits ?? 0, facets.armors);
    default:
      return true;
  }
}

/** The level a spell is filed under on `classTag`'s list, if that class lists it. */
function levelFor(entry: IndexEntry, classTag: string): number | undefined {
  return entry.classLevels?.find(([tag]) => tag === classTag)?.[1];
}

/**
 * With a class: its own level (a spell it doesn't list is out). Without one:
 * any listed level, and the general level only for a spell no class lists.
 */
function matchesSpell(entry: IndexEntry, facets: SpellFacets): boolean {
  if (!spellFacetMatches(entry.spellBits ?? 0, facets)) return false;
  const { class: classTag, level } = facets;
  if (classTag !== null) {
    const own = levelFor(entry, classTag);
    return own !== undefined && (level === null || own === level);
  }
  if (level === null) return true;
  if (entry.classLevels && entry.classLevels.length > 0) {
    return entry.classLevels.some(([, listed]) => listed === level);
  }
  return entry.level === level;
}

/** The level a spell row sorts by: the chosen class's, else the chosen level, else its general one. */
export function spellSortLevel(entry: IndexEntry, { class: classTag, level }: SpellFacets): number {
  if (classTag !== null) return levelFor(entry, classTag) ?? entry.level;
  return level ?? entry.level;
}

/** Monster rows sort by CR in twenty-fourths; a statblock that prints no CR sorts last. */
export function monsterSortCr(entry: IndexEntry): number {
  return monsterCrUnits(entry.monsterBits ?? 0) ?? Number.MAX_SAFE_INTEGER;
}

/** Every level some spell is filed under, on any class list or generally, ascending. */
export function spellLevelChoices(entries: readonly IndexEntry[]): number[] {
  const levels = new Set<number>();
  for (const entry of entries) {
    if (entry.collection !== "spells") continue;
    levels.add(entry.level);
    for (const [, level] of entry.classLevels ?? []) levels.add(level);
  }
  return [...levels].sort((a, b) => a - b);
}

/** The display name for a class tag; an unnamed tag (the NPC adept) is capitalized. */
export function classDisplayName(tag: string, classNames: Record<string, string>): string {
  return classNames[tag] ?? `${tag.charAt(0).toUpperCase()}${tag.slice(1)}`;
}

/** The classes some spell lists, as `{ tag, name }` ordered by name; an unnamed tag (the NPC adept) is capitalized. */
export function spellClassChoices(
  classTags: readonly string[],
  classNames: Record<string, string>,
): { tag: string; name: string }[] {
  return classTags
    .map((tag) => ({ tag, name: classDisplayName(tag, classNames) }))
    .sort((a, b) => a.name.localeCompare(b.name));
}

/** How many classes a result row names before folding the rest into "+N more". */
const MAX_ROW_CLASSES = 4;

export interface LevelPart {
  text: string;
  /** The part the active filter is about; the row leads with it. */
  emphasis: boolean;
}

/**
 * The level text of a spell result row, as parts the view can style. A chosen
 * class shows only its own level. Otherwise each class is named with its level,
 * those at the chosen level first, and a spell no class lists shows its general
 * level.
 */
export function spellRowLevels(
  entry: IndexEntry,
  facets: SpellFacets,
  classNames: Record<string, string>,
): LevelPart[] {
  const name = (tag: string) => (classNames[tag] ?? tag).toLowerCase();
  const own = facets.class === null ? undefined : levelFor(entry, facets.class);
  if (facets.class !== null && own !== undefined) {
    return [{ text: `${name(facets.class)} ${own}`, emphasis: true }];
  }
  const classes = entry.classLevels ?? [];
  if (classes.length === 0) return [{ text: `level ${entry.level}`, emphasis: false }];

  const ordered = [...classes].sort(
    (a: ClassLevel, b: ClassLevel) =>
      Number(b[1] === facets.level) - Number(a[1] === facets.level) ||
      a[1] - b[1] ||
      name(a[0]).localeCompare(name(b[0])),
  );
  const parts = ordered.slice(0, MAX_ROW_CLASSES).map(([tag, level]) => ({
    text: `${name(tag)} ${level}`,
    emphasis: facets.level !== null && level === facets.level,
  }));
  if (ordered.length > MAX_ROW_CLASSES) {
    parts.push({ text: `+${ordered.length - MAX_ROW_CLASSES} more`, emphasis: false });
  }
  return parts;
}

/** One sentence naming which level the spell results are filtered and sorted on, or `null` with no filter. */
export function spellBasis(
  { class: classTag, level }: SpellFacets,
  classNames: Record<string, string>,
): string | null {
  if (classTag !== null) {
    const name = (classNames[classTag] ?? classTag).toLowerCase();
    return level === null
      ? `Every spell on the ${name} list, ordered by its ${name} level.`
      : `Spells on the ${name} list at ${name} level ${level}.`;
  }
  if (level === null) return null;
  return `Spells any class lists at level ${level}. A spell no class lists uses its general level.`;
}
