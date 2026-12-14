/**
 * `WeaponInstance.stowed` is display state, not a rules modifier: a stowed
 * weapon is carried but not readied, so it keeps its computed attack line at
 * the same array position (`sheet.attacks[i]` stays `build.weapons[i]`) and the
 * sheet, print view and Pinned hide it. The numbers must be identical whether
 * or not the flag is set, which is what this fixture pins.
 */
import { describe, expect, it } from "bun:test";

import type { CharacterDoc, WeaponInstance } from "@pf1/schema";
import { loadRefData } from "@pf1/data-pipeline";

import { compute } from "../src/index.js";

const ref = loadRefData();

function makeDoc(weapons: WeaponInstance[]): CharacterDoc {
  const human = Object.entries(ref.races).find(([, r]) => r.name === "Human");
  if (!human) throw new Error("Human race not found in ref data");
  return {
    schemaVersion: 1,
    id: "stowed-test",
    ownerId: "tester",
    version: 1,
    updatedAt: "2026-01-01T00:00:00.000Z",
    identity: { name: "Test Fighter", race: human[0], classes: [{ tag: "barbarian", level: 6 }] },
    abilities: { str: 16, dex: 14, con: 14, int: 10, wis: 12, cha: 8 },
    build: {
      feats: [],
      skillRanks: {},
      classFeatureChoices: [],
      spells: { known: [] },
      gear: [],
      weapons,
    },
    live: {
      hp: { current: 0, temp: 0, nonlethal: 0 },
      conditions: [],
      activeBuffs: [],
      resources: {},
    },
  };
}

const BOW: WeaponInstance = {
  name: "Longbow",
  attackAbility: "dex",
  damageAbility: "str",
  category: "ranged",
  damageDice: "1d8",
  proficiency: "martial",
};
const SWORD: WeaponInstance = {
  name: "Longsword +1",
  attackAbility: "str",
  enhancement: 1,
  damageDice: "1d8",
  proficiency: "martial",
};

describe("compute(): stowed weapons", () => {
  const readied = compute(makeDoc([BOW, SWORD]), ref);
  const stowed = compute(makeDoc([{ ...BOW, stowed: true }, SWORD]), ref);

  it("keeps the stowed line at its build.weapons index", () => {
    expect(stowed.attacks).toHaveLength(2);
    expect(stowed.attacks[0]!.name).toBe("Longbow");
    expect(stowed.attacks[1]!.name).toBe("Longsword +1");
  });

  it("marks only the stowed line", () => {
    expect(stowed.attacks[0]!.stowed).toBe(true);
    expect(stowed.attacks[1]!.stowed).toBeUndefined();
    expect(readied.attacks[0]!.stowed).toBeUndefined();
  });

  it("does not change the stowed weapon's numbers", () => {
    // Core Rulebook, Combat: a ranged attack uses BAB 6 + Dex 2 = +8.
    // A non-composite bow adds no Strength bonus to damage.
    expect(stowed.attacks[0]!.attack.total).toBe(8);
    expect(stowed.attacks[0]!.damageBonus.total).toBe(0);
    expect(stowed.attacks[0]!.attack.total).toBe(readied.attacks[0]!.attack.total);
    expect(stowed.attacks[0]!.damageBonus.total).toBe(readied.attacks[0]!.damageBonus.total);
  });

  it("leaves the readied weapon's line untouched", () => {
    // Core Rulebook, Combat: BAB 6 + Str 3 + enhancement 1 on attack;
    // Str 3 + enhancement 1 on damage.
    expect(stowed.attacks[1]!.attack.total).toBe(10);
    expect(stowed.attacks[1]!.damageBonus.total).toBe(4);
    expect(stowed.attacks[1]!.attack.total).toBe(readied.attacks[1]!.attack.total);
  });
});
