/**
 * Hand-computed fixture tests for witch hexes. Almost every hex in
 * `WITCH_HEXES` is `displayOnly` with `changes: []` (see that file's doc
 * comment — no APG hex grants an unconditional flat number this engine
 * safely targets, apart from Iceplant and Flight), so `collectModifiers`
 * should never emit a numeric modifier for a displayOnly hex. What IS
 * exercised: the two modeled hexes' numbers, gating on actual witch levels,
 * unknown-id tolerance, and surfacing picked hexes through
 * `collectGrantedFeatures`/`resolveClassFeatures` — same pattern as
 * `magusArcana.test.ts`.
 */

import { describe, expect, it } from "bun:test";

import type { Change, CharacterDoc } from "@pf1/schema";
import { loadRefData } from "@pf1/data-pipeline";

import { collectModifiers } from "../src/collect.js";
import {
  collectGrantedFeatures,
  compute,
  deriveResourcePools,
  resolveClassFeatures,
} from "../src/index.js";
import { hexesForTier, witchHexDC, WITCH_HEXES, WITCH_HEX_IDS } from "../src/witch-hexes.js";
import { buildRollData } from "../src/rolldata.js";

const ref = loadRefData();

function raceId(name: string): string {
  const entry = Object.entries(ref.races).find(([, r]) => r.name === name);
  if (!entry) throw new Error(`race not found: ${name}`);
  return entry[0];
}

function makeWitch(level: number, witchHexes?: string[]): CharacterDoc {
  return {
    schemaVersion: 1,
    id: "test",
    ownerId: "owner",
    version: 1,
    updatedAt: "2026-01-01T00:00:00.000Z",
    identity: {
      name: "Test",
      race: raceId("Human"),
      classes: [{ tag: "witch", level }],
    },
    abilities: { str: 10, dex: 12, con: 12, int: 18, wis: 14, cha: 10 },
    build: {
      feats: [],
      skillRanks: {},
      classFeatureChoices: [],
      spells: { known: [] },
      gear: [],
      ...(witchHexes ? { witchHexes } : {}),
    },
    live: {
      hp: { current: 0, temp: 0, nonlethal: 0 },
      conditions: [],
      activeBuffs: [],
      resources: {},
    },
  } as CharacterDoc;
}

function hexFeatureNames(doc: CharacterDoc): string[] {
  const { classFeatures } = resolveClassFeatures(doc, ref);
  return classFeatures
    .filter((f) => f.origin?.kind === "hex")
    .map((f) => f.name)
    .sort();
}

describe("WITCH_HEXES table", () => {
  it("every hex is displayOnly with no changes EXCEPT Iceplant and Flight", () => {
    // Iceplant (Ultimate Wilderness / vendored text): "+2 natural armor
    // bonus" — always-on and self-only.
    // Flight (APG): "At 1st level, the witch can use feather fall at will
    // and gains a +4 racial bonus on Swim checks" — always-on and self-only
    // from 1st level; the later levitate/fly components stay display-only
    // (limited daily-use activations, not a permanent fly speed).
    const modeled: Record<string, Change> = {
      iceplant: { formula: "2", target: "nac", type: "natural" },
      flight: { formula: "4", target: "skill.swm", type: "racial" },
    };
    for (const id of WITCH_HEX_IDS) {
      const hex = WITCH_HEXES[id]!;
      const expectedChange = modeled[id];
      if (expectedChange) {
        expect(hex.displayOnly, id).toBe(false);
        expect(hex.changes, id).toEqual([expectedChange]);
        continue;
      }
      expect(hex.displayOnly, id).toBe(true);
      expect(hex.changes, id).toEqual([]);
    }
  });

  it("includes well-known regular/major/grand hexes", () => {
    expect(WITCH_HEXES.evilEye?.name).toBe("Evil Eye");
    expect(WITCH_HEXES.ward?.name).toBe("Ward");
    expect(WITCH_HEXES.agony?.tier).toBe("major");
    expect(WITCH_HEXES.lifeGiver?.tier).toBe("grand");
  });

  it("covers every vendored hex (60 regular + 31 major + 13 grand — full parity)", () => {
    expect(WITCH_HEX_IDS.length).toBe(104);
    expect(hexesForTier("hex").length).toBe(60);
    expect(hexesForTier("major").length).toBe(31);
    expect(hexesForTier("grand").length).toBe(13);
  });

  it("regular hexes have minLevel 1, major hexes 10, grand hexes 18", () => {
    for (const h of hexesForTier("hex")) expect(h.minLevel).toBe(1);
    for (const h of hexesForTier("major")) expect(h.minLevel).toBe(10);
    for (const h of hexesForTier("grand")) expect(h.minLevel).toBe(18);
  });
});

describe("witchHexDC", () => {
  it("level 1 witch, Int 18 (+4) — DC 14", () => {
    expect(witchHexDC(1, 4)).toBe(14);
  });

  it("level 7 witch, Int 18 (+4) — DC 17 (10 + 3 + 4)", () => {
    expect(witchHexDC(7, 4)).toBe(17);
  });

  it("level 0 (non-witch) — DC 0", () => {
    expect(witchHexDC(0, 4)).toBe(0);
  });
});

describe("witch hexes (collectModifiers)", () => {
  it("a chosen displayOnly hex contributes no numeric modifier", () => {
    const doc = makeWitch(6, ["evilEye", "ward", "cauldron"]);
    const rollData = buildRollData(doc, ref);
    const mods = collectModifiers(doc, ref, rollData);
    expect(mods.some((m) => m.sourceId === "evilEye" || m.sourceId === "ward")).toBe(false);
  });

  it("unknown hex ids are skipped, never crash", () => {
    const doc = makeWitch(6, ["not-a-real-hex"]);
    const rollData = buildRollData(doc, ref);
    expect(() => collectModifiers(doc, ref, rollData)).not.toThrow();
  });

  it("a non-witch with a stale witchHexes field gets nothing (gated on class level)", () => {
    const doc: CharacterDoc = {
      ...makeWitch(0, ["evilEye"]),
      identity: { name: "Test", race: raceId("Human"), classes: [{ tag: "fighter", level: 4 }] },
    };
    const rollData = buildRollData(doc, ref);
    const mods = collectModifiers(doc, ref, rollData);
    expect(mods.some((m) => m.sourceId === "evilEye")).toBe(false);
  });

  it("Iceplant (Ultimate Wilderness): +2 natural armor bonus", () => {
    const doc = makeWitch(1, ["iceplant"]);
    const mod = collectModifiers(doc, ref, buildRollData(doc, ref)).find(
      (m) => m.sourceId === "iceplant",
    );
    expect(mod?.target).toBe("nac");
    expect(mod?.value).toBe(2);
    expect(mod?.type).toBe("natural");
  });

  it("Flight (APG): +4 racial bonus on Swim checks from 1st level", () => {
    const doc = makeWitch(1, ["flight"]);
    const mod = collectModifiers(doc, ref, buildRollData(doc, ref)).find(
      (m) => m.sourceId === "flight",
    );
    expect(mod?.target).toBe("skill.swm");
    expect(mod?.value).toBe(4);
    expect(mod?.type).toBe("racial");
  });
});

describe("witch hexes (collectGrantedFeatures / resolveClassFeatures display)", () => {
  it("a chosen hex is surfaced with origin.kind 'hex', regardless of tier", () => {
    const doc = makeWitch(18, ["evilEye", "agony", "lifeGiver"]);
    expect(hexFeatureNames(doc)).toEqual(["Agony", "Evil Eye", "Life Giver"]);
  });

  it("no hex chosen surfaces nothing", () => {
    const doc = makeWitch(6);
    expect(hexFeatureNames(doc)).toEqual([]);
  });

  it("carries the hex's summary as detail (no vendored description to fall back to)", () => {
    const doc = makeWitch(6, ["evilEye"]);
    const { classFeatures } = resolveClassFeatures(doc, ref);
    const feature = classFeatures.find((f) => f.origin?.kind === "hex");
    expect(feature?.detail).toBe(WITCH_HEXES.evilEye!.summary);
  });

  it("collectGrantedFeatures gates on witch level (0 for a non-witch)", () => {
    const doc: CharacterDoc = {
      ...makeWitch(0, ["evilEye"]),
      identity: { name: "Test", race: raceId("Human"), classes: [{ tag: "fighter", level: 4 }] },
    };
    const granted = collectGrantedFeatures(doc, ref);
    expect(granted.some((g) => g.origin?.kind === "hex")).toBe(false);
  });

  it("hexes are NOT patron-scoped — every chosen hex surfaces regardless of build.witchPatron", () => {
    const doc: CharacterDoc = {
      ...makeWitch(6, ["evilEye"]),
      build: { ...makeWitch(6, ["evilEye"]).build, witchPatron: "healing" },
    };
    expect(hexFeatureNames(doc)).toEqual(["Evil Eye"]);
  });

  // Blood of the Coven, Celestial Agenda: "You gain the ward hex at 1st level."
  it("a unique patron grants its hex on top of the chosen hexes, once even if also picked", () => {
    const base = makeWitch(1, ["evilEye"]);
    const doc: CharacterDoc = {
      ...base,
      build: { ...base.build, witchPatron: "celestial_agenda" },
    };
    expect(hexFeatureNames(doc)).toEqual(["Evil Eye", "Ward"]);
    const ward = resolveClassFeatures(doc, ref).classFeatures.find((f) => f.name === "Ward");
    expect(ward?.origin?.label).toBe("Patron Hex");

    const alsoPicked: CharacterDoc = {
      ...doc,
      build: { ...doc.build, witchHexes: ["evilEye", "ward"] },
    };
    expect(hexFeatureNames(alsoPicked)).toEqual(["Evil Eye", "Ward"]);
  });
});

describe("unique patron drawbacks (Blood of the Coven)", () => {
  function withPatron(witchPatron: string): CharacterDoc {
    const doc = makeWitch(4, ["iceplant"]);
    return { ...doc, build: { ...doc.build, witchPatron } };
  }

  it("Celestial Agenda penalizes Bluff, Intimidate, and Sleight of Hand but not ordinary Perception", () => {
    const base = compute(makeWitch(4, ["iceplant"]), ref);
    const sheet = compute(withPatron("celestial_agenda"), ref);
    for (const skill of ["blf", "int", "slt"]) {
      expect(sheet.skills[skill]!.total).toBe(base.skills[skill]!.total - 2);
    }
    expect(sheet.skills.per!.total).toBe(base.skills.per!.total);
    expect(
      sheet.situationalNotes?.some((n) => n.target === "skills" && n.text.includes("deceive")),
    ).toBe(true);
  });

  it("Empath and Outer Gods change only their named save categories, not the headline Will save", () => {
    const baseline = compute(makeWitch(4), ref).saves.will.total;
    const empath = compute(withPatron("empath"), ref).saves.will;
    const outer = compute(withPatron("touched_by_the_outer_gods"), ref).saves.will;
    const category = (save: typeof empath, key: string) =>
      save.conditionals?.find((c) => c.categories.includes(key))?.total;

    expect(empath.total).toBe(baseline);
    expect(category(empath, "emotion")).toBe(baseline - 5);
    expect(category(empath, "confusion")).toBeUndefined();
    expect(outer.total).toBe(baseline);
    expect(category(outer, "emotion")).toBe(baseline - 2);
    expect(category(outer, "confusion")).toBe(baseline - 2);
    expect(category(outer, "mind")).toBeUndefined();
  });

  it("Green Whispers blocks casting only with equipped metal body armor", () => {
    const doc = withPatron("green_whispers");
    const plate = Object.values(ref.armors).find((a) => a.name === "Full Plate")!;
    const leather = Object.values(ref.armors).find((a) => a.name === "Leather Armor")!;
    const gear = (
      armorId: string,
      equipped: boolean,
      slot: "armor" | "shield",
      material?: string,
    ) =>
      compute(
        {
          ...doc,
          build: { ...doc.build, gear: [{ armorId, equipped, armor: { slot, ac: 1, material } }] },
        },
        ref,
      );
    expect(gear(plate.id, true, "armor").castingBlocked?.reason).toContain("metal armor");
    expect(gear(plate.id, false, "armor").castingBlocked).toBeUndefined();
    expect(gear(leather.id, true, "armor").castingBlocked).toBeUndefined();
    expect(gear(plate.id, true, "shield", "steel").castingBlocked).toBeUndefined();
    expect(gear(plate.id, true, "armor", "mithral").castingBlocked).toBeDefined();
  });

  it("The Condition of All suspends the granted and chosen hexes until the original alignment returns", () => {
    const doc = withPatron("the_condition_of_all");
    doc.build.witchPatronOriginalAlignment = "NG";
    doc.identity.alignment = "CE";
    const blocked = compute(doc, ref);
    expect(blocked.castingBlocked?.classTag).toBe("witch");
    expect(hexFeatureNames(doc)).toEqual([]);
    expect(
      collectModifiers(doc, ref, buildRollData(doc, ref)).some((m) => m.sourceId === "iceplant"),
    ).toBe(false);

    doc.identity.alignment = "Neutral Good";
    expect(compute(doc, ref).castingBlocked).toBeUndefined();
    expect(hexFeatureNames(doc)).toEqual(["Iceplant", "Scar"]);
  });

  it("Fey Gifts tracks one GM-called reroll per day", () => {
    const pool = deriveResourcePools(withPatron("fey_gifts"), ref).find(
      (p) => p.name === "Fey Gifts",
    );
    expect(pool).toMatchObject({ max: 1, per: "day", restValue: 1 });
  });
});
