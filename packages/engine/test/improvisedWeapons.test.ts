/**
 * Fixture tests for improvised weapons (CRB p. 144): the flat -4
 * non-proficient attack penalty on a `WeaponInstance` marked `improvised`,
 * its waiver by Catch Off-Guard (melee) or Throw Anything (ranged), and that
 * it never stacks with the ordinary non-proficient -4.
 */

import { describe, expect, it } from "bun:test";

import type { CharacterDoc, WeaponInstance } from "@pf1/schema";
import { loadRefData } from "@pf1/data-pipeline";

import { compute } from "../src/index.js";

const ref = loadRefData();

function raceId(name: string): string {
  const entry = Object.entries(ref.races).find(([, r]) => r.name === name);
  if (!entry) throw new Error(`race not found: ${name}`);
  return entry[0];
}

function featId(name: string): string {
  const entry = Object.entries(ref.feats).find(([, f]) => f.name === name);
  if (!entry) throw new Error(`feat not found: ${name}`);
  return entry[0];
}

const CATCH_OFF_GUARD = featId("Catch Off-Guard");
const THROW_ANYTHING = featId("Throw Anything");

const FIGHTER = [{ tag: "fighter", level: 1 }];
const WIZARD = [{ tag: "wizard", level: 1 }];

const LONGSWORD: WeaponInstance = {
  name: "Longsword",
  attackAbility: "str",
  group: "longsword",
  category: "melee",
  proficiency: "martial",
};

const SHORTBOW: WeaponInstance = {
  name: "Shortbow",
  attackAbility: "dex",
  damageAbility: "none",
  group: "shortbow",
  category: "ranged",
  proficiency: "martial",
};

/** Compute one fixture character and return its single weapon's attack stat. */
function attackFor(over: {
  classes?: { tag: string; level: number }[];
  feats?: string[];
  weapons?: WeaponInstance[];
}) {
  const doc: CharacterDoc = {
    schemaVersion: 1,
    id: "improvised-test",
    ownerId: "tester",
    version: 1,
    updatedAt: "2026-01-01T00:00:00.000Z",
    identity: {
      name: "Test",
      race: raceId("Human"),
      classes: over.classes ?? [],
    },
    abilities: { str: 10, dex: 10, con: 10, int: 10, wis: 10, cha: 10 },
    build: {
      feats: over.feats ?? [],
      skillRanks: {},
      classFeatureChoices: [],
      spells: { known: [] },
      gear: [],
      weapons: over.weapons ?? [],
    },
    live: {
      hp: { current: 0, temp: 0, nonlethal: 0 },
      conditions: [],
      activeBuffs: [],
      resources: {},
    },
  };
  return compute(doc, ref).attacks[0]!.attack;
}

describe("improvised weapon attack penalty (CRB p. 144)", () => {
  it("a proficient wielder still takes -4 with an improvised weapon", () => {
    const attack = attackFor({
      classes: FIGHTER,
      weapons: [{ ...LONGSWORD, improvised: true }],
    });
    expect(attack.components.find((c) => c.source === "Longsword (improvised weapon)")).toEqual({
      source: "Longsword (improvised weapon)",
      type: "penalty",
      value: -4,
      applied: true,
    });
    expect(attack.components.some((c) => c.source.includes("non-proficient"))).toBe(false);
    // Fighter: BAB 1, Str 0, improvised -4 = -3.
    expect(attack.total).toBe(-3);
  });

  it("Catch Off-Guard waives the melee penalty", () => {
    const attack = attackFor({
      classes: FIGHTER,
      feats: [CATCH_OFF_GUARD],
      weapons: [{ ...LONGSWORD, improvised: true }],
    });
    expect(attack.components.some((c) => c.source.includes("improvised weapon"))).toBe(false);
    // BAB 1 + Str 0, no penalty.
    expect(attack.total).toBe(1);
  });

  it("Throw Anything does not waive a melee improvised weapon", () => {
    const attack = attackFor({
      classes: FIGHTER,
      feats: [THROW_ANYTHING],
      weapons: [{ ...LONGSWORD, improvised: true }],
    });
    expect(attack.total).toBe(-3);
  });

  it("a ranged improvised weapon takes -4, waived by Throw Anything", () => {
    const penalized = attackFor({
      classes: FIGHTER,
      weapons: [{ ...SHORTBOW, improvised: true }],
    });
    expect(penalized.components.find((c) => c.source === "Shortbow (improvised weapon)")).toEqual({
      source: "Shortbow (improvised weapon)",
      type: "penalty",
      value: -4,
      applied: true,
    });
    // BAB 1 + Dex 0 - 4 = -3.
    expect(penalized.total).toBe(-3);

    const waived = attackFor({
      classes: FIGHTER,
      feats: [THROW_ANYTHING],
      weapons: [{ ...SHORTBOW, improvised: true }],
    });
    expect(waived.components.some((c) => c.source.includes("improvised weapon"))).toBe(false);
    expect(waived.total).toBe(1);
  });

  it("Catch Off-Guard does not waive a ranged improvised weapon", () => {
    const attack = attackFor({
      classes: FIGHTER,
      feats: [CATCH_OFF_GUARD],
      weapons: [{ ...SHORTBOW, improvised: true }],
    });
    expect(attack.total).toBe(-3);
  });

  it("replaces the ordinary non-proficient -4 instead of stacking a second one", () => {
    // Wizard: BAB 0, Str 0, one -4 = -4 (not -8).
    const attack = attackFor({
      classes: WIZARD,
      weapons: [{ ...LONGSWORD, improvised: true }],
    });
    const penalties = attack.components.filter((c) => c.type === "penalty");
    expect(penalties).toHaveLength(1);
    expect(penalties[0]!.source).toBe("Longsword (improvised weapon)");
    expect(penalties[0]!.value).toBe(-4);
    expect(attack.total).toBe(-4);
  });

  it("charges the improvised -4 even when proficiency is unset (unknown reads proficient)", () => {
    const attack = attackFor({
      classes: WIZARD,
      weapons: [{ name: "Chair leg", attackAbility: "str", category: "melee", improvised: true }],
    });
    expect(attack.components.find((c) => c.source === "Chair leg (improvised weapon)")).toEqual({
      source: "Chair leg (improvised weapon)",
      type: "penalty",
      value: -4,
      applied: true,
    });
    expect(attack.total).toBe(-4);
  });

  it("leaves an ordinary non-proficient weapon's own label alone", () => {
    const attack = attackFor({ classes: WIZARD, weapons: [LONGSWORD] });
    expect(attack.components.find((c) => c.source === "Longsword (non-proficient)")).toEqual({
      source: "Longsword (non-proficient)",
      type: "penalty",
      value: -4,
      applied: true,
    });
    expect(attack.components.some((c) => c.source.includes("improvised weapon"))).toBe(false);
    expect(attack.total).toBe(-4);
  });
});
