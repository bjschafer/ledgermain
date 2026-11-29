/**
 * Prestige classes that advance an existing class's spellcasting only through
 * a class option. Schedules come from each option's own text: Ib Stone
 * (PZO9441 p. 25, "starting at 2nd level"), Gray Boon (every even level),
 * Master Caster agency secret (an agency secret at every even level, takeable
 * twice), Greater Casting (a Pathfinder training at 1st, 3rd, 6th, 9th, taken
 * once), and Council's Secret (a psychic level once, plus one more time at
 * 6th and at 10th).
 */
import { describe, expect, it } from "bun:test";

import type { CharacterDoc } from "@pf1/schema";
import { loadRefData } from "@pf1/data-pipeline";

import {
  availableAdvancementPickLevels,
  castingAdvancementBonus,
  effectiveCasterClassLevel,
  eligibleAdvancementTargets,
} from "../src/index.js";

const ref = loadRefData();

function makeDoc(
  classes: { tag: string; level: number }[],
  over: Partial<CharacterDoc["build"]> = {},
): CharacterDoc {
  const human = Object.entries(ref.races).find(([, r]) => r.name === "Human")![0];
  return {
    schemaVersion: 1,
    id: "test",
    ownerId: "owner",
    version: 1,
    updatedAt: "2026-01-01T00:00:00.000Z",
    identity: { name: "Test", race: human, classes },
    abilities: { str: 10, dex: 14, con: 12, int: 10, wis: 10, cha: 16 },
    build: {
      feats: [],
      skillRanks: {},
      classFeatureChoices: [],
      spells: { known: [] },
      gear: [],
      ...over,
    },
    live: {
      hp: { current: 0, temp: 0, nonlethal: 0 },
      conditions: [],
      activeBuffs: [],
      resources: {},
    },
  };
}

describe("standing option choices", () => {
  it("an ib stone advances its target at every level from 2nd", () => {
    const classes = [
      { tag: "cleric", level: 7 },
      { tag: "livingMonolith", level: 4 },
    ];
    expect(castingAdvancementBonus(makeDoc(classes), ref, "cleric")).toBe(0);
    const doc = makeDoc(classes, { castingAdvancement: { livingMonolith: ["cleric"] } });
    expect(castingAdvancementBonus(doc, ref, "cleric")).toBe(3);
    expect(effectiveCasterClassLevel(doc, ref, "cleric")).toBe(10);
  });

  it("a gray focus advances only the classes Gray Boon names, at even levels", () => {
    const doc = makeDoc(
      [
        { tag: "wizard", level: 5 },
        { tag: "oracle", level: 1 },
        { tag: "grayCorsair", level: 5 },
      ],
      { castingAdvancement: { grayCorsair: ["wizard"] } },
    );
    expect(castingAdvancementBonus(doc, ref, "wizard")).toBe(2);
    expect(eligibleAdvancementTargets(doc, ref, "grayCorsair", 0)).toEqual(["wizard"]);
  });
});

describe("options picked at a level", () => {
  const aspis = [
    { tag: "bard", level: 7 },
    { tag: "aspisAgent", level: 6 },
  ];

  it("Master Caster adds one level per pick, only once the pick's level is reached", () => {
    const twice = makeDoc(aspis, {
      castingAdvancement: { aspisAgent: ["bard", "bard"] },
      castingAdvancementPicks: { aspisAgent: [2, 6] },
    });
    expect(castingAdvancementBonus(twice, ref, "bard")).toBe(2);

    const beyond = makeDoc(aspis, {
      castingAdvancement: { aspisAgent: ["bard", "bard"] },
      castingAdvancementPicks: { aspisAgent: [2, 8] },
    });
    expect(castingAdvancementBonus(beyond, ref, "bard")).toBe(1);
  });

  it("a target without a pick level, or two picks at one level, adds nothing extra", () => {
    const unpicked = makeDoc(aspis, { castingAdvancement: { aspisAgent: ["bard"] } });
    expect(castingAdvancementBonus(unpicked, ref, "bard")).toBe(0);

    const doubled = makeDoc(aspis, {
      castingAdvancement: { aspisAgent: ["bard", "bard"] },
      castingAdvancementPicks: { aspisAgent: [4, 4] },
    });
    expect(castingAdvancementBonus(doubled, ref, "bard")).toBe(1);
  });

  it("a pick level another slot holds is not offered again", () => {
    const doc = makeDoc(aspis, { castingAdvancementPicks: { aspisAgent: [4, null] } });
    expect(availableAdvancementPickLevels(doc, ref, "aspisAgent", 1)).toEqual([2, 6]);
    expect(availableAdvancementPickLevels(doc, ref, "aspisAgent", 0)).toEqual([2, 4, 6]);
  });

  it("Greater Casting can be taken at 1st", () => {
    const doc = makeDoc(
      [
        { tag: "wizard", level: 5 },
        { tag: "pathfinderFieldAgent", level: 1 },
      ],
      {
        castingAdvancement: { pathfinderFieldAgent: ["wizard"] },
        castingAdvancementPicks: { pathfinderFieldAgent: [1] },
      },
    );
    expect(castingAdvancementBonus(doc, ref, "wizard")).toBe(1);
  });

  it("Council's Secret advances only a psychic class, a second time only from 6th", () => {
    const classes = [
      { tag: "wizard", level: 3 },
      { tag: "psychic", level: 5 },
      { tag: "westcrownDevil", level: 4 },
    ];
    expect(eligibleAdvancementTargets(makeDoc(classes), ref, "westcrownDevil", 0)).toEqual([
      "psychic",
    ]);
    expect(availableAdvancementPickLevels(makeDoc(classes), ref, "westcrownDevil", 1)).toEqual([]);

    const early = makeDoc(classes, {
      castingAdvancement: { westcrownDevil: ["psychic", "psychic"] },
      castingAdvancementPicks: { westcrownDevil: [2, 4] },
    });
    expect(castingAdvancementBonus(early, ref, "psychic")).toBe(1);
  });
});
