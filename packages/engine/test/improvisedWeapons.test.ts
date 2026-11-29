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
const HALFLING = raceId("Halfling");
const RESOURCEFUL_TRAIT = "tf7HYWI0ohY5oSpe";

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
  race?: string;
  classes?: { tag: string; level: number }[];
  archetypes?: string[];
  feats?: string[];
  vendoredRacialTraits?: string[];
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
      race: over.race ?? raceId("Human"),
      classes: over.classes ?? [],
    },
    abilities: { str: 10, dex: 10, con: 10, int: 10, wis: 10, cha: 10 },
    build: {
      feats: over.feats ?? [],
      archetypes: over.archetypes,
      vendoredRacialTraits: over.vendoredRacialTraits,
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

describe("class and archetype waivers for improvised weapons", () => {
  it("Battle Scavenger (breaker) waives both categories from 3rd level", () => {
    for (const [classTag, archetypeId] of [
      ["barbarian", "barbarian:breaker"],
      ["barbarianUnchained", "barbarianUnchained:breaker"],
    ] as const) {
      const melee = attackFor({
        classes: [{ tag: classTag, level: 3 }],
        archetypes: [archetypeId],
        weapons: [{ ...LONGSWORD, improvised: true }],
      });
      expect(melee.components.some((c) => c.source.includes("improvised weapon"))).toBe(false);
      const ranged = attackFor({
        classes: [{ tag: classTag, level: 3 }],
        archetypes: [archetypeId],
        weapons: [{ ...SHORTBOW, improvised: true }],
      });
      expect(ranged.components.some((c) => c.source.includes("improvised weapon"))).toBe(false);
      // Below the feature level, and without the archetype, the penalty stays.
      for (const doc of [
        { classes: [{ tag: classTag, level: 2 }], archetypes: [archetypeId] },
        { classes: [{ tag: classTag, level: 3 }] },
      ]) {
        const penalized = attackFor({ ...doc, weapons: [{ ...LONGSWORD, improvised: true }] });
        expect(penalized.components.some((c) => c.source.includes("improvised weapon"))).toBe(true);
      }
    }
  });

  it("Feral gnasher's Throw Anything covers ranged from 2nd, Mastery both from 5th", () => {
    for (const [classTag, archetypeId] of [
      ["barbarian", "barbarian:feral-gnasher"],
      ["barbarianUnchained", "barbarianUnchained:feral-gnasher"],
    ] as const) {
      const at2Ranged = attackFor({
        classes: [{ tag: classTag, level: 2 }],
        archetypes: [archetypeId],
        weapons: [{ ...SHORTBOW, improvised: true }],
      });
      expect(at2Ranged.components.some((c) => c.source.includes("improvised weapon"))).toBe(false);
      const at2Melee = attackFor({
        classes: [{ tag: classTag, level: 2 }],
        archetypes: [archetypeId],
        weapons: [{ ...LONGSWORD, improvised: true }],
      });
      expect(at2Melee.components.some((c) => c.source.includes("improvised weapon"))).toBe(true);
      const at5Melee = attackFor({
        classes: [{ tag: classTag, level: 5 }],
        archetypes: [archetypeId],
        weapons: [{ ...LONGSWORD, improvised: true }],
      });
      expect(at5Melee.components.some((c) => c.source.includes("improvised weapon"))).toBe(false);
    }
  });

  it("Wildborn's Catch Off-Guard covers melee from 1st", () => {
    for (const [classTag, archetypeId] of [
      ["barbarian", "barbarian:wildborn"],
      ["barbarianUnchained", "barbarianUnchained:wildborn"],
    ] as const) {
      const melee = attackFor({
        classes: [{ tag: classTag, level: 1 }],
        archetypes: [archetypeId],
        weapons: [{ ...LONGSWORD, improvised: true }],
      });
      expect(melee.components.some((c) => c.source.includes("improvised weapon"))).toBe(false);
      const ranged = attackFor({
        classes: [{ tag: classTag, level: 1 }],
        archetypes: [archetypeId],
        weapons: [{ ...SHORTBOW, improvised: true }],
      });
      expect(ranged.components.some((c) => c.source.includes("improvised weapon"))).toBe(true);
    }
  });

  it("Cad fighter's Catch Off-Guard covers melee from 3rd", () => {
    const melee = attackFor({
      classes: [{ tag: "fighter", level: 3 }],
      archetypes: ["fighter:cad"],
      weapons: [{ ...LONGSWORD, improvised: true }],
    });
    expect(melee.components.some((c) => c.source.includes("improvised weapon"))).toBe(false);
    const below = attackFor({
      classes: [{ tag: "fighter", level: 2 }],
      archetypes: ["fighter:cad"],
      weapons: [{ ...LONGSWORD, improvised: true }],
    });
    expect(below.components.some((c) => c.source.includes("improvised weapon"))).toBe(true);
  });

  it("Okeno liberator's Catch Off-Guard covers melee from 4th", () => {
    for (const [classTag, archetypeId] of [
      ["rogue", "rogue:okeno-liberator"],
      ["rogueUnchained", "rogueUnchained:okeno-liberator"],
    ] as const) {
      const melee = attackFor({
        classes: [{ tag: classTag, level: 4 }],
        archetypes: [archetypeId],
        weapons: [{ ...LONGSWORD, improvised: true }],
      });
      expect(melee.components.some((c) => c.source.includes("improvised weapon"))).toBe(false);
      const below = attackFor({
        classes: [{ tag: classTag, level: 3 }],
        archetypes: [archetypeId],
        weapons: [{ ...LONGSWORD, improvised: true }],
      });
      expect(below.components.some((c) => c.source.includes("improvised weapon"))).toBe(true);
    }
  });

  it("Makeshift scrapper's two feats cover both categories from 1st", () => {
    for (const [classTag, archetypeId] of [
      ["rogue", "rogue:makeshift-scrapper"],
      ["rogueUnchained", "rogueUnchained:makeshift-scrapper"],
    ] as const) {
      for (const weapon of [
        { ...LONGSWORD, improvised: true },
        { ...SHORTBOW, improvised: true },
      ]) {
        const attack = attackFor({
          classes: [{ tag: classTag, level: 1 }],
          archetypes: [archetypeId],
          weapons: [weapon],
        });
        expect(attack.components.some((c) => c.source.includes("improvised weapon"))).toBe(false);
      }
    }
  });

  it("Vigilante brute's Throw Anything covers ranged from 8th", () => {
    const ranged = attackFor({
      classes: [{ tag: "vigilante", level: 8 }],
      archetypes: ["vigilante:brute"],
      weapons: [{ ...SHORTBOW, improvised: true }],
    });
    expect(ranged.components.some((c) => c.source.includes("improvised weapon"))).toBe(false);
    const below = attackFor({
      classes: [{ tag: "vigilante", level: 7 }],
      archetypes: ["vigilante:brute"],
      weapons: [{ ...SHORTBOW, improvised: true }],
    });
    expect(below.components.some((c) => c.source.includes("improvised weapon"))).toBe(true);
  });

  it("Extemporaneous channeler waives both categories from 1st", () => {
    for (const weapon of [
      { ...LONGSWORD, improvised: true },
      { ...SHORTBOW, improvised: true },
    ]) {
      const attack = attackFor({
        classes: [{ tag: "occultist", level: 1 }],
        archetypes: ["occultist:extemporaneous-channeler"],
        weapons: [weapon],
      });
      expect(attack.components.some((c) => c.source.includes("improvised weapon"))).toBe(false);
    }
  });

  it("Nature warden's Survivalist waives both categories from 5th", () => {
    const melee = attackFor({
      classes: [{ tag: "natureWarden", level: 5 }],
      weapons: [{ ...LONGSWORD, improvised: true }],
    });
    expect(melee.components.some((c) => c.source.includes("improvised weapon"))).toBe(false);
    const below = attackFor({
      classes: [{ tag: "natureWarden", level: 4 }],
      weapons: [{ ...LONGSWORD, improvised: true }],
    });
    expect(below.components.some((c) => c.source.includes("improvised weapon"))).toBe(true);
  });

  it("Low templar's Dirty Fighting waives both categories at 1st", () => {
    const ranged = attackFor({
      classes: [{ tag: "lowTemplar", level: 1 }],
      weapons: [{ ...SHORTBOW, improvised: true }],
    });
    expect(ranged.components.some((c) => c.source.includes("improvised weapon"))).toBe(false);
  });

  it("Halfling Resourceful waives both categories, but only for a halfling", () => {
    for (const weapon of [
      { ...LONGSWORD, improvised: true },
      { ...SHORTBOW, improvised: true },
    ]) {
      const halfling = attackFor({
        race: HALFLING,
        vendoredRacialTraits: [RESOURCEFUL_TRAIT],
        weapons: [weapon],
      });
      expect(halfling.components.some((c) => c.source.includes("improvised weapon"))).toBe(false);
    }
    // A stale trait id on another race gets nothing.
    const human = attackFor({
      vendoredRacialTraits: [RESOURCEFUL_TRAIT],
      weapons: [{ ...LONGSWORD, improvised: true }],
    });
    expect(human.components.some((c) => c.source.includes("improvised weapon"))).toBe(true);
  });

  it("Improvised Weapon Mastery and Improvisational Focus waive both categories", () => {
    for (const name of ["Improvised Weapon Mastery", "Improvisational Focus"]) {
      for (const weapon of [
        { ...LONGSWORD, improvised: true },
        { ...SHORTBOW, improvised: true },
      ]) {
        const attack = attackFor({ feats: [featId(name)], weapons: [weapon] });
        expect(attack.components.some((c) => c.source.includes("improvised weapon"))).toBe(false);
      }
    }
  });

  it("an alchemist's class-granted Throw Anything waives ranged improvised weapons", () => {
    const ranged = attackFor({
      classes: [{ tag: "alchemist", level: 1 }],
      weapons: [{ ...SHORTBOW, improvised: true }],
    });
    expect(ranged.components.some((c) => c.source.includes("improvised weapon"))).toBe(false);
    const melee = attackFor({
      classes: [{ tag: "alchemist", level: 1 }],
      weapons: [{ ...LONGSWORD, improvised: true }],
    });
    expect(melee.components.some((c) => c.source.includes("improvised weapon"))).toBe(true);
  });
});
