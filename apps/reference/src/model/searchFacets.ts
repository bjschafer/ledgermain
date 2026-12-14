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
  FEAT_ABILITY_IDS,
  FEAT_ABILITY_LABEL,
  type FeatPrereqFacts,
} from "../shared/featFacets.js";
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
  /** A feat id that must be a direct prerequisite, required or one of the alternatives. */
  prereq: string | null;
  /** The highest recorded base attack minimum to include, inclusive. */
  bab: number | null;
  /** An ability id (`str`, `dex`, …) whose recorded minimum must be at most `abilityMax`. */
  ability: string | null;
  /** The highest recorded minimum for `ability` to include, inclusive. */
  abilityMax: number | null;
}

export interface ClassOptionFacets {
  /** A class-option kind label. */
  kind: string | null;
  /** A class tag that must own the option. */
  classTag: string | null;
  /** The highest recorded minimum level to include, inclusive. */
  level: number | null;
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
  feats: { type: null, prereq: null, bab: null, ability: null, abilityMax: null },
  monsters: { crMin: null, crMax: null, type: null, size: null, environment: null },
  "class-options": { kind: null, classTag: null, level: null },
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
      return matchesFeat(entry, facets.feats);
    case "monsters":
      return monsterFacetMatches(entry.monsterBits ?? 0, facets.monsters);
    case "class-options":
      return matchesOption(entry, facets["class-options"]);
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

/** How `id` satisfies a feat's prerequisites, or `null` when it does not. */
function featRequires(facts: FeatPrereqFacts | undefined, id: string): "required" | "anyOf" | null {
  if (!facts) return null;
  if (facts.required.includes(id)) return "required";
  return facts.anyOf.some((group) => group.includes(id)) ? "anyOf" : null;
}

/** Type, direct prerequisite feat, recorded BAB minimum and recorded ability minimum. */
function matchesFeat(entry: IndexEntry, facets: FeatFacets): boolean {
  if (facets.type !== null && !featFacetTags(entry.facet).includes(facets.type)) return false;
  const facts = entry.featPrereqs;
  if (facets.prereq !== null && featRequires(facts, facets.prereq) === null) return false;
  if (facets.bab !== null && (facts?.bab === undefined || facts.bab > facets.bab)) return false;
  if (facets.ability !== null) {
    const requirement = facts?.abilities.find(({ ability }) => ability === facets.ability);
    if (!requirement) return false;
    if (facets.abilityMax !== null && requirement.min > facets.abilityMax) return false;
  }
  return true;
}

/** Whether a class-option row belongs to `facets.classTag` and records a level at or below the cutoff. */
export function optionMatchesClassLevel(
  entry: IndexEntry,
  facets: Pick<ClassOptionFacets, "classTag" | "level">,
): boolean {
  if (facets.classTag !== null && !(entry.optionClasses ?? []).includes(facets.classTag)) {
    return false;
  }
  if (facets.level !== null) {
    if (entry.optionLevel === undefined || entry.optionLevel > facets.level) return false;
  }
  return true;
}

function matchesOption(entry: IndexEntry, facets: ClassOptionFacets): boolean {
  if (facets.kind !== null && optionFacetKind(entry.facet) !== facets.kind) return false;
  return optionMatchesClassLevel(entry, facets);
}

/** A feat that some other feat names as a direct prerequisite. */
export interface FeatPrereqChoice {
  id: string;
  name: string;
}

/** Every feat some feat names as a prerequisite, required or alternative, ordered by name. */
export function featPrereqChoices(entries: readonly IndexEntry[]): FeatPrereqChoice[] {
  const names = new Map<string, string>();
  for (const entry of entries) {
    if (entry.collection === "feats" && entry.anchor === undefined) names.set(entry.id, entry.name);
  }
  const ids = new Set<string>();
  for (const entry of entries) {
    if (entry.collection !== "feats") continue;
    for (const id of entry.featPrereqs?.required ?? []) ids.add(id);
    for (const group of entry.featPrereqs?.anyOf ?? []) {
      for (const id of group) ids.add(id);
    }
  }
  return [...ids]
    .flatMap((id) => {
      const name = names.get(id);
      return name === undefined ? [] : [{ id, name }];
    })
    .sort((a, b) => a.name.localeCompare(b.name));
}

/** Every recorded base attack minimum, ascending. A recorded zero is a value like any other. */
export function featBabChoices(entries: readonly IndexEntry[]): number[] {
  const values = new Set<number>();
  for (const entry of entries) {
    if (entry.collection === "feats" && entry.featPrereqs?.bab !== undefined) {
      values.add(entry.featPrereqs.bab);
    }
  }
  return [...values].sort((a, b) => a - b);
}

/** Every ability some feat records a minimum for, in the panel's fixed order. */
export function featAbilityChoices(entries: readonly IndexEntry[]): string[] {
  const values = new Set<string>();
  for (const entry of entries) {
    if (entry.collection !== "feats") continue;
    for (const { ability } of entry.featPrereqs?.abilities ?? []) values.add(ability);
  }
  return FEAT_ABILITY_IDS.filter((ability) => values.has(ability));
}

/** Every recorded minimum for `ability`, or for any ability when it is `null`, ascending. */
export function featAbilityMinChoices(
  entries: readonly IndexEntry[],
  ability: string | null,
): number[] {
  const values = new Set<number>();
  for (const entry of entries) {
    if (entry.collection !== "feats") continue;
    for (const requirement of entry.featPrereqs?.abilities ?? []) {
      if (ability === null || requirement.ability === ability) values.add(requirement.min);
    }
  }
  return [...values].sort((a, b) => a - b);
}

/** The player-facing name of an ability id. */
export function featAbilityName(ability: string): string {
  return FEAT_ABILITY_LABEL[ability as keyof typeof FEAT_ABILITY_LABEL] ?? ability;
}

/** A class that owns at least one page of the selected kind, with its page count. */
export interface OptionClassChoice {
  tag: string;
  name: string;
  count: number;
}

/** Every class owning a page of `kind` (or of any kind when `null`), ordered by name. */
export function optionClassChoices(
  entries: readonly IndexEntry[],
  kind: string | null,
  classNames: Record<string, string>,
): OptionClassChoice[] {
  const counts = new Map<string, number>();
  for (const entry of entries) {
    if (entry.collection !== "class-options" || entry.anchor !== undefined) continue;
    if (kind !== null && optionFacetKind(entry.facet) !== kind) continue;
    for (const tag of entry.optionClasses ?? []) counts.set(tag, (counts.get(tag) ?? 0) + 1);
  }
  return [...counts]
    .map(([tag, count]) => ({ tag, name: classDisplayName(tag, classNames), count }))
    .sort((a, b) => a.name.localeCompare(b.name));
}

/** Every recorded class-option level, ascending. Pages and powers both count. */
export function optionLevelChoices(entries: readonly IndexEntry[]): number[] {
  const values = new Set<number>();
  for (const entry of entries) {
    if (entry.collection === "class-options" && entry.optionLevel !== undefined) {
      values.add(entry.optionLevel);
    }
  }
  return [...values].sort((a, b) => a - b);
}

/** The requirement facts a feat row shows while a structured feat filter is active. */
export function featRowFacts(
  entry: IndexEntry,
  facets: FeatFacets,
  names: ReadonlyMap<string, string>,
): string[] {
  if (facets.prereq === null && facets.bab === null && facets.ability === null) return [];
  const facts = entry.featPrereqs;
  const parts: string[] = [];
  if (facets.prereq !== null) {
    const relation = featRequires(facts, facets.prereq);
    const name = names.get(facets.prereq) ?? facets.prereq;
    if (relation === "required") parts.push(`needs ${name}`);
    else if (relation === "anyOf") {
      const group = facts?.anyOf.find((members) => members.includes(facets.prereq!)) ?? [];
      parts.push(
        group.length > 1
          ? `needs one of ${group.map((id) => names.get(id) ?? id).join(", ")}`
          : `needs ${name}`,
      );
    }
  }
  if (facets.bab !== null && facts?.bab !== undefined) parts.push(`BAB +${facts.bab}`);
  if (facets.ability !== null) {
    const requirement = facts?.abilities.find(({ ability }) => ability === facets.ability);
    if (requirement) parts.push(`${featAbilityName(requirement.ability)} ${requirement.min}`);
  }
  return parts;
}

/** The class names and recorded level a class-option row shows while either filter is active. */
export function optionRowFacts(
  entry: IndexEntry,
  facets: ClassOptionFacets,
  classNames: Record<string, string>,
): string[] {
  if (facets.classTag === null && facets.level === null) return [];
  const parts: string[] = [];
  if (facets.classTag !== null) {
    parts.push(classDisplayName(facets.classTag, classNames));
  } else {
    const names = (entry.optionClasses ?? []).map((tag) => classDisplayName(tag, classNames));
    if (names.length > 2) parts.push(`${names.slice(0, 2).join(", ")} +${names.length - 2}`);
    else if (names.length > 0) parts.push(names.join(", "));
  }
  if (facets.level !== null) {
    parts.push(
      entry.optionLevel === undefined ? "level not recorded" : `level ${entry.optionLevel}`,
    );
  }
  return parts;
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
