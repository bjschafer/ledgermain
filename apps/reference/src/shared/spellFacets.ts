import type { Spell, SpellAction } from "@pf1/schema";

import { SCHOOL_NAME } from "./format.js";

export type SpellSchool = keyof typeof SCHOOL_NAME;
export const CASTING_LABELS = {
  immediate: "Immediate action",
  swift: "Swift action",
  free: "Free action",
  move: "Move action",
  standard: "Standard action",
  full: "Full-round action",
  round: "Rounds",
  minute: "Minutes",
  hour: "Hours",
  special: "Special casting time",
} as const;
export type CastingUnit = keyof typeof CASTING_LABELS;

export const SAVE_LABELS = {
  fort: "Fortitude",
  ref: "Reflex",
  will: "Will",
  none: "None",
  special: "Special / see text",
} as const;
export type SpellSave = keyof typeof SAVE_LABELS;

export function facetId<T extends string>(
  labels: Record<T, string>,
  value: string | null,
): T | null {
  return value !== null && Object.hasOwn(labels, value) ? (value as T) : null;
}

export interface SpellActionFacets {
  school: SpellSchool | null;
  time: CastingUnit | null;
  save: SpellSave | null;
}

export const SPELL_ACTION_FILTERS = [
  { key: "school", label: "School", any: "Any school", options: SCHOOL_NAME },
  { key: "time", label: "Casting time", any: "Any casting time", options: CASTING_LABELS },
  { key: "save", label: "Saving throw", any: "Any saving throw", options: SAVE_LABELS },
] as const;

const labels: Record<keyof SpellActionFacets, Readonly<Record<string, string>>> = {
  school: SCHOOL_NAME,
  time: CASTING_LABELS,
  save: SAVE_LABELS,
};

const schools = Object.keys(SCHOOL_NAME);
const castingUnits = Object.keys(CASTING_LABELS);
const saves = Object.keys(SAVE_LABELS);

// Low nibble: school ordinal (0 = unknown). Next 5 bits: save set. Remaining bits: casting units.
const SCHOOL_BITS = 4;
const SAVE_BITS = 5;
const SCHOOL_MASK = (1 << SCHOOL_BITS) - 1;
const saveBit = (save: SpellSave) => 1 << (SCHOOL_BITS + saves.indexOf(save));
const timeBit = (unit: CastingUnit) => 1 << (SCHOOL_BITS + SAVE_BITS + castingUnits.indexOf(unit));

export function spellFacetMatches(bits: number, facets: SpellActionFacets): boolean {
  return (
    (facets.school === null || (bits & SCHOOL_MASK) === schools.indexOf(facets.school) + 1) &&
    (facets.time === null || (bits & timeBit(facets.time)) !== 0) &&
    (facets.save === null || (bits & saveBit(facets.save)) !== 0)
  );
}

export function spellFacetLabel<K extends keyof SpellActionFacets>(
  key: K,
  value: NonNullable<SpellActionFacets[K]>,
): string {
  return labels[key][value]!;
}

export function saveFact(save: SpellSave): string {
  if (save === "none") return "No save";
  if (save === "special") return "Save: see text";
  return `${SAVE_LABELS[save]} save`;
}

/** An explicit Cast/Use action distinguishes casting from operating an ongoing spell. */
export function castingActions(spell: Pick<Spell, "actions">): readonly SpellAction[] {
  const isCast = (action: SpellAction) =>
    (action.name === "Use" || action.name === "Cast") &&
    facetId(CASTING_LABELS, action.activation?.type ?? null) !== null;
  if (spell.actions.length < 2 || !spell.actions.some(isCast)) return spell.actions;
  return spell.actions.filter(isCast);
}

function saveBits(save: SpellAction["save"]): number {
  if (!save) return 0;
  const text = save.description?.trim() ?? "";
  const type = facetId(SAVE_LABELS, save.type ?? null);
  let bits = type === null || type === "none" ? 0 : saveBit(type);
  // A printed line can name an additional save not represented by the type code.
  if (/\bfortitude(?:\s+(?:half\w*|negate\w*|partial)\b|$)/i.test(text)) bits |= saveBit("fort");
  if (/\breflex(?:\s+(?:half\w*|negate\w*|partial)\b|$)/i.test(text)) bits |= saveBit("ref");
  if (/\bwill(?:\s+(?:half\w*|negate\w*|partial|disbelief)\b|$)/i.test(text))
    bits |= saveBit("will");
  if (bits) return bits;
  if (/^none$/i.test(text) || (text === "" && type === "none")) return saveBit("none");
  return text ? saveBit("special") : 0;
}

export function spellSearchBits(spell: Pick<Spell, "school" | "actions">): number {
  let bits = schools.indexOf(spell.school ?? "") + 1;
  for (const action of castingActions(spell)) {
    const unit = facetId(CASTING_LABELS, action.activation?.type ?? null);
    if (unit !== null) bits |= timeBit(unit);
  }
  let recordedSaves = 0;
  for (const action of spell.actions) recordedSaves |= saveBits(action.save);
  const none = saveBit("none");
  // Don't advertise unqualified "No save" when another action records a save or a qualification.
  return bits | (recordedSaves === none ? none : recordedSaves & ~none);
}
