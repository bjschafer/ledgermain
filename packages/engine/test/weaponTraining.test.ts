/**
 * Fixture tests for fighter's base Weapon Training group picks (the "Fighter
 * weapon training group choices" item; the engine expresses a semantic
 * weapon-group target). See `packages/engine/src/tables.ts`'s
 * `weaponTrainingBonus` for the formula and `collect.ts`'s "Weapon Training
 * group picks" section for the wiring.
 */

import { describe, expect, it } from "bun:test";

import type { CharacterDoc, ItemInstance, WeaponInstance } from "@pf1/schema";
import { loadRefData } from "@pf1/data-pipeline";

import { compute } from "../src/index.js";

const ref = loadRefData();

function raceId(name: string): string {
  const entry = Object.entries(ref.races).find(([, r]) => r.name === name);
  if (!entry) throw new Error(`race not found: ${name}`);
  return entry[0];
}

function archetypeId(name: string, classTag?: string): string {
  const entry = Object.values(ref.archetypes).find(
    (a) => a.name === name && (classTag === undefined || a.classTag === classTag),
  );
  if (!entry) throw new Error(`archetype not found: ${name}`);
  return entry.id;
}

function makeDoc(over: {
  fighterLevel: number;
  weaponTrainingGroups?: string[];
  archetypes?: string[];
  weapons: WeaponInstance[];
  gear?: ItemInstance[];
  feats?: string[];
}): CharacterDoc {
  return {
    schemaVersion: 1,
    id: "weapon-training-test",
    ownerId: "tester",
    version: 1,
    updatedAt: "2026-01-01T00:00:00.000Z",
    identity: {
      name: "Test Fighter",
      race: raceId("Human"),
      classes: [{ tag: "fighter", level: over.fighterLevel }],
    },
    abilities: { str: 10, dex: 10, con: 10, int: 10, wis: 10, cha: 10 },
    build: {
      feats: over.feats ?? [],
      skillRanks: {},
      classFeatureChoices: [],
      spells: { known: [] },
      gear: over.gear ?? [],
      weapons: over.weapons,
      archetypes: over.archetypes ?? [],
      weaponTrainingGroups: over.weaponTrainingGroups,
    },
    live: {
      hp: { current: 0, temp: 0, nonlethal: 0 },
      conditions: [],
      activeBuffs: [],
      resources: {},
    },
  };
}

const longbow: WeaponInstance = {
  name: "Longbow",
  attackAbility: "dex",
  damageDice: "1d8",
  category: "ranged",
  weaponGroups: ["bows"],
};

const warhammer: WeaponInstance = {
  name: "Warhammer",
  attackAbility: "str",
  damageDice: "1d8",
  category: "melee",
  weaponGroups: ["hammers"],
};

describe("Weapon Training group picks", () => {
  it("L5 with one group picked: +1 attack/damage on a matching weapon", () => {
    const base = makeDoc({ fighterLevel: 5, weapons: [longbow] });
    const withPick = makeDoc({
      fighterLevel: 5,
      weaponTrainingGroups: ["bows"],
      weapons: [longbow],
    });
    const baseSheet = compute(base, ref);
    const sheet = compute(withPick, ref);
    expect(sheet.attacks[0]!.attack.total - baseSheet.attacks[0]!.attack.total).toBe(1);
    expect(sheet.attacks[0]!.damageBonus.total - baseSheet.attacks[0]!.damageBonus.total).toBe(1);
  });

  it("no bonus before 5th level", () => {
    const base = makeDoc({ fighterLevel: 4, weapons: [longbow] });
    const withPick = makeDoc({
      fighterLevel: 4,
      weaponTrainingGroups: ["bows"],
      weapons: [longbow],
    });
    expect(compute(withPick, ref).attacks[0]!.attack.total).toBe(
      compute(base, ref).attacks[0]!.attack.total,
    );
  });

  it("L9 with two groups picked: the 5th-level pick grows to +2, the 9th-level pick starts at +1", () => {
    const doc = makeDoc({
      fighterLevel: 9,
      weaponTrainingGroups: ["bows", "hammers"],
      weapons: [longbow, warhammer],
    });
    const base = makeDoc({ fighterLevel: 9, weapons: [longbow, warhammer] });
    const sheet = compute(doc, ref);
    const baseSheet = compute(base, ref);
    expect(sheet.attacks[0]!.attack.total - baseSheet.attacks[0]!.attack.total).toBe(2); // bows, grant L5
    expect(sheet.attacks[1]!.attack.total - baseSheet.attacks[1]!.attack.total).toBe(1); // hammers, grant L9
  });

  it("a not-yet-unlocked tier (index 1, grant L9) contributes nothing at L5", () => {
    const doc = makeDoc({
      fighterLevel: 5,
      weaponTrainingGroups: ["bows", "hammers"],
      weapons: [longbow, warhammer],
    });
    const base = makeDoc({ fighterLevel: 5, weapons: [longbow, warhammer] });
    const sheet = compute(doc, ref);
    const baseSheet = compute(base, ref);
    expect(sheet.attacks[0]!.attack.total - baseSheet.attacks[0]!.attack.total).toBe(1); // bows OK
    expect(sheet.attacks[1]!.attack.total).toBe(baseSheet.attacks[1]!.attack.total); // hammers not yet
  });

  it("suppressed when an active archetype has replaced Weapon Training (Archer)", () => {
    const archer = archetypeId("Archer", "fighter");
    const doc = makeDoc({
      fighterLevel: 5,
      weaponTrainingGroups: ["hammers"],
      archetypes: [archer],
      weapons: [warhammer],
    });
    const withoutPick = makeDoc({
      fighterLevel: 5,
      archetypes: [archer],
      weapons: [warhammer],
    });
    // Archer's Expert Archer only targets bows, so a hammers pick should
    // contribute nothing once the base feature is suppressed.
    expect(compute(doc, ref).attacks[0]!.attack.total).toBe(
      compute(withoutPick, ref).attacks[0]!.attack.total,
    );
  });

  it("suppressed for Brawler (Close Combatant), despite its mispaired vendored uuid", () => {
    const brawler = archetypeId("Brawler", "fighter");
    const doc = makeDoc({
      fighterLevel: 5,
      weaponTrainingGroups: ["hammers"],
      archetypes: [brawler],
      weapons: [warhammer],
    });
    const withoutPick = makeDoc({
      fighterLevel: 5,
      archetypes: [brawler],
      weapons: [warhammer],
    });
    expect(compute(doc, ref).attacks[0]!.attack.total).toBe(
      compute(withoutPick, ref).attacks[0]!.attack.total,
    );
  });

  it("a weapon with no matching group gets nothing", () => {
    const doc = makeDoc({
      fighterLevel: 5,
      weaponTrainingGroups: ["bows"],
      weapons: [warhammer],
    });
    const base = makeDoc({ fighterLevel: 5, weapons: [warhammer] });
    expect(compute(doc, ref).attacks[0]!.attack.total).toBe(
      compute(base, ref).attacks[0]!.attack.total,
    );
  });
});

function itemId(name: string): string {
  const entry = Object.entries(ref.items).find(([, it]) => it.name === name);
  if (!entry) throw new Error(`item not found: ${name}`);
  return entry[0];
}

function featId(name: string): string {
  const entry = Object.entries(ref.feats).find(([, f]) => f.name === name);
  if (!entry) throw new Error(`feat not found: ${name}`);
  return entry[0];
}

const longsword: WeaponInstance = {
  name: "Longsword",
  attackAbility: "str",
  damageDice: "1d8",
  category: "melee",
  weaponGroups: ["bladesHeavy"],
};

// CRB p. 56: "A fighter also adds this bonus to any combat maneuver checks
// made with weapons from this group. This bonus also applies to the fighter's
// Combat Maneuver Defense when defending against disarm and sunder attempts
// made against weapons from this group." Fighter 9, all abilities 10: BAB 9,
// so CMB 9 and CMD 19.
describe("Weapon Training on combat maneuvers", () => {
  const doc = makeDoc({
    fighterLevel: 9,
    weaponTrainingGroups: ["bows", "hammers"],
    weapons: [longbow, warhammer, longsword],
  });

  it("each trained weapon carries its own tier on CMB and CMD vs disarm/sunder", () => {
    const sheet = compute(doc, ref);
    // bows +2: CMB 9 + 2, CMD 19 + 2
    expect(sheet.attacks[0]!.maneuvers).toEqual({
      cmb: 11,
      cmd: [{ total: 21, categories: ["disarm", "sunder"], labels: ["disarm", "sunder"] }],
    });
    // hammers +1
    expect(sheet.attacks[1]!.maneuvers).toEqual({
      cmb: 10,
      cmd: [{ total: 20, categories: ["disarm", "sunder"], labels: ["disarm", "sunder"] }],
    });
  });

  it("an untrained weapon and the headline CMB/CMD are untouched", () => {
    const sheet = compute(doc, ref);
    expect(sheet.attacks[2]!.maneuvers).toBeUndefined();
    expect(sheet.cmb).toBe(9);
    expect(sheet.cmd).toBe(19);
    expect(sheet.cmbConditionals).toBeUndefined();
    expect(sheet.cmdConditionals).toBeUndefined();
  });

  it("maneuver-scoped bonuses restate on top of the weapon's CMB", () => {
    // Improved Trip (CRB p. 131): +2 on checks to trip, +2 CMD vs trip.
    const sheet = compute(
      makeDoc({
        fighterLevel: 9,
        weaponTrainingGroups: ["hammers"],
        weapons: [warhammer],
        feats: [featId("Improved Trip")],
      }),
      ref,
    );
    // hammers +2 at L9 as the only pick: trip with the warhammer is 9 + 2 + 2.
    expect(sheet.attacks[0]!.maneuvers?.cmb).toBe(11);
    expect(sheet.attacks[0]!.maneuvers?.cmbConditionals).toEqual([
      { total: 13, categories: ["trip"], labels: ["trip"] },
    ]);
  });

  it("nothing before weapon training unlocks", () => {
    const sheet = compute(
      makeDoc({ fighterLevel: 4, weaponTrainingGroups: ["bows"], weapons: [longbow] }),
      ref,
    );
    expect(sheet.attacks[0]!.maneuvers).toBeUndefined();
  });
});

// CRB p. 56: "Bonuses granted from overlapping groups do not stack. Take the
// highest bonus granted for a weapon if it resides in two or more groups."
describe("Weapon Training on a weapon in two trained groups", () => {
  const trident: WeaponInstance = {
    name: "Trident",
    attackAbility: "str",
    damageDice: "1d8",
    category: "melee",
    weaponGroups: ["spears", "thrown"],
  };
  // L9: spears (5th-level pick) +2, thrown (9th-level pick) +1.
  const picks = { fighterLevel: 9, weaponTrainingGroups: ["spears", "thrown"] };

  it("takes the higher bonus on attack, damage, CMB, and CMD", () => {
    const base = compute(makeDoc({ fighterLevel: 9, weapons: [trident] }), ref);
    const sheet = compute(makeDoc({ ...picks, weapons: [trident] }), ref);
    const atk = sheet.attacks[0]!;
    expect(atk.attack.total - base.attacks[0]!.attack.total).toBe(2);
    expect(atk.damageBonus.total - base.attacks[0]!.damageBonus.total).toBe(2);
    expect(atk.maneuvers?.cmb).toBe(11);
    expect(atk.maneuvers?.cmd[0]?.total).toBe(21);
    // The lower tier stays visible, struck through.
    const wt = atk.attack.components.filter((c) => c.source === "Weapon Training");
    expect(wt.map((c) => [c.value, c.applied])).toEqual([
      [2, true],
      [1, false],
    ]);
  });

  it("Gloves of Dueling raise it once, not once per group", () => {
    const base = compute(makeDoc({ fighterLevel: 9, weapons: [trident] }), ref);
    const sheet = compute(
      makeDoc({
        ...picks,
        weapons: [trident],
        gear: [{ equipped: true, itemId: itemId("Gloves of Dueling") }],
      }),
      ref,
    );
    expect(sheet.attacks[0]!.attack.total - base.attacks[0]!.attack.total).toBe(4);
  });
});

// Gloves of Dueling (Ultimate Equipment p. 236): "a +4 bonus to her CMD
// against disarm attacks, attempts to sunder her wielded weapons ... her
// weapon training bonus increases by +2."
describe("Gloves of Dueling", () => {
  const gloves: ItemInstance = { equipped: true, itemId: itemId("Gloves of Dueling") };

  it("raises every picked group's attack and damage by 2", () => {
    const base = makeDoc({ fighterLevel: 9, weapons: [longbow, warhammer] });
    const doc = makeDoc({
      fighterLevel: 9,
      weaponTrainingGroups: ["bows", "hammers"],
      weapons: [longbow, warhammer],
      gear: [gloves],
    });
    const sheet = compute(doc, ref);
    const baseSheet = compute(base, ref);
    // bows: WT +2, gloves +2; hammers: WT +1, gloves +2
    expect(sheet.attacks[0]!.attack.total - baseSheet.attacks[0]!.attack.total).toBe(4);
    expect(sheet.attacks[0]!.damageBonus.total - baseSheet.attacks[0]!.damageBonus.total).toBe(4);
    expect(sheet.attacks[1]!.attack.total - baseSheet.attacks[1]!.attack.total).toBe(3);
    expect(sheet.attacks[1]!.damageBonus.total - baseSheet.attacks[1]!.damageBonus.total).toBe(3);
    const source = sheet.attacks[0]!.attack.components.find(
      (c) => c.source === "Gloves of Dueling",
    );
    expect(source?.value).toBe(2);
  });

  it("CMD vs disarm and sunder: 19 + WT 2 + gloves' WT raise 2 + gloves' own 4", () => {
    const doc = makeDoc({
      fighterLevel: 9,
      weaponTrainingGroups: ["bows", "hammers"],
      weapons: [longbow, warhammer],
      gear: [gloves],
    });
    const sheet = compute(doc, ref);
    expect(sheet.cmd).toBe(19);
    expect(sheet.attacks[0]!.maneuvers?.cmd[0]?.total).toBe(27);
    // hammers: 19 + WT 1 + 2 + 4
    expect(sheet.attacks[1]!.maneuvers?.cmd[0]?.total).toBe(26);
    // The raise reaches CMB too: 9 + WT 2 + 2.
    expect(sheet.attacks[0]!.maneuvers?.cmb).toBe(13);
  });

  it("without weapon training only the +4 CMD applies", () => {
    const base = makeDoc({ fighterLevel: 4, weapons: [longbow] });
    const doc = makeDoc({ fighterLevel: 4, weapons: [longbow], gear: [gloves] });
    const sheet = compute(doc, ref);
    expect(sheet.attacks[0]!.attack.total).toBe(compute(base, ref).attacks[0]!.attack.total);
    expect(sheet.attacks[0]!.maneuvers).toBeUndefined();
    expect(sheet.cmdConditionals?.find((c) => c.categories.includes("disarm"))?.total).toBe(
      sheet.cmd + 4,
    );
  });
});
