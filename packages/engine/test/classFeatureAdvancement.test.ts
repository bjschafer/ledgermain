/**
 * Aligned-class prestige options: "the class features of an additional level"
 * in a class the character had before entering. Mortal Talents (Pathfinder
 * #144 p. 76) at 2nd and every 2 levels: its own example, a wizard 5/mortal
 * usher 4, has the caster level and spells per day of a 7th-level wizard.
 * Evangelist's Aligned Class adds every evangelist level beyond 1st;
 * Chernasardo Warden's at 2nd, 4th, 6th, 8th and 10th. Hit Dice, BAB, saves
 * and skill ranks stay the prestige class's.
 */
import { describe, expect, it } from "bun:test";

import type { CharacterDoc } from "@pf1/schema";
import { loadRefData } from "@pf1/data-pipeline";

import { classFeatureLevel, compute, effectiveCasterClassLevel } from "../src/index.js";

const ref = loadRefData();

function makeDoc(
  classes: { tag: string; level: number }[],
  classFeatureAdvancement?: Record<string, string>,
): CharacterDoc {
  const human = Object.entries(ref.races).find(([, r]) => r.name === "Human")![0];
  return {
    schemaVersion: 1,
    id: "test",
    ownerId: "owner",
    version: 1,
    updatedAt: "2026-01-01T00:00:00.000Z",
    identity: { name: "Test", race: human, classes },
    abilities: { str: 10, dex: 14, con: 12, int: 10, wis: 14, cha: 16 },
    build: {
      feats: [],
      skillRanks: {},
      classFeatureChoices: [],
      spells: { known: [] },
      gear: [],
      ...(classFeatureAdvancement ? { classFeatureAdvancement } : {}),
    },
    live: {
      hp: { current: 0, temp: 0, nonlethal: 0 },
      conditions: [],
      activeBuffs: [],
      resources: {},
    },
  };
}

describe("Mortal Talents", () => {
  it("gives a wizard 5/mortal usher 4 the caster level of a 7th-level wizard", () => {
    const doc = makeDoc(
      [
        { tag: "wizard", level: 5 },
        { tag: "mortalUsher", level: 4 },
      ],
      { mortalUsher: "wizard" },
    );
    expect(effectiveCasterClassLevel(doc, ref, "wizard")).toBe(7);
    const sheet = compute(doc, ref);
    expect(sheet.concentration?.find((c) => c.classTag === "wizard")?.casterLevel).toBe(7);
  });

  it("rolls a rogue 5/mortal usher 4's sneak attack as a 7th-level rogue, BAB and saves unchanged", () => {
    const classes = [
      { tag: "rogue", level: 5 },
      { tag: "mortalUsher", level: 4 },
    ];
    const without = compute(makeDoc(classes), ref);
    const sheet = compute(makeDoc(classes, { mortalUsher: "rogue" }), ref);
    // CRB: +1d6 at 1st and every two rogue levels thereafter.
    const sneak = (s: typeof sheet) =>
      s.classFeatures.find((f) => f.name === "Sneak Attack")?.detail;
    expect(sneak(without)).toBe("3d6");
    expect(sneak(sheet)).toBe("4d6");
    // Medium BAB 3 + 3; character level stays 9.
    expect(sheet.bab).toBe(6);
    expect(sheet.level).toBe(9);
    expect(sheet.saves.ref.total).toBe(without.saves.ref.total);
  });
});

describe("Aligned Class", () => {
  it("raises a cleric 6/evangelist 3's channel DC to a cleric 8's", () => {
    const classes = [
      { tag: "cleric", level: 6 },
      { tag: "evangelist", level: 3 },
    ];
    const dc = (doc: CharacterDoc) =>
      compute(doc, ref).abilityDCs?.find((d) => d.label === "Channel Energy DC")?.dc;
    // 10 + half cleric level + Cha 3.
    expect(dc(makeDoc(classes))).toBe(16);
    expect(dc(makeDoc(classes, { evangelist: "cleric" }))).toBe(17);
  });

  it("grants a fighter 4/Chernasardo warden 2 the 5th-level fighter's weapon training", () => {
    const classes = [
      { tag: "fighter", level: 4 },
      { tag: "chernasardoWarden", level: 2 },
    ];
    const hasWeaponTraining = (doc: CharacterDoc) =>
      compute(doc, ref).classFeatures.some((f) => f.name.startsWith("Weapon Training"));
    expect(hasWeaponTraining(makeDoc(classes))).toBe(false);
    expect(hasWeaponTraining(makeDoc(classes, { chernasardoWarden: "fighter" }))).toBe(true);
  });
});

describe("classFeatureLevel", () => {
  it("ignores a choice naming a class the character lacks or the prestige class itself", () => {
    const classes = [
      { tag: "rogue", level: 5 },
      { tag: "mortalUsher", level: 4 },
    ];
    expect(classFeatureLevel(makeDoc(classes, { mortalUsher: "wizard" }), "wizard")).toBe(0);
    expect(classFeatureLevel(makeDoc(classes, { mortalUsher: "mortalUsher" }), "mortalUsher")).toBe(
      4,
    );
    expect(classFeatureLevel(makeDoc(classes, { mortalUsher: "wizard" }), "rogue")).toBe(5);
  });

  it("stops at 20", () => {
    const doc = makeDoc(
      [
        { tag: "rogue", level: 15 },
        { tag: "evangelist", level: 10 },
      ],
      { evangelist: "rogue" },
    );
    expect(classFeatureLevel(doc, "rogue")).toBe(20);
  });
});
