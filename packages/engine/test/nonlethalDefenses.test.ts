import { describe, expect, it } from "bun:test";

import type { CharacterDoc, DerivedSheet } from "@pf1/schema";
import { loadRefData } from "@pf1/data-pipeline";

import { compute, resolveDamage } from "../src/index.js";

/**
 * Archetype features whose DR covers only nonlethal damage, or that change
 * what kind of damage the character takes, end to end through `compute` and
 * `resolveDamage` against the real vendored archetypes.
 */
const ref = loadRefData();

function raceId(name: string): string {
  const entry = Object.entries(ref.races).find(([, r]) => r.name === name);
  if (!entry) throw new Error(`race not found: ${name}`);
  return entry[0];
}

function archetypeId(name: string, classTag: string): string {
  const entry = Object.values(ref.archetypes).find(
    (a) => a.name === name && a.classTag === classTag,
  );
  if (!entry) throw new Error(`archetype not found: ${name} (${classTag})`);
  return entry.id;
}

function sheetFor(
  classTag: string,
  level: number,
  archetype: string,
  conditions: string[] = [],
): DerivedSheet {
  const doc: CharacterDoc = {
    schemaVersion: 1,
    id: "test",
    ownerId: "owner",
    version: 1,
    updatedAt: "2026-01-01T00:00:00.000Z",
    identity: { name: "Test", race: raceId("Human"), classes: [{ tag: classTag, level }] },
    abilities: { str: 14, dex: 14, con: 14, int: 10, wis: 14, cha: 10 },
    build: {
      feats: [],
      skillRanks: {},
      archetypes: [archetypeId(archetype, classTag)],
      classFeatureChoices: [],
      spells: { known: [] },
      gear: [],
    },
    live: {
      hp: { current: 0, temp: 0, nonlethal: 0 },
      conditions,
      activeBuffs: [],
      resources: {},
    },
  };
  return compute(doc, ref);
}

function drLines(sheet: DerivedSheet): [number, string, boolean][] {
  return (sheet.defenses?.dr ?? []).map((e) => [e.total, e.qualifier, !!e.nonlethalOnly]);
}

describe("nonlethal-only damage reduction", () => {
  it("Invulnerable Rager 8: DR 4/—, doubled to 8/— against nonlethal (APG p. 18)", () => {
    const sheet = sheetFor("barbarian", 8, "Invulnerable Rager");
    expect(drLines(sheet)).toEqual([
      [4, "—", false],
      [8, "—", true],
    ]);
    const hit = (nonlethal: boolean) =>
      resolveDamage([{ amount: 12, type: "bludgeoning", nonlethal }], sheet.defenses).final;
    expect(hit(false)).toBe(8);
    expect(hit(true)).toBe(4);
  });

  it("unchained Invulnerable Rager 8 matches the chained one", () => {
    expect(drLines(sheetFor("barbarianUnchained", 8, "Invulnerable Rager"))).toEqual([
      [4, "—", false],
      [8, "—", true],
    ]);
  });

  it("Wildborn 10: DR 2/—, and twice that against nonlethal from Inexhaustible", () => {
    // Damage reduction 1/— at 7th, +1 at 10th; Inexhaustible doubles it vs. nonlethal.
    expect(drLines(sheetFor("barbarian", 10, "Wildborn"))).toEqual([
      [2, "—", false],
      [4, "—", true],
    ]);
  });

  it("Hellcat 6: Crucible of Pain is DR 3/— against nonlethal only", () => {
    expect(drLines(sheetFor("monk", 6, "Hellcat"))).toEqual([[3, "—", true]]);
  });

  it("Unarmed Fighter 6: Tough Guy covers nonlethal always, everything while grappled", () => {
    expect(drLines(sheetFor("fighter", 6, "Unarmed Fighter"))).toEqual([[3, "—", true]]);
    expect(drLines(sheetFor("fighter", 6, "Unarmed Fighter", ["grappled"]))).toEqual([
      [3, "—", false],
      [3, "—", true],
    ]);
    expect(drLines(sheetFor("fighter", 6, "Unarmed Fighter", ["pinned"]))[0]).toEqual([
      3,
      "—",
      false,
    ]);
  });
});

describe("Resilient Body", () => {
  it("turns precision damage a softstrike monk 19 takes into nonlethal", () => {
    for (const classTag of ["monk", "monkUnchained"]) {
      const sheet = sheetFor(classTag, 19, "Softstrike Monk");
      expect(sheet.defenses?.conversions?.map((c) => c.qualifier)).toEqual([
        "precisionToNonlethal",
      ]);
      const out = resolveDamage(
        [
          { amount: 9, type: "weapon" },
          { amount: 10, type: "weapon", precision: true },
        ],
        sheet.defenses,
      );
      expect(out.nonlethal).toBe(10);
    }
  });

  it("is absent below 19th level", () => {
    expect(sheetFor("monk", 18, "Softstrike Monk").defenses?.conversions).toBeUndefined();
  });
});
