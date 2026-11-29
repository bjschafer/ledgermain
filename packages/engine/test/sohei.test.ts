/**
 * Fixture tests for the Sohei's Weapon Training (Ultimate Combat p. 60):
 * "At 6th level, a sohei gains weapon training in one of the following weapon
 * groups, as the fighter class feature: bows, crossbows, monk weapons,
 * polearms, spears, or thrown weapons. He may select an additional group of
 * weapons for every six levels after 6th, to a maximum of three at 18th level.
 * A sohei may use flurry of blows and ki strike with any weapon in which he
 * has weapon training."
 *
 * Hand-computed expectations: a chained monk's BAB is 3/4 level, so a monk 12
 * has BAB 9 and a monk 18 has BAB 13. All ability scores are 10 (+0), so a
 * trained group's bonus is the only difference from the untrained baseline.
 */

import { describe, expect, it } from "bun:test";

import type { CharacterDoc, ItemInstance, WeaponInstance } from "@pf1/schema";
import { loadRefData } from "@pf1/data-pipeline";

import {
  compute,
  soheiTrainedGroups,
  soheiWeaponTrainingBonus,
  weaponDrBypasses,
} from "../src/index.js";

const ref = loadRefData();

const humanId =
  Object.entries(ref.races).find(([, r]) => r.name === "Human")?.[0] ??
  (() => {
    throw new Error("Human race not found in ref data");
  })();

function makeDoc(over: {
  monkLevel: number;
  soheiWeaponTrainingGroups?: string[];
  archetypes?: string[];
  weapons: WeaponInstance[];
  gear?: ItemInstance[];
}): CharacterDoc {
  return {
    schemaVersion: 1,
    id: "sohei-test",
    ownerId: "tester",
    version: 1,
    updatedAt: "2026-01-01T00:00:00.000Z",
    identity: {
      name: "Test Sohei",
      race: humanId,
      classes: [{ tag: "monk", level: over.monkLevel }],
    },
    abilities: { str: 10, dex: 10, con: 10, int: 10, wis: 10, cha: 10 },
    build: {
      feats: [],
      skillRanks: {},
      classFeatureChoices: [],
      spells: { known: [] },
      gear: over.gear ?? [],
      weapons: over.weapons,
      archetypes: over.archetypes ?? ["monk:sohei"],
      soheiWeaponTrainingGroups: over.soheiWeaponTrainingGroups,
    },
    live: {
      hp: { current: 0, temp: 0, nonlethal: 0 },
      conditions: [],
      activeBuffs: [],
      resources: {},
    },
  };
}

const glaive: WeaponInstance = {
  name: "Glaive",
  attackAbility: "str",
  damageDice: "1d10",
  category: "melee",
  weaponGroups: ["polearms"],
};

const longbow: WeaponInstance = {
  name: "Longbow",
  attackAbility: "dex",
  damageDice: "1d8",
  category: "ranged",
  weaponGroups: ["bows"],
};

const dagger: WeaponInstance = {
  name: "Dagger",
  attackAbility: "dex",
  damageDice: "1d4",
  category: "ranged",
  weaponGroups: ["thrown"],
};

const longsword: WeaponInstance = {
  name: "Longsword",
  attackAbility: "str",
  damageDice: "1d8",
  category: "melee",
  weaponGroups: ["bladesHeavy"],
};

const trident: WeaponInstance = {
  name: "Trident",
  attackAbility: "str",
  damageDice: "1d8",
  category: "melee",
  weaponGroups: ["spears", "thrown"],
};

function itemId(name: string): string {
  const entry = Object.entries(ref.items).find(([, it]) => it.name === name);
  if (!entry) throw new Error(`item not found: ${name}`);
  return entry[0];
}

describe("soheiTrainedGroups", () => {
  it("unlocks one group per six levels after 6th: 6th, 12th, 18th", () => {
    const picks = ["polearms", "bows", "spears"];
    expect(soheiTrainedGroups(5, picks)).toEqual([]);
    expect(soheiTrainedGroups(6, picks)).toEqual(["polearms"]);
    expect(soheiTrainedGroups(11, picks)).toEqual(["polearms"]);
    expect(soheiTrainedGroups(12, picks)).toEqual(["polearms", "bows"]);
    expect(soheiTrainedGroups(17, picks)).toEqual(["polearms", "bows"]);
    expect(soheiTrainedGroups(18, picks)).toEqual(["polearms", "bows", "spears"]);
  });

  it("ignores empty and out-of-vocabulary picks, and normalizes the rest", () => {
    expect(soheiTrainedGroups(18, ["", "axes", "Polearms"])).toEqual(["polearms"]);
    expect(soheiTrainedGroups(18, undefined)).toEqual([]);
  });

  it("collapses a group picked twice", () => {
    expect(soheiTrainedGroups(12, ["bows", "bows"])).toEqual(["bows"]);
  });
});

describe("soheiWeaponTrainingBonus", () => {
  it("is +1 at the grant level and +1 per later pick", () => {
    expect(soheiWeaponTrainingBonus(5, 0)).toBe(0);
    expect(soheiWeaponTrainingBonus(6, 0)).toBe(1);
    expect(soheiWeaponTrainingBonus(11, 0)).toBe(1);
    expect(soheiWeaponTrainingBonus(12, 0)).toBe(2);
    expect(soheiWeaponTrainingBonus(17, 0)).toBe(2);
    expect(soheiWeaponTrainingBonus(18, 0)).toBe(3);
    expect(soheiWeaponTrainingBonus(12, 1)).toBe(1);
    expect(soheiWeaponTrainingBonus(18, 1)).toBe(2);
    expect(soheiWeaponTrainingBonus(18, 2)).toBe(1);
  });

  it("is 0 for a tier the monk has not reached", () => {
    expect(soheiWeaponTrainingBonus(12, 2)).toBe(0);
    expect(soheiWeaponTrainingBonus(18, 3)).toBe(0);
  });
});

describe("Sohei Weapon Training on attacks", () => {
  it("monk 6 with one pick: +1 attack/damage on that group", () => {
    const base = makeDoc({ monkLevel: 6, weapons: [glaive] });
    const doc = makeDoc({
      monkLevel: 6,
      soheiWeaponTrainingGroups: ["polearms"],
      weapons: [glaive],
    });
    const baseSheet = compute(base, ref);
    const sheet = compute(doc, ref);
    expect(sheet.attacks[0]!.attack.total - baseSheet.attacks[0]!.attack.total).toBe(1);
    expect(sheet.attacks[0]!.damageBonus.total - baseSheet.attacks[0]!.damageBonus.total).toBe(1);
  });

  it("no bonus before the 6th-level grant, even with a stored pick", () => {
    const base = makeDoc({ monkLevel: 5, weapons: [glaive] });
    const doc = makeDoc({
      monkLevel: 5,
      soheiWeaponTrainingGroups: ["polearms"],
      weapons: [glaive],
    });
    expect(compute(doc, ref).attacks[0]!.attack.total).toBe(
      compute(base, ref).attacks[0]!.attack.total,
    );
  });

  it("monk 12 with [polearms, bows]: +2 polearms, +1 bows", () => {
    const base = makeDoc({ monkLevel: 12, weapons: [glaive, longbow] });
    const doc = makeDoc({
      monkLevel: 12,
      soheiWeaponTrainingGroups: ["polearms", "bows"],
      weapons: [glaive, longbow],
    });
    const baseSheet = compute(base, ref);
    const sheet = compute(doc, ref);
    // Monk 12: BAB 9, all ability modifiers +0.
    expect(sheet.attacks[0]!.attack.total).toBe(11); // glaive: 9 + 2
    expect(sheet.attacks[0]!.damageBonus.total).toBe(2);
    expect(sheet.attacks[1]!.attack.total).toBe(10); // longbow: 9 + 1
    expect(sheet.attacks[1]!.damageBonus.total).toBe(1);
    expect(sheet.attacks[0]!.attack.total - baseSheet.attacks[0]!.attack.total).toBe(2);
    expect(sheet.attacks[1]!.attack.total - baseSheet.attacks[1]!.attack.total).toBe(1);
  });

  // Gloves of Dueling (Ultimate Equipment p. 236): "her weapon training bonus
  // increases by +2." Keyed off WEAPON_TRAINING_BONUS_TYPE, so it raises the
  // sohei's trained groups exactly as it raises the fighter's.
  it("Gloves of Dueling raise a trained group's attack and damage by 2", () => {
    const base = makeDoc({ monkLevel: 12, weapons: [glaive] });
    const doc = makeDoc({
      monkLevel: 12,
      soheiWeaponTrainingGroups: ["polearms"],
      weapons: [glaive],
      gear: [{ equipped: true, itemId: itemId("Gloves of Dueling") }],
    });
    const baseSheet = compute(base, ref);
    const sheet = compute(doc, ref);
    // polearms +2 at 12th, gloves +2.
    expect(sheet.attacks[0]!.attack.total - baseSheet.attacks[0]!.attack.total).toBe(4);
    expect(sheet.attacks[0]!.damageBonus.total - baseSheet.attacks[0]!.damageBonus.total).toBe(4);
  });

  // CRB p. 56: "Bonuses granted from overlapping groups do not stack. Take the
  // highest bonus granted for a weapon if it resides in two or more groups."
  it("a weapon in two trained groups takes the higher bonus", () => {
    const base = makeDoc({ monkLevel: 12, weapons: [trident] });
    const doc = makeDoc({
      monkLevel: 12,
      soheiWeaponTrainingGroups: ["spears", "thrown"],
      weapons: [trident],
    });
    const baseSheet = compute(base, ref);
    const sheet = compute(doc, ref);
    // spears (6th-level pick) +2, thrown (12th-level pick) +1.
    expect(sheet.attacks[0]!.attack.total - baseSheet.attacks[0]!.attack.total).toBe(2);
    const training = sheet.attacks[0]!.attack.components.filter(
      (c) => c.source === "Weapon Training (sohei)",
    );
    expect(training.map((c) => [c.value, c.applied])).toEqual([
      [2, true],
      [1, false],
    ]);
  });

  it("monk 18 with three picks: +3, +2, +1 in pick order", () => {
    const base = makeDoc({ monkLevel: 18, weapons: [glaive, longbow, dagger] });
    const doc = makeDoc({
      monkLevel: 18,
      soheiWeaponTrainingGroups: ["polearms", "bows", "thrown"],
      weapons: [glaive, longbow, dagger],
    });
    const baseSheet = compute(base, ref);
    const sheet = compute(doc, ref);
    expect(sheet.attacks[0]!.attack.total - baseSheet.attacks[0]!.attack.total).toBe(3); // polearms
    expect(sheet.attacks[1]!.attack.total - baseSheet.attacks[1]!.attack.total).toBe(2); // bows
    expect(sheet.attacks[2]!.attack.total - baseSheet.attacks[2]!.attack.total).toBe(1); // thrown
  });

  it("an untrained group gets nothing", () => {
    const base = makeDoc({ monkLevel: 12, weapons: [longsword] });
    const doc = makeDoc({
      monkLevel: 12,
      soheiWeaponTrainingGroups: ["polearms", "bows"],
      weapons: [longsword],
    });
    expect(compute(doc, ref).attacks[0]!.attack.total).toBe(
      compute(base, ref).attacks[0]!.attack.total,
    );
  });

  it("without the sohei archetype the picks do nothing", () => {
    const base = makeDoc({ monkLevel: 12, archetypes: [], weapons: [glaive] });
    const doc = makeDoc({
      monkLevel: 12,
      archetypes: [],
      soheiWeaponTrainingGroups: ["polearms", "bows"],
      weapons: [glaive],
    });
    expect(compute(doc, ref).attacks[0]!.attack.total).toBe(
      compute(base, ref).attacks[0]!.attack.total,
    );
  });
});

describe("Sohei Weapon Training on combat maneuvers", () => {
  // Ultimate Combat p. 60: "as the fighter class feature", so the bonus also
  // applies to combat maneuver checks with a trained weapon and to CMD against
  // disarm/sunder attempts against one.
  it("monk 12: polearms +2 CMB/CMD, bows +1", () => {
    const doc = makeDoc({
      monkLevel: 12,
      soheiWeaponTrainingGroups: ["polearms", "bows"],
      weapons: [glaive, longbow],
    });
    const sheet = compute(doc, ref);
    expect(sheet.attacks[0]!.maneuvers?.cmb).toBe(sheet.cmb + 2);
    expect(sheet.attacks[0]!.maneuvers?.cmd[0]!.total).toBe(sheet.cmd + 2);
    expect(sheet.attacks[0]!.maneuvers?.cmd[0]!.categories).toEqual(["disarm", "sunder"]);
    expect(sheet.attacks[1]!.maneuvers?.cmb).toBe(sheet.cmb + 1);
    expect(sheet.attacks[1]!.maneuvers?.cmd[0]!.total).toBe(sheet.cmd + 1);
  });

  it("an untrained weapon carries no maneuver entry", () => {
    const doc = makeDoc({
      monkLevel: 12,
      soheiWeaponTrainingGroups: ["polearms", "bows"],
      weapons: [longsword],
    });
    expect(compute(doc, ref).attacks[0]!.maneuvers).toBeUndefined();
  });
});

describe("Sohei ki strike on a trained weapon", () => {
  it("monk 12 with polearms: magic/cold iron/silver/lawful on a glaive, while ki remains", () => {
    const doc = makeDoc({
      monkLevel: 12,
      soheiWeaponTrainingGroups: ["polearms", "bows"],
      weapons: [glaive],
    });
    const bypasses = weaponDrBypasses(doc, ref, glaive);
    expect(bypasses.map((b) => b.qualifier)).toEqual(["cold-iron", "silver", "magic", "lawful"]);
    expect(bypasses.every((b) => b.condition === "while you have at least 1 ki point")).toBe(true);
    expect(bypasses.find((b) => b.qualifier === "magic")?.sources).toEqual([
      "Monk 4 (sohei weapon training)",
    ]);
  });

  it("adamantine at 16th, with its hardness bypass", () => {
    const doc = makeDoc({
      monkLevel: 16,
      soheiWeaponTrainingGroups: ["polearms"],
      weapons: [glaive],
    });
    const adamantine = weaponDrBypasses(doc, ref, glaive).find((b) => b.qualifier === "adamantine");
    expect(adamantine?.hardness).toBe(true);
    expect(adamantine?.condition).toBe("while you have at least 1 ki point");
  });

  it("a weapon outside the trained groups gets no ki strike", () => {
    const doc = makeDoc({
      monkLevel: 12,
      soheiWeaponTrainingGroups: ["polearms", "bows"],
      weapons: [longsword],
    });
    expect(weaponDrBypasses(doc, ref, longsword)).toEqual([]);
  });

  it("no ki strike before the 6th-level Weapon Training grant", () => {
    const doc = makeDoc({
      monkLevel: 5,
      soheiWeaponTrainingGroups: ["polearms"],
      weapons: [glaive],
    });
    expect(weaponDrBypasses(doc, ref, glaive)).toEqual([]);
  });

  it("a non-sohei monk's ki strike still stops at unarmed strikes", () => {
    const doc = makeDoc({
      monkLevel: 16,
      archetypes: [],
      soheiWeaponTrainingGroups: ["polearms"],
      weapons: [glaive],
    });
    expect(weaponDrBypasses(doc, ref, glaive)).toEqual([]);
  });
});
