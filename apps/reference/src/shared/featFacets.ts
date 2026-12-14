/**
 * The structured feat prerequisites a result row can filter on. The feat graph
 * already resolves every prerequisite to the prerequisite feat's URL id, so the
 * index carries those same ids: the search page never re-resolves a name.
 *
 * A feat's published requirements are mostly prose. Only the requirements the
 * data pipeline parsed into `FeatPrerequisites` are here; a feat with none
 * carries no facts, which is different from a recorded minimum of zero.
 */

import type { AbilityId, Feat } from "@pf1/schema";

/** Ability requirements in the order the panel offers them. */
export const FEAT_ABILITY_IDS: readonly AbilityId[] = ["str", "dex", "con", "int", "wis", "cha"];

export const FEAT_ABILITY_LABEL: Record<AbilityId, string> = {
  str: "Strength",
  dex: "Dexterity",
  con: "Constitution",
  int: "Intelligence",
  wis: "Wisdom",
  cha: "Charisma",
};

export interface FeatAbilityRequirement {
  ability: string;
  min: number;
}

/** The structured requirements a feat row carries, absent when none were parsed. */
export interface FeatPrereqFacts {
  /** Directly required feat ids. */
  required: string[];
  /** Groups of alternative feat ids: any one member satisfies the group. */
  anyOf: string[][];
  /** Minimum base attack bonus, when recorded; `0` is a recorded zero. */
  bab?: number;
  abilities: FeatAbilityRequirement[];
}

/** The facts for `feat`'s rewritten (URL-id) prerequisites, or `null` when none are structured. */
export function featPrereqFacts(feat: Feat): FeatPrereqFacts | null {
  const p = feat.prerequisites;
  const required = [...new Set(p.feats.map((ref) => ref.id))];
  const anyOf = (p.featsAnyOf ?? []).map((group) => [...new Set(group.map((ref) => ref.id))]);
  const abilities = p.abilities.map(({ ability, min }) => ({ ability, min }));
  if (
    required.length === 0 &&
    anyOf.length === 0 &&
    p.bab === undefined &&
    abilities.length === 0
  ) {
    return null;
  }
  return { required, anyOf, ...(p.bab === undefined ? {} : { bab: p.bab }), abilities };
}

const ID_SEPARATORS = /[,|;:]/;

function encodeIds(ids: readonly string[]): string {
  for (const id of ids) {
    if (id === "" || ID_SEPARATORS.test(id)) {
      throw new Error(`[featFacets] feat id "${id}" does not fit the row metadata format`);
    }
  }
  return ids.join(",");
}

/** The row metadata string: required ids; any-of groups; BAB; ability minimums. */
export function encodeFeatMeta(facts: FeatPrereqFacts): string {
  const groups = facts.anyOf.map((group) => encodeIds(group)).join("|");
  const abilities = facts.abilities.map(({ ability, min }) => `${ability}:${min}`).join(",");
  return [
    encodeIds(facts.required),
    groups,
    facts.bab === undefined ? "" : String(facts.bab),
    abilities,
  ].join(";");
}

/** The facts encoded by `encodeFeatMeta`, or `null` for an empty string. */
export function decodeFeatMeta(meta: string): FeatPrereqFacts | null {
  const [requiredField = "", anyOfField = "", babField = "", abilityField = ""] = meta.split(";");
  const required = requiredField === "" ? [] : requiredField.split(",").filter(Boolean);
  const anyOf =
    anyOfField === ""
      ? []
      : anyOfField
          .split("|")
          .map((group) => group.split(",").filter(Boolean))
          .filter((group) => group.length > 0);
  const bab = /^\d+$/.test(babField) ? Number.parseInt(babField, 10) : undefined;
  const abilities: FeatAbilityRequirement[] = [];
  if (abilityField !== "") {
    for (const pair of abilityField.split(",")) {
      const [ability, minField] = pair.split(":");
      const min = Number.parseInt(minField ?? "", 10);
      if (ability && Number.isInteger(min) && min >= 0) abilities.push({ ability, min });
    }
  }
  if (required.length === 0 && anyOf.length === 0 && bab === undefined && abilities.length === 0) {
    return null;
  }
  return { required, anyOf, ...(bab === undefined ? {} : { bab }), abilities };
}
