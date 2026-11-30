/**
 * Fixture tests for attacking with nonlethal damage (CRB, Combat, "Nonlethal
 * Damage"): a lethal weapon dealing nonlethal damage takes -4 on the attack
 * roll; a nonlethal weapon (sap, whip, an unarmed strike without Improved
 * Unarmed Strike) dealing lethal damage takes -4; Improved Unarmed Strike
 * lets an unarmed strike deal either with no penalty. Bludgeoner, Hilt Bash,
 * Feather Touch and Cautious Brawler waive the -4 for lethal weapons dealing
 * nonlethal damage (their vendored text), never the reverse.
 *
 * Softstrike monk's Nonlethal Strikes: "When a softstrike monk deals nonlethal
 * damage with his unarmed strikes, his monk level is treated as 4 levels
 * higher ... When dealing lethal damage ... 4 levels lower (minimum 1st
 * level)" for the unarmed damage die (CRB Table: Monk Unarmed Damage, Medium:
 * 1d6 L1-3, 1d8 L4-7, 1d10 L8-11, 2d6 L12-15, 2d8 L16-19, 2d10 L20).
 */

import { describe, expect, it } from "bun:test";

import type { CharacterDoc, ResolvedWeaponAttack, WeaponInstance } from "@pf1/schema";
import { loadRefData } from "@pf1/data-pipeline";

import { compute } from "../src/index.js";

const ref = loadRefData();

function byName<T extends { name: string }>(table: Record<string, T>, name: string): string {
  const entry = Object.entries(table).find(([, v]) => v.name === name);
  if (!entry) throw new Error(`not found: ${name}`);
  return entry[0];
}

const HUMAN = byName(ref.races, "Human");
const STRIX = byName(ref.races, "Strix");
const BLUDGEONER = byName(ref.feats, "Bludgeoner");
const IMPROVED_UNARMED = byName(ref.feats, "Improved Unarmed Strike");
const CAUTIOUS_BRAWLER = "GvDRYlMwK8yy6Wlj";

const FIGHTER = [{ tag: "fighter", level: 1 }];

const LONGSWORD: WeaponInstance = {
  name: "Longsword",
  weaponId: byName(ref.weapons, "Longsword"),
  attackAbility: "str",
  group: "longsword",
  category: "melee",
  proficiency: "martial",
};

const LIGHT_MACE: WeaponInstance = {
  name: "Light Mace",
  weaponId: byName(ref.weapons, "Light Mace"),
  attackAbility: "str",
  group: "light-mace",
  category: "melee",
  proficiency: "simple",
};

const SAP: WeaponInstance = {
  name: "Sap",
  weaponId: byName(ref.weapons, "Sap"),
  attackAbility: "str",
  group: "sap",
  category: "melee",
  proficiency: "martial",
  nonlethal: true,
};

const UNARMED = (damageDice: string): WeaponInstance => ({
  name: "Unarmed Strike",
  attackAbility: "str",
  group: "unarmed strike",
  category: "melee",
  damageDice,
});

function attackFor(over: {
  race?: string;
  classes?: { tag: string; level: number }[];
  archetypes?: string[];
  feats?: string[];
  vendoredRacialTraits?: string[];
  weapon: WeaponInstance;
  switched?: boolean;
}): ResolvedWeaponAttack {
  const doc: CharacterDoc = {
    schemaVersion: 1,
    id: "nonlethal-test",
    ownerId: "tester",
    version: 1,
    updatedAt: "2026-01-01T00:00:00.000Z",
    identity: { name: "Test", race: over.race ?? HUMAN, classes: over.classes ?? FIGHTER },
    abilities: { str: 10, dex: 10, con: 10, int: 10, wis: 10, cha: 10 },
    build: {
      feats: over.feats ?? [],
      archetypes: over.archetypes,
      vendoredRacialTraits: over.vendoredRacialTraits,
      skillRanks: {},
      classFeatureChoices: [],
      spells: { known: [] },
      gear: [],
      weapons: [over.weapon],
    },
    live: {
      hp: { current: 0, temp: 0, nonlethal: 0 },
      conditions: [],
      activeBuffs: [],
      resources: {},
      ...(over.switched ? { damageModeSwitched: [over.weapon.name] } : {}),
    },
  };
  return compute(doc, ref).attacks[0]!;
}

const penaltyOf = (atk: ResolvedWeaponAttack, label: string) =>
  atk.attack.components.find((c) => c.source === label);

describe("vendored nonlethal weapons", () => {
  it("flags sap and whip from the upstream property, not longsword", () => {
    expect(ref.weapons[byName(ref.weapons, "Sap")]?.nonlethal).toBe(true);
    expect(ref.weapons[byName(ref.weapons, "Whip")]?.nonlethal).toBe(true);
    expect(ref.weapons[byName(ref.weapons, "Longsword")]?.nonlethal).toBeUndefined();
  });
});

describe("a lethal weapon dealing nonlethal damage", () => {
  it("is lethal by default and offers the switch at -4", () => {
    const atk = attackFor({ weapon: LONGSWORD });
    // Fighter 1: BAB +1, Str 0.
    expect(atk.attack.total).toBe(1);
    expect(atk.nonlethal).toBeUndefined();
    expect(atk.damageModeSwitch).toEqual({ to: "nonlethal", penalty: -4 });
  });

  it("takes -4 with a labelled component once switched, and is marked nonlethal", () => {
    const atk = attackFor({ weapon: LONGSWORD, switched: true });
    expect(atk.attack.total).toBe(-3);
    expect(penaltyOf(atk, "Longsword (nonlethal with a lethal weapon)")).toEqual({
      source: "Longsword (nonlethal with a lethal weapon)",
      type: "penalty",
      value: -4,
      applied: true,
    });
    expect(atk.nonlethal).toBe(true);
    expect(atk.damageModeSwitch).toEqual({ to: "lethal", penalty: 0 });
  });
});

describe("a nonlethal weapon (sap)", () => {
  it("is nonlethal by default with no penalty", () => {
    const atk = attackFor({ weapon: SAP });
    expect(atk.attack.total).toBe(1);
    expect(atk.nonlethal).toBe(true);
    expect(atk.damageModeSwitch).toEqual({ to: "lethal", penalty: -4 });
  });

  it("takes -4 to deal lethal damage", () => {
    const atk = attackFor({ weapon: SAP, switched: true });
    expect(atk.attack.total).toBe(-3);
    expect(atk.nonlethal).toBeUndefined();
    expect(penaltyOf(atk, "Sap (lethal with a nonlethal weapon)")?.value).toBe(-4);
  });

  it("no nonlethal waiver helps it deal lethal damage", () => {
    const atk = attackFor({
      classes: [{ tag: "bard", level: 1 }],
      archetypes: ["bard:buccaneer"],
      weapon: SAP,
      switched: true,
    });
    expect(penaltyOf(atk, "Sap (lethal with a nonlethal weapon)")?.value).toBe(-4);
  });
});

describe("unarmed strikes", () => {
  it("without Improved Unarmed Strike deal nonlethal damage and pay -4 for lethal", () => {
    const usual = attackFor({ weapon: UNARMED("1d3") });
    expect(usual.nonlethal).toBe(true);
    expect(usual.attack.total).toBe(1);
    const lethal = attackFor({ weapon: UNARMED("1d3"), switched: true });
    expect(lethal.nonlethal).toBeUndefined();
    expect(lethal.attack.total).toBe(-3);
  });

  it("with Improved Unarmed Strike deal lethal damage and switch either way at no cost", () => {
    const usual = attackFor({ feats: [IMPROVED_UNARMED], weapon: UNARMED("1d3") });
    expect(usual.nonlethal).toBeUndefined();
    expect(usual.damageModeSwitch).toEqual({
      to: "nonlethal",
      penalty: 0,
      waivedBy: "Improved Unarmed Strike",
    });
    const nonlethal = attackFor({
      feats: [IMPROVED_UNARMED],
      weapon: UNARMED("1d3"),
      switched: true,
    });
    expect(nonlethal.nonlethal).toBe(true);
    expect(nonlethal.attack.total).toBe(1);
  });

  it("a monk gets Improved Unarmed Strike granted, so the strike is lethal and free to switch", () => {
    const usual = attackFor({ classes: [{ tag: "monk", level: 1 }], weapon: UNARMED("1d6") });
    expect(usual.nonlethal).toBeUndefined();
    expect(usual.damageModeSwitch?.penalty).toBe(0);
  });
});

describe("features that remove the -4 for nonlethal damage with a lethal weapon", () => {
  it("Bludgeoner covers a bludgeoning weapon but not a slashing one", () => {
    const mace = attackFor({ feats: [BLUDGEONER], weapon: LIGHT_MACE, switched: true });
    expect(mace.nonlethal).toBe(true);
    expect(mace.attack.components.some((c) => c.value === -4)).toBe(false);
    expect(mace.damageModeSwitch).toEqual({ to: "lethal", penalty: 0 });
    const sword = attackFor({ feats: [BLUDGEONER], weapon: LONGSWORD, switched: true });
    expect(penaltyOf(sword, "Longsword (nonlethal with a lethal weapon)")?.value).toBe(-4);
  });

  it("the Bludgeoner waiver is named on the unswitched line's switch", () => {
    const atk = attackFor({ feats: [BLUDGEONER], weapon: LIGHT_MACE });
    expect(atk.damageModeSwitch).toEqual({ to: "nonlethal", penalty: 0, waivedBy: "Bludgeoner" });
  });

  it("Buccaneer Hilt Bash removes it for any weapon", () => {
    const atk = attackFor({
      classes: [{ tag: "bard", level: 1 }],
      archetypes: ["bard:buccaneer"],
      weapon: LONGSWORD,
      switched: true,
    });
    expect(atk.nonlethal).toBe(true);
    expect(atk.attack.components.some((c) => c.value === -4)).toBe(false);
    expect(atk.damageModeSwitch).toBeDefined();
  });

  it("Softstrike monk Feather Touch removes it, chained and unchained", () => {
    for (const [tag, archetype] of [
      ["monk", "monk:softstrike-monk"],
      ["monkUnchained", "monkUnchained:softstrike-monk"],
    ] as const) {
      const atk = attackFor({
        classes: [{ tag, level: 1 }],
        archetypes: [archetype],
        weapon: LONGSWORD,
        switched: true,
      });
      expect(atk.nonlethal).toBe(true);
      // A monk is not proficient with the longsword, so judge by the component label.
      expect(atk.attack.components.some((c) => c.source.includes("nonlethal"))).toBe(false);
    }
  });

  it("an archetype is inert without its class level", () => {
    const atk = attackFor({
      classes: FIGHTER,
      archetypes: ["bard:buccaneer"],
      weapon: LONGSWORD,
      switched: true,
    });
    expect(penaltyOf(atk, "Longsword (nonlethal with a lethal weapon)")?.value).toBe(-4);
  });

  it("Strix Cautious Brawler waives it and adds +1 damage only while nonlethal", () => {
    const base = attackFor({
      race: STRIX,
      vendoredRacialTraits: [CAUTIOUS_BRAWLER],
      weapon: LONGSWORD,
    });
    const nonlethal = attackFor({
      race: STRIX,
      vendoredRacialTraits: [CAUTIOUS_BRAWLER],
      weapon: LONGSWORD,
      switched: true,
    });
    expect(nonlethal.attack.total).toBe(base.attack.total);
    expect(nonlethal.damageBonus.total - base.damageBonus.total).toBe(1);
    expect(nonlethal.damageBonus.components.map((c) => c.source)).toContain(
      "Cautious Brawler (nonlethal)",
    );
  });
});

describe("Softstrike monk's Nonlethal Strikes", () => {
  const unarmedDie = (level: number, plainDie: string, switched: boolean, archetype = true) =>
    attackFor({
      classes: [{ tag: "monk", level }],
      archetypes: archetype ? ["monk:softstrike-monk"] : undefined,
      weapon: UNARMED(plainDie),
      switched,
    }).damageDice;

  it("lethal reads the table 4 levels lower, nonlethal 4 higher", () => {
    // Monk 8: table die 1d10; lethal as level 4 = 1d8; nonlethal as level 12 = 2d6.
    expect(unarmedDie(8, "1d10", false)).toBe("1d8");
    expect(unarmedDie(8, "1d10", true)).toBe("2d6");
    // Monk 16: 2d8; lethal as level 12 = 2d6; nonlethal as level 20 = 2d10.
    expect(unarmedDie(16, "2d8", false)).toBe("2d6");
    expect(unarmedDie(16, "2d8", true)).toBe("2d10");
  });

  it("lethal never reads below 1st level", () => {
    // Monk 2: 1d6 table die; lethal as level 1 is still 1d6. Nonlethal as level 6 = 1d8.
    expect(unarmedDie(2, "1d6", false)).toBe("1d6");
    expect(unarmedDie(2, "1d6", true)).toBe("1d8");
  });

  it("a monk without the archetype keeps the table die in both modes", () => {
    expect(unarmedDie(8, "1d10", false, false)).toBe("1d10");
    expect(unarmedDie(8, "1d10", true, false)).toBe("1d10");
  });

  it("a hand-entered die is left alone", () => {
    expect(unarmedDie(8, "1d12", true)).toBe("1d12");
  });

  it("the Unarmed Strike class feature lists the plain, nonlethal and lethal dice", () => {
    const doc = (tag: string, archetype: string): CharacterDoc => ({
      schemaVersion: 1,
      id: "softstrike-detail",
      ownerId: "tester",
      version: 1,
      updatedAt: "2026-01-01T00:00:00.000Z",
      identity: { name: "Test", race: HUMAN, classes: [{ tag, level: 8 }] },
      abilities: { str: 10, dex: 10, con: 10, int: 10, wis: 10, cha: 10 },
      build: {
        feats: [],
        archetypes: [archetype],
        skillRanks: {},
        classFeatureChoices: [],
        spells: { known: [] },
        gear: [],
        weapons: [],
      },
      live: {
        hp: { current: 0, temp: 0, nonlethal: 0 },
        conditions: [],
        activeBuffs: [],
        resources: {},
      },
    });
    for (const [tag, archetype] of [
      ["monk", "monk:softstrike-monk"],
      ["monkUnchained", "monkUnchained:softstrike-monk"],
    ] as const) {
      const feature = compute(doc(tag, archetype), ref).classFeatures.find(
        (f) => f.name === "Unarmed Strike",
      );
      expect(feature?.detail).toBe("1d10 (2d6 nonlethal, 1d8 lethal)");
    }
  });
});
