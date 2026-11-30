import { describe, expect, it } from "bun:test";

import { loadRefData } from "@pf1/data-pipeline";

import {
  accessibleSpellLevels,
  bloodlineSpellsKnown,
  bloodragerBonusSpellsKnown,
  bonusSpellsForLevel,
  casterClassesOf,
  casterModelFor,
  channelSpellLine,
  concentrationDC,
  concentrationScenarios,
  curseSpellsKnown,
  grantedCantrips,
  mysterySpellsKnown,
  oracleChannelSpellsKnown,
  patronSpellsKnown,
  preparedCapacityByLevel,
  shamanSpiritSpellsKnown,
  spellSaveDC,
  spellSlotsByLevel,
  spellsKnownLimitsByLevel,
  spellsPanelVisible,
} from "../src/model/spellcasting.js";

const ref = loadRefData();

describe("bonusSpellsForLevel()", () => {
  it("returns 0 for cantrips (spell level 0) regardless of modifier", () => {
    expect(bonusSpellsForLevel(10, 0)).toBe(0);
    expect(bonusSpellsForLevel(0, 0)).toBe(0);
  });

  it("returns 0 when ability mod is below the spell level", () => {
    expect(bonusSpellsForLevel(0, 1)).toBe(0);
    expect(bonusSpellsForLevel(2, 3)).toBe(0);
  });

  it("Int +3, spell level 1 → 1 bonus", () => {
    expect(bonusSpellsForLevel(3, 1)).toBe(1);
  });

  it("Int +5, spell level 1 → 2 bonuses", () => {
    expect(bonusSpellsForLevel(5, 1)).toBe(2);
  });

  it("Int +5, spell level 5 → 1 bonus (just qualifies)", () => {
    expect(bonusSpellsForLevel(5, 5)).toBe(1);
  });

  it("Int +1, spell level 1 → 1 bonus (minimum qualifying modifier)", () => {
    expect(bonusSpellsForLevel(1, 1)).toBe(1);
  });

  it("Int +0, spell level 1 → 0 (does not qualify)", () => {
    expect(bonusSpellsForLevel(0, 1)).toBe(0);
  });
});

describe("casterModelFor()", () => {
  it("returns a prepared/int model for wizard", () => {
    const m = casterModelFor("wizard");
    expect(m).toBeDefined();
    expect(m!.preparation).toBe("prepared");
    expect(m!.ability).toBe("int");
    expect(m!.knownLabel).toBe("Spellbook");
    expect(m!.grantsAllCantrips).toBe(true);
    expect(m!.preparesFromClassList).toBe(false);
  });

  it("returns undefined for an unregistered tag (e.g. monk)", () => {
    expect(casterModelFor("monk")).toBeUndefined();
  });
});

describe("casterModelFor() — cleric", () => {
  it("prepares from the full class list, not a curated known list", () => {
    const m = casterModelFor("cleric");
    expect(m).toBeDefined();
    expect(m!.preparation).toBe("prepared");
    expect(m!.ability).toBe("wis");
    expect(m!.preparesFromClassList).toBe(true);
  });
});

describe("grantedCantrips()", () => {
  it("returns all wizard cantrips from the class spell list, sorted by name", () => {
    const list = grantedCantrips(ref, "wizard");
    expect(list.length).toBeGreaterThan(0);
    // Should be sorted
    for (let i = 1; i < list.length; i++) {
      expect(list[i - 1]!.name.localeCompare(list[i]!.name)).toBeLessThanOrEqual(0);
    }
  });

  it("cantrip ids are the level-0 entries from spellLists", () => {
    const list = grantedCantrips(ref, "wizard");
    const expected = ref.spellLists["wizard"]![0]!;
    expect(list.map((c) => c.id).sort()).toEqual([...expected].sort());
  });

  it("returns empty array for a tag with no spell list", () => {
    expect(grantedCantrips(ref, "fighter")).toEqual([]);
  });
});

describe("casterModelFor() — sorcerer", () => {
  it("returns a spontaneous/cha model for sorcerer", () => {
    const m = casterModelFor("sorcerer");
    expect(m).toBeDefined();
    expect(m!.preparation).toBe("spontaneous");
    expect(m!.ability).toBe("cha");
    expect(m!.grantsAllCantrips).toBe(false);
    expect(m!.knownProgression).toBe("sorcerer");
    expect(m!.preparesFromClassList).toBe(false);
  });
});

describe("casterModelFor() — arcanist (hybrid)", () => {
  it("returns a hybrid/int model with both a per-day and a prepared progression", () => {
    const m = casterModelFor("arcanist");
    expect(m).toBeDefined();
    expect(m!.preparation).toBe("hybrid");
    expect(m!.ability).toBe("int");
    expect(m!.progression).toBe("arcanist");
    expect(m!.preparedProgression).toBe("arcanist");
    expect(m!.grantsAllCantrips).toBe(true);
    expect(m!.preparesFromClassList).toBe(false);
  });
});

describe("preparedCapacityByLevel() — arcanist", () => {
  it("L4: 6 cantrips, 3 first-level, 1 second-level prepared", () => {
    const m = casterModelFor("arcanist")!;
    const limits = new Map(preparedCapacityByLevel(m, 4).map((l) => [l.level, l.limit]));
    expect(limits.get(0)).toBe(6);
    expect(limits.get(1)).toBe(3);
    expect(limits.get(2)).toBe(1);
    expect(limits.has(3)).toBe(false);
  });

  it("prepared cap is smaller than the per-day cast-slot total at the same level (the hybrid asymmetry)", () => {
    const m = casterModelFor("arcanist")!;
    const prepared = new Map(preparedCapacityByLevel(m, 4).map((l) => [l.level, l.limit]));
    const slots = new Map(spellSlotsByLevel(m, 4, 5).map((s) => [s.level, s.total]));
    expect(prepared.get(1)!).toBeLessThan(slots.get(1)!); // 3 prepared < 6 slots/day (Int 20)
    expect(prepared.get(2)!).toBeLessThan(slots.get(2)!); // 1 prepared < 3 slots/day (Int 20)
  });

  it("prepared capacity is NOT adjusted by ability score (no bonus column, unlike per-day slots)", () => {
    const m = casterModelFor("arcanist")!;
    // Same limit regardless of what abilityMod would be passed to a slots
    // helper — preparedCapacityByLevel takes no ability modifier at all.
    const a = preparedCapacityByLevel(m, 4);
    const b = preparedCapacityByLevel(m, 4);
    expect(a).toEqual(b);
  });

  it("returns empty array for a model with no preparedProgression (e.g. wizard)", () => {
    const m = casterModelFor("wizard")!;
    expect(preparedCapacityByLevel(m, 4)).toEqual([]);
  });
});

describe("spellSaveDC()", () => {
  it("level 3 spell, CHA +4 → DC 17", () => {
    expect(spellSaveDC(3, 4)).toBe(17);
  });

  it("level 0 cantrip, INT +3 → DC 13", () => {
    expect(spellSaveDC(0, 3)).toBe(13);
  });

  it("level 1, +0 modifier → DC 11", () => {
    expect(spellSaveDC(1, 0)).toBe(11);
  });
});

describe("concentrationDC()", () => {
  it("level 0 cantrip → 15", () => {
    expect(concentrationDC(0)).toBe(15);
  });

  it("level 3 → 21 (15 + 2*3)", () => {
    expect(concentrationDC(3)).toBe(21);
  });

  it("level 9 → 33 (15 + 18)", () => {
    expect(concentrationDC(9)).toBe(33);
  });
});

describe("concentrationScenarios() (CRB p.206-207 concentration DC table)", () => {
  it("level-3 spell: grappled/pinned is 10 + level, with the grappler's CMB named as an unknown addend", () => {
    const grappled = concentrationScenarios(3).find((s) => s.id === "grappled")!;
    expect(grappled.dc).toBe(13);
    expect(grappled.externalTerm).toBe("the grappler's CMB");
  });

  it("level-3 spell: injured while casting is 10 + level, with damage taken as the unknown addend", () => {
    const injured = concentrationScenarios(3).find((s) => s.id === "injured")!;
    expect(injured.dc).toBe(13);
    expect(injured.externalTerm).toBe("the damage taken");
  });

  it("vigorous/violent/extremely violent motion scale 10/15/20 + level with no unknown addend", () => {
    const rows = concentrationScenarios(2);
    expect(rows.find((s) => s.id === "vigorousMotion")).toMatchObject({ dc: 12 });
    expect(rows.find((s) => s.id === "violentMotion")).toMatchObject({ dc: 17 });
    expect(rows.find((s) => s.id === "extremelyViolentMotion")).toMatchObject({ dc: 22 });
    for (const id of ["vigorousMotion", "violentMotion", "extremelyViolentMotion"]) {
      expect(rows.find((s) => s.id === id)!.externalTerm).toBeUndefined();
    }
  });

  it("wind and entangled DCs at level 1: 5/10 for wind tiers, 15 for entangled", () => {
    const rows = concentrationScenarios(1);
    expect(rows.find((s) => s.id === "windRainSleet")).toMatchObject({ dc: 6 });
    expect(rows.find((s) => s.id === "windHailDebris")).toMatchObject({ dc: 11 });
    expect(rows.find((s) => s.id === "entangled")).toMatchObject({ dc: 16 });
  });
});

describe("accessibleSpellLevels()", () => {
  it("a level-1 cleric can access cantrips and level 1 only", () => {
    const cleric = casterModelFor("cleric")!;
    expect(accessibleSpellLevels(cleric, 1)).toEqual([0, 1]);
  });

  it("a level-3 cleric can access up to level 2", () => {
    const cleric = casterModelFor("cleric")!;
    expect(accessibleSpellLevels(cleric, 3)).toEqual([0, 1, 2]);
  });

  it("a level-17 cleric can access every level 0-9", () => {
    const cleric = casterModelFor("cleric")!;
    expect(accessibleSpellLevels(cleric, 17)).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8, 9]);
  });

  it("matches the levels spellSlotsByLevel reports as accessible (ability mod 0)", () => {
    const cleric = casterModelFor("cleric")!;
    const fromSlots = spellSlotsByLevel(cleric, 5, 0).map((s) => s.level);
    expect(accessibleSpellLevels(cleric, 5)).toEqual(fromSlots);
  });
});

describe("spellsKnownLimitsByLevel()", () => {
  it("returns empty array for prepared caster (wizard)", () => {
    const wizModel = casterModelFor("wizard")!;
    expect(spellsKnownLimitsByLevel(wizModel, 5)).toEqual([]);
  });

  it("L1 sorcerer knows 2 first-level spells and no higher", () => {
    const sorcModel = casterModelFor("sorcerer")!;
    const limits = spellsKnownLimitsByLevel(sorcModel, 1);
    const l0 = limits.find((l) => l.level === 0);
    const l1 = limits.find((l) => l.level === 1);
    const l2 = limits.find((l) => l.level === 2);
    expect(l0).toBeDefined(); // 4 cantrips known
    expect(l0!.limit).toBe(4);
    expect(l1).toBeDefined();
    expect(l1!.limit).toBe(2);
    expect(l2).toBeUndefined(); // no 2nd-level access yet
  });

  it("L10 sorcerer can know up to 5 first-level and 4 second-level spells", () => {
    const sorcModel = casterModelFor("sorcerer")!;
    const limits = spellsKnownLimitsByLevel(sorcModel, 10);
    expect(limits.find((l) => l.level === 1)!.limit).toBe(5);
    expect(limits.find((l) => l.level === 2)!.limit).toBe(4);
  });
});

describe("bloodlineSpellsKnown()", () => {
  it("returns [] below sorcerer level 3 (Draconic's L1 spell unlocks at 3)", () => {
    expect(bloodlineSpellsKnown(ref, "Draconic", 1)).toEqual([]);
    expect(bloodlineSpellsKnown(ref, "Draconic", 2)).toEqual([]);
  });

  it("L3 sorcerer unlocks exactly the bloodline's 1st-level spell", () => {
    const spells = bloodlineSpellsKnown(ref, "Draconic", 3);
    expect(spells.length).toBe(1);
    expect(spells[0]!.level).toBe(1);
    expect(spells[0]!.name).toBe("Mage Armor");
  });

  it("L7 sorcerer unlocks bloodline spells of levels 1-3", () => {
    const spells = bloodlineSpellsKnown(ref, "Draconic", 7);
    expect(spells.map((s) => s.level).sort()).toEqual([1, 2, 3]);
  });

  it("returns [] for an unknown bloodline tag (soft fail, no throw)", () => {
    expect(bloodlineSpellsKnown(ref, "NotARealBloodline", 20)).toEqual([]);
  });

  it("returns [] when no bloodline is chosen (undefined tag)", () => {
    expect(bloodlineSpellsKnown(ref, undefined, 20)).toEqual([]);
  });
});

describe("bloodragerBonusSpellsKnown() (issue #65)", () => {
  it("returns [] below bloodrager level 7", () => {
    expect(bloodragerBonusSpellsKnown(ref, "Abyssal", 1)).toEqual([]);
    expect(bloodragerBonusSpellsKnown(ref, "Abyssal", 6)).toEqual([]);
  });

  it("L7 bloodrager unlocks exactly the bloodline's 7th-level bonus spell", () => {
    const spells = bloodragerBonusSpellsKnown(ref, "Abyssal", 7);
    expect(spells.length).toBe(1);
    expect(spells[0]!.grantedAtLevel).toBe(7);
    expect(spells[0]!.name).toBe("Ray of Enfeeblement");
  });

  it("L16 bloodrager unlocks all 4 bonus spells (7/10/13/16)", () => {
    const spells = bloodragerBonusSpellsKnown(ref, "Abyssal", 16);
    expect(spells.map((s) => s.grantedAtLevel)).toEqual([7, 10, 13, 16]);
    expect(spells.map((s) => s.name)).toEqual([
      "Ray of Enfeeblement",
      "Bull's Strength",
      "Rage",
      "Stoneskin",
    ]);
  });

  it("resolves a real vendored spell id/level when the name matches", () => {
    const spells = bloodragerBonusSpellsKnown(ref, "Abyssal", 7);
    expect(spells[0]!.id).not.toContain("bloodline:");
    expect(spells[0]!.spellLevel).toBeGreaterThan(0);
  });

  it("returns [] for an unknown bloodline tag (soft fail, no throw)", () => {
    expect(bloodragerBonusSpellsKnown(ref, "NotARealBloodline", 20)).toEqual([]);
  });

  it("returns [] when no bloodline is chosen (undefined tag)", () => {
    expect(bloodragerBonusSpellsKnown(ref, undefined, 20)).toEqual([]);
  });
});

describe("casterModelFor() — magus", () => {
  it("returns a prepared/int model, its own progression, capped display shape mirrors wizard", () => {
    const m = casterModelFor("magus");
    expect(m).toBeDefined();
    expect(m!.preparation).toBe("prepared");
    expect(m!.ability).toBe("int");
    expect(m!.progression).toBe("magus");
    expect(m!.knownLabel).toBe("Spellbook");
    expect(m!.grantsAllCantrips).toBe(true);
    expect(m!.preparesFromClassList).toBe(false);
  });
});

describe("casterModelFor() — oracle", () => {
  it("returns a spontaneous/cha model reusing the sorcerer progression tables", () => {
    const m = casterModelFor("oracle");
    expect(m).toBeDefined();
    expect(m!.preparation).toBe("spontaneous");
    expect(m!.ability).toBe("cha");
    expect(m!.progression).toBe("sorcerer");
    expect(m!.knownProgression).toBe("sorcerer");
    expect(m!.grantsAllCantrips).toBe(false);
    expect(m!.preparesFromClassList).toBe(false);
  });
});

describe("casterModelFor() — witch", () => {
  it("returns a prepared/int model, own progression aliasing wizard's shape", () => {
    const m = casterModelFor("witch");
    expect(m).toBeDefined();
    expect(m!.preparation).toBe("prepared");
    expect(m!.ability).toBe("int");
    expect(m!.progression).toBe("witch");
    expect(m!.knownLabel).toBe("Familiar's Spells");
    expect(m!.grantsAllCantrips).toBe(true);
    expect(m!.preparesFromClassList).toBe(false);
  });

  it("witch spells-per-day matches the wizard's numbers exactly (L1/L5/L10/L20)", () => {
    const m = casterModelFor("witch")!;
    const wiz = casterModelFor("wizard")!;
    for (const level of [1, 5, 10, 20]) {
      const witchSlots = new Map(spellSlotsByLevel(m, level, 0).map((s) => [s.level, s.base]));
      const wizSlots = new Map(spellSlotsByLevel(wiz, level, 0).map((s) => [s.level, s.base]));
      expect(witchSlots).toEqual(wizSlots);
    }
  });

  it("returns all witch cantrips from the class spell list", () => {
    const list = grantedCantrips(ref, "witch");
    expect(list.length).toBeGreaterThan(0);
  });
});

describe("casterModelFor() — shaman", () => {
  it("prepares from the full class list, not a curated known list", () => {
    const m = casterModelFor("shaman");
    expect(m).toBeDefined();
    expect(m!.preparation).toBe("prepared");
    expect(m!.ability).toBe("wis");
    expect(m!.progression).toBe("shaman");
    expect(m!.preparesFromClassList).toBe(true);
    expect(m!.grantsAllCantrips).toBe(true);
  });

  it("shaman spells-per-day matches the cleric's numbers exactly (L1/L5/L10/L20)", () => {
    const m = casterModelFor("shaman")!;
    const cleric = casterModelFor("cleric")!;
    for (const level of [1, 5, 10, 20]) {
      const shamanSlots = new Map(spellSlotsByLevel(m, level, 0).map((s) => [s.level, s.base]));
      const clericSlots = new Map(
        spellSlotsByLevel(cleric, level, 0).map((s) => [s.level, s.base]),
      );
      expect(shamanSlots).toEqual(clericSlots);
    }
  });

  it("returns all shaman cantrips from the class spell list", () => {
    const list = grantedCantrips(ref, "shaman");
    expect(list.length).toBeGreaterThan(0);
  });
});

describe("mysterySpellsKnown()", () => {
  it("returns [] below oracle level 2 (a mystery's first bonus spell unlocks at 2)", () => {
    expect(mysterySpellsKnown(ref, "life", 1)).toEqual([]);
  });

  it("L2 oracle unlocks exactly the mystery's first bonus spell", () => {
    const spells = mysterySpellsKnown(ref, "life", 2);
    expect(spells.length).toBe(1);
    expect(spells[0]!.level).toBe(2);
    expect(spells[0]!.name).toBe("Detect Undead");
  });

  it("L9 oracle unlocks bonus spells granted at levels 2, 4, 6, and 8", () => {
    const spells = mysterySpellsKnown(ref, "life", 9);
    expect(spells.map((s) => s.level).sort((a, b) => a - b)).toEqual([2, 4, 6, 8]);
  });

  it("returns [] for an unknown mystery tag (soft fail, no throw)", () => {
    expect(mysterySpellsKnown(ref, "notARealMystery", 20)).toEqual([]);
  });

  it("returns [] when no mystery is chosen (undefined tag)", () => {
    expect(mysterySpellsKnown(ref, undefined, 20)).toEqual([]);
  });
});

describe("patronSpellsKnown()", () => {
  it("returns [] below witch level 2 (a patron's first bonus spell unlocks at 2)", () => {
    expect(patronSpellsKnown(ref, "agility", 1)).toEqual([]);
  });

  it("L5 witch unlocks bonus spells granted at levels 2 and 4", () => {
    const spells = patronSpellsKnown(ref, "agility", 5);
    expect(spells.map((s) => s.level)).toEqual([2, 4]);
    expect(spells[0]!.name).toBe("Jump");
    expect(spells[1]!.name).toBe("Cat's Grace");
  });

  it("sorts the full progression by unlock level, not alphabetically by name", () => {
    // "Jump" (L2) would sort after "Cat's Grace" (L4) alphabetically —
    // asserting on the full L18 list catches a regression back to
    // name-sort.
    const spells = patronSpellsKnown(ref, "agility", 18);
    expect(spells.map((s) => s.level)).toEqual([2, 4, 6, 8, 10, 12, 14, 16, 18]);
    expect(spells.map((s) => s.name)).toEqual([
      "Jump",
      "Cat's Grace",
      "Haste",
      "Freedom of Movement",
      "Polymorph",
      // Written "Mass Cat's Grace" in the hand table, filed under the
      // compendium's own "<Base>, <Modifier>" order once resolved.
      "Cat's Grace, Mass",
      "Ethereal Jaunt",
      "Animal Shapes",
      "Shapechange",
    ]);
  });

  it("resolves a vendored-only patron's parsed progression too, not just the 17 hand-authored ones", () => {
    // "Ancestors" has no hand-authored entry — its progression comes from
    // the engine's vendored-prose parser (see `@pf1/engine` witch-patrons.ts).
    const spells = patronSpellsKnown(ref, "ancestors", 4);
    expect(spells.map((s) => s.level)).toEqual([2, 4]);
    expect(spells[0]!.name).toBe("Bless");
    expect(spells[1]!.name).toBe("Aid");
  });

  it("returns [] for an unknown patron tag (soft fail, no throw)", () => {
    expect(patronSpellsKnown(ref, "notARealPatron", 20)).toEqual([]);
  });

  it("a unique patron grants nothing until its theme is picked, then the theme's list with its swaps", () => {
    expect(patronSpellsKnown(ref, "celestial_agenda", 20)).toEqual([]);
    // Celestial Agenda swaps castigate in over the Healing theme's 4th-level spell.
    const spells = patronSpellsKnown(ref, "celestial_agenda", 4, "healing");
    expect(spells.map((s) => s.name)).toEqual(["Remove Fear", "Castigate"]);
    expect(spells.every((s) => ref.spells[s.id] !== undefined)).toBe(true);
  });

  it("returns [] when no patron is chosen (undefined tag)", () => {
    expect(patronSpellsKnown(ref, undefined, 20)).toEqual([]);
  });
});

describe("shamanSpiritSpellsKnown()", () => {
  it("L1 shaman unlocks exactly the spirit's 1st-level spirit-magic spell", () => {
    const spells = shamanSpiritSpellsKnown(ref, "life", 1);
    expect(spells.length).toBe(1);
    expect(spells[0]!.level).toBe(1);
    expect(spells[0]!.name).toBe("Detect Undead");
  });

  it("returns [] at shaman level 0 (no shaman levels at all)", () => {
    expect(shamanSpiritSpellsKnown(ref, "life", 0)).toEqual([]);
  });

  it("L9 shaman (5th-level spells accessible) unlocks spirit-magic spells of level 1-5", () => {
    const spells = shamanSpiritSpellsKnown(ref, "life", 9);
    expect(spells.map((s) => s.level).sort((a, b) => a - b)).toEqual([1, 2, 3, 4, 5]);
  });

  it("the Waves spirit's 1st spirit-magic spell differs from the Waves MYSTERY's (verified against the vendored per-spirit YAML, not reused from oracle-mysteries.ts)", () => {
    const spells = shamanSpiritSpellsKnown(ref, "waves", 1);
    expect(spells[0]!.name).toBe("Hydraulic Push");
  });

  it("a splatbook spirit (Frost) resolves its own spirit-magic spell list, same as a core spirit", () => {
    const spells = shamanSpiritSpellsKnown(ref, "frost", 1);
    expect(spells.length).toBe(1);
    expect(spells[0]!.name).toBe("Frostbite");
  });

  it("returns [] for an unknown spirit tag (soft fail, no throw)", () => {
    expect(shamanSpiritSpellsKnown(ref, "notARealSpirit", 20)).toEqual([]);
  });

  it("returns [] when no spirit is chosen (undefined tag)", () => {
    expect(shamanSpiritSpellsKnown(ref, undefined, 20)).toEqual([]);
  });
});

describe("casterModelFor() — inquisitor, summoner, skald (spontaneous, bard-shaped tables)", () => {
  it("inquisitor: spontaneous/wis, own progression tag, cantrips not granted", () => {
    const m = casterModelFor("inquisitor");
    expect(m).toBeDefined();
    expect(m!.preparation).toBe("spontaneous");
    expect(m!.ability).toBe("wis");
    expect(m!.progression).toBe("inquisitor");
    expect(m!.knownProgression).toBe("inquisitor");
    expect(m!.grantsAllCantrips).toBe(false);
    expect(m!.preparesFromClassList).toBe(false);
  });

  it("summoner: spontaneous/cha, own progression tag, cantrips not granted", () => {
    const m = casterModelFor("summoner");
    expect(m).toBeDefined();
    expect(m!.preparation).toBe("spontaneous");
    expect(m!.ability).toBe("cha");
    expect(m!.progression).toBe("summoner");
    expect(m!.knownProgression).toBe("summoner");
    expect(m!.grantsAllCantrips).toBe(false);
    expect(m!.preparesFromClassList).toBe(false);
  });

  it("skald: spontaneous/cha, own progression tag, cantrips not granted", () => {
    const m = casterModelFor("skald");
    expect(m).toBeDefined();
    expect(m!.preparation).toBe("spontaneous");
    expect(m!.ability).toBe("cha");
    expect(m!.progression).toBe("skald");
    expect(m!.knownProgression).toBe("skald");
    expect(m!.grantsAllCantrips).toBe(false);
    expect(m!.preparesFromClassList).toBe(false);
  });

  it("L1 known-spells limits match bard's shape for all three (4 cantrips, 2 first-level)", () => {
    for (const tag of ["inquisitor", "summoner", "skald"]) {
      const m = casterModelFor(tag)!;
      const limits = spellsKnownLimitsByLevel(m, 1);
      expect(limits.find((l) => l.level === 0)!.limit).toBe(4);
      expect(limits.find((l) => l.level === 1)!.limit).toBe(2);
      expect(limits.find((l) => l.level === 2)).toBeUndefined();
    }
  });

  it("L10 per-day slots + known limits match bard's shape for all three", () => {
    for (const tag of ["inquisitor", "summoner", "skald"]) {
      const m = casterModelFor(tag)!;
      const slots = new Map(spellSlotsByLevel(m, 10, 0).map((s) => [s.level, s.base]));
      expect(slots.get(1)).toBe(5);
      expect(slots.get(2)).toBe(4);
      expect(slots.get(3)).toBe(3);
      expect(slots.get(4)).toBe(1);
      const limits = new Map(spellsKnownLimitsByLevel(m, 10).map((l) => [l.level, l.limit]));
      expect(limits.get(1)).toBe(5);
      expect(limits.get(2)).toBe(5);
      expect(limits.get(3)).toBe(4);
      expect(limits.get(4)).toBe(2);
    }
  });

  it("a high casting-ability score adds bonus per-day slots on top of the base table (Wis +3, L4 inquisitor)", () => {
    const m = casterModelFor("inquisitor")!;
    const slots = new Map(spellSlotsByLevel(m, 4, 3).map((s) => [s.level, s]));
    expect(slots.get(1)!.base).toBe(3);
    expect(slots.get(1)!.bonus).toBe(1); // floor((3-1)/4)+1 = 1
    expect(slots.get(1)!.total).toBe(4);
  });

  it("caps at 6th-level spells; level 0 is absent from accessibleSpellLevels (cantrips are known/cast-at-will, not a per-day slot, same as bard)", () => {
    for (const tag of ["inquisitor", "summoner", "skald"]) {
      const m = casterModelFor(tag)!;
      expect(accessibleSpellLevels(m, 20)).toEqual([1, 2, 3, 4, 5, 6]);
    }
  });
});

describe("casterModelFor() — summonerUnchained (Pathfinder Unchained rewrite, tables identical to base summoner)", () => {
  it("summonerUnchained: spontaneous/cha, own progression tag (not a re-export of 'summoner'), cantrips not granted", () => {
    const m = casterModelFor("summonerUnchained");
    expect(m).toBeDefined();
    expect(m!.preparation).toBe("spontaneous");
    expect(m!.ability).toBe("cha");
    expect(m!.progression).toBe("summonerUnchained");
    expect(m!.knownProgression).toBe("summonerUnchained");
    expect(m!.grantsAllCantrips).toBe(false);
    expect(m!.preparesFromClassList).toBe(false);
  });

  it("L10 per-day slots + known limits match the base summoner's numbers exactly", () => {
    const m = casterModelFor("summonerUnchained")!;
    const slots = new Map(spellSlotsByLevel(m, 10, 0).map((s) => [s.level, s.base]));
    expect(slots.get(1)).toBe(5);
    expect(slots.get(2)).toBe(4);
    expect(slots.get(3)).toBe(3);
    expect(slots.get(4)).toBe(1);
    const limits = new Map(spellsKnownLimitsByLevel(m, 10).map((l) => [l.level, l.limit]));
    expect(limits.get(1)).toBe(5);
    expect(limits.get(2)).toBe(5);
    expect(limits.get(3)).toBe(4);
    expect(limits.get(4)).toBe(2);
  });

  it("caps at 6th-level spells, same as base summoner", () => {
    const m = casterModelFor("summonerUnchained")!;
    expect(accessibleSpellLevels(m, 20)).toEqual([1, 2, 3, 4, 5, 6]);
  });
});

describe("curseSpellsKnown()", () => {
  it("Haunted grants Mage Hand + Ghost Sound at 1st level", () => {
    const spells = curseSpellsKnown(ref, "haunted", 1);
    expect(spells.map((s) => s.name).sort()).toEqual(["Ghost Sound", "Mage Hand"]);
  });

  it("a curse with no bonus spells (Lame) returns []", () => {
    expect(curseSpellsKnown(ref, "lame", 20)).toEqual([]);
  });

  it("returns [] when no curse is chosen (undefined tag)", () => {
    expect(curseSpellsKnown(ref, undefined, 20)).toEqual([]);
  });
});

describe("casterModelFor() — alchemist and investigator (extract casters)", () => {
  it("alchemist: prepared/int model, own progression, no cantrips, own known list (Formula Book)", () => {
    const m = casterModelFor("alchemist");
    expect(m).toBeDefined();
    expect(m!.preparation).toBe("prepared");
    expect(m!.ability).toBe("int");
    expect(m!.progression).toBe("alchemist");
    expect(m!.knownLabel).toBe("Formula Book");
    expect(m!.grantsAllCantrips).toBe(false);
    expect(m!.preparesFromClassList).toBe(false);
  });

  it("investigator: prepared/int model, aliases the alchemist progression table, no cantrips", () => {
    const m = casterModelFor("investigator");
    expect(m).toBeDefined();
    expect(m!.preparation).toBe("prepared");
    expect(m!.ability).toBe("int");
    expect(m!.progression).toBe("investigator");
    expect(m!.knownLabel).toBe("Formula Book");
    expect(m!.grantsAllCantrips).toBe(false);
    expect(m!.preparesFromClassList).toBe(false);
  });

  it("neither class ever gains a 0-level (cantrip) extract at any level, unlike wizard/cleric", () => {
    const alchemist = casterModelFor("alchemist")!;
    const investigator = casterModelFor("investigator")!;
    for (const level of [1, 4, 7, 10, 20]) {
      expect(accessibleSpellLevels(alchemist, level)).not.toContain(0);
      expect(accessibleSpellLevels(investigator, level)).not.toContain(0);
    }
  });

  it("accessible extract levels start at 1st (unlike paladin/ranger's 4th-level start)", () => {
    const alchemist = casterModelFor("alchemist")!;
    expect(accessibleSpellLevels(alchemist, 1)).toEqual([1]);
    expect(accessibleSpellLevels(alchemist, 4)).toEqual([1, 2]);
  });

  it("investigator's per-day slot counts match the alchemist's exactly (aliased progression)", () => {
    const alchemist = casterModelFor("alchemist")!;
    const investigator = casterModelFor("investigator")!;
    for (const level of [1, 4, 7, 10, 16, 20]) {
      expect(spellSlotsByLevel(investigator, level, 4)).toEqual(
        spellSlotsByLevel(alchemist, level, 4),
      );
    }
  });

  it("L7 alchemist with Int mod +4: base 4/3/1 at extract levels 1-3, plus bonus spells from the ability score", () => {
    const alchemist = casterModelFor("alchemist")!;
    const slots = new Map(spellSlotsByLevel(alchemist, 7, 4).map((s) => [s.level, s]));
    expect(slots.get(1)).toEqual({ level: 1, base: 4, bonus: 1, total: 5 }); // (4-1)/4+1 = 1
    expect(slots.get(2)).toEqual({ level: 2, base: 3, bonus: 1, total: 4 }); // (4-2)/4+1 = 1
    expect(slots.get(3)).toEqual({ level: 3, base: 1, bonus: 1, total: 2 }); // (4-3)/4+1 = 1
    expect(slots.has(4)).toBe(false); // not accessible yet at class level 7
  });
});

describe("casterModelFor() — warpriest", () => {
  it("prepares from the full class list, wis-based, grants all orisons for free", () => {
    const m = casterModelFor("warpriest");
    expect(m).toBeDefined();
    expect(m!.preparation).toBe("prepared");
    expect(m!.ability).toBe("wis");
    expect(m!.progression).toBe("warpriest");
    expect(m!.grantsAllCantrips).toBe(true);
    expect(m!.preparesFromClassList).toBe(true);
  });

  it("level-1 warpriest can access spell levels 0-1 only", () => {
    const m = casterModelFor("warpriest")!;
    expect(accessibleSpellLevels(m, 1)).toEqual([0, 1]);
  });

  it("level-1 warpriest orisons come from the class spell list", () => {
    const list = grantedCantrips(ref, "warpriest");
    expect(list.length).toBeGreaterThan(0);
    const expected = ref.spellLists["warpriest"]![0]!;
    expect(list.map((c) => c.id).sort()).toEqual([...expected].sort());
  });
});

describe("casterModelFor() — hunter", () => {
  it("returns a spontaneous/wis model reusing the bard progression tables", () => {
    const m = casterModelFor("hunter");
    expect(m).toBeDefined();
    expect(m!.preparation).toBe("spontaneous");
    expect(m!.ability).toBe("wis");
    expect(m!.progression).toBe("bard");
    expect(m!.knownProgression).toBe("bard");
    expect(m!.grantsAllCantrips).toBe(false);
    expect(m!.preparesFromClassList).toBe(false);
  });

  it("level-4 hunter spells-known limits: 6 orisons, 4 first-level, 2 second-level", () => {
    const m = casterModelFor("hunter")!;
    const limits = spellsKnownLimitsByLevel(m, 4);
    expect(limits.find((l) => l.level === 0)!.limit).toBe(6);
    expect(limits.find((l) => l.level === 1)!.limit).toBe(4);
    expect(limits.find((l) => l.level === 2)!.limit).toBe(2);
  });
});

describe("casterModelFor() — bloodrager", () => {
  it("returns a spontaneous/cha model with its own 4-level progression, no cantrips", () => {
    const m = casterModelFor("bloodrager");
    expect(m).toBeDefined();
    expect(m!.preparation).toBe("spontaneous");
    expect(m!.ability).toBe("cha");
    expect(m!.progression).toBe("bloodrager");
    expect(m!.knownProgression).toBe("bloodrager");
    expect(m!.grantsAllCantrips).toBe(false);
    expect(m!.preparesFromClassList).toBe(false);
  });

  it("levels 1-3: no accessible spell levels at all (casting hasn't started)", () => {
    const m = casterModelFor("bloodrager")!;
    expect(accessibleSpellLevels(m, 1)).toEqual([]);
    expect(accessibleSpellLevels(m, 3)).toEqual([]);
  });

  it("level 4: exactly spell level 1 becomes accessible (the late-start boundary)", () => {
    const m = casterModelFor("bloodrager")!;
    expect(accessibleSpellLevels(m, 4)).toEqual([1]);
    const limits = spellsKnownLimitsByLevel(m, 4);
    expect(limits).toEqual([{ level: 1, limit: 2 }]);
  });

  it("level 20: accessible spell levels cap at 4th", () => {
    const m = casterModelFor("bloodrager")!;
    expect(accessibleSpellLevels(m, 20)).toEqual([1, 2, 3, 4]);
  });
});

describe("casterModelFor() — antipaladin (mirrors paladin)", () => {
  it("returns a prepared/cha model with the paladin-shaped quarter-caster progression, no cantrips", () => {
    const m = casterModelFor("antipaladin");
    expect(m).toBeDefined();
    expect(m!.preparation).toBe("prepared");
    expect(m!.ability).toBe("cha");
    expect(m!.progression).toBe("antipaladin");
    expect(m!.grantsAllCantrips).toBe(false);
    expect(m!.preparesFromClassList).toBe(true);
  });

  it("no accessible spell levels before 4th (same late start as paladin/ranger)", () => {
    const m = casterModelFor("antipaladin")!;
    expect(accessibleSpellLevels(m, 1)).toEqual([]);
    expect(accessibleSpellLevels(m, 3)).toEqual([]);
  });

  it("accessible spell levels exactly match paladin's at every spot-checked level (reused table)", () => {
    const antipaladin = casterModelFor("antipaladin")!;
    const paladin = casterModelFor("paladin")!;
    for (const level of [4, 9, 13, 20]) {
      expect(accessibleSpellLevels(antipaladin, level)).toEqual(
        accessibleSpellLevels(paladin, level),
      );
      expect(spellSlotsByLevel(antipaladin, level, 3)).toEqual(
        spellSlotsByLevel(paladin, level, 3),
      );
    }
  });

  it("caps at 4th-level spells even at L20 (quarter-caster ceiling)", () => {
    const m = casterModelFor("antipaladin")!;
    expect(accessibleSpellLevels(m, 20)).toEqual([1, 2, 3, 4]);
  });

  it("has a vendored spell list (antipaladin) distinct from paladin's", () => {
    expect(ref.spellLists["antipaladin"]).toBeDefined();
    expect(ref.spellLists["antipaladin"]).not.toBe(ref.spellLists["paladin"]);
  });
});

describe("casterModelFor() — mesmerist, occultist, spiritualist (Occult Adventures, psychic, bard-shaped)", () => {
  it("mesmerist: spontaneous/cha, own progression tag, cantrips (knacks) not granted for free", () => {
    const m = casterModelFor("mesmerist");
    expect(m).toBeDefined();
    expect(m!.preparation).toBe("spontaneous");
    expect(m!.ability).toBe("cha");
    expect(m!.progression).toBe("mesmerist");
    expect(m!.knownProgression).toBe("mesmerist");
    expect(m!.grantsAllCantrips).toBe(false);
    expect(m!.preparesFromClassList).toBe(false);
  });

  it("occultist: spontaneous/int, own progression tag, NO knownProgression (implement-gated known list)", () => {
    const m = casterModelFor("occultist");
    expect(m).toBeDefined();
    expect(m!.preparation).toBe("spontaneous");
    expect(m!.ability).toBe("int");
    expect(m!.progression).toBe("occultist");
    expect(m!.knownProgression).toBeUndefined();
    expect(m!.grantsAllCantrips).toBe(false);
    expect(m!.preparesFromClassList).toBe(false);
  });

  it("spiritualist: spontaneous/wis (not cha, unlike most spontaneous casters here), own progression tag", () => {
    const m = casterModelFor("spiritualist");
    expect(m).toBeDefined();
    expect(m!.preparation).toBe("spontaneous");
    expect(m!.ability).toBe("wis");
    expect(m!.progression).toBe("spiritualist");
    expect(m!.knownProgression).toBe("spiritualist");
    expect(m!.grantsAllCantrips).toBe(false);
    expect(m!.preparesFromClassList).toBe(false);
  });

  it("L1 known-spells limits match bard's shape for mesmerist/spiritualist (4 knacks, 2 first-level)", () => {
    for (const tag of ["mesmerist", "spiritualist"]) {
      const m = casterModelFor(tag)!;
      const limits = spellsKnownLimitsByLevel(m, 1);
      expect(limits.find((l) => l.level === 0)!.limit).toBe(4);
      expect(limits.find((l) => l.level === 1)!.limit).toBe(2);
      expect(limits.find((l) => l.level === 2)).toBeUndefined();
    }
  });

  it("occultist has no known-spell limits at any level (no knownProgression set)", () => {
    const m = casterModelFor("occultist")!;
    expect(spellsKnownLimitsByLevel(m, 1)).toEqual([]);
    expect(spellsKnownLimitsByLevel(m, 20)).toEqual([]);
  });

  it("L10 per-day slots + known limits match bard's shape for all three", () => {
    for (const tag of ["mesmerist", "occultist", "spiritualist"]) {
      const m = casterModelFor(tag)!;
      const slots = new Map(spellSlotsByLevel(m, 10, 0).map((s) => [s.level, s.base]));
      expect(slots.get(1)).toBe(5);
      expect(slots.get(2)).toBe(4);
      expect(slots.get(3)).toBe(3);
      expect(slots.get(4)).toBe(1);
    }
    for (const tag of ["mesmerist", "spiritualist"]) {
      const m = casterModelFor(tag)!;
      const limits = new Map(spellsKnownLimitsByLevel(m, 10).map((l) => [l.level, l.limit]));
      expect(limits.get(1)).toBe(5);
      expect(limits.get(2)).toBe(5);
      expect(limits.get(3)).toBe(4);
      expect(limits.get(4)).toBe(2);
    }
  });

  it("caps at 6th-level spells for all three; level 0 is absent from accessibleSpellLevels", () => {
    for (const tag of ["mesmerist", "occultist", "spiritualist"]) {
      const m = casterModelFor(tag)!;
      expect(accessibleSpellLevels(m, 20)).toEqual([1, 2, 3, 4, 5, 6]);
    }
  });

  it("each class appears in the builder's caster flow: casterClassesOf recognises it via its vendored spell list", () => {
    for (const tag of ["mesmerist", "occultist", "spiritualist"]) {
      const doc = {
        identity: { name: "Test", race: "", classes: [{ tag, level: 5 }] },
      } as unknown as Parameters<typeof casterClassesOf>[0];
      expect(casterClassesOf(doc, ref)).toEqual([{ tag, level: 5 }]);
      expect(ref.spellLists[tag]).toBeDefined();
      expect(Object.keys(ref.spellLists[tag]!).length).toBeGreaterThan(0);
    }
  });
});

describe("spellsPanelVisible()", () => {
  function doc(over: {
    classes?: { tag: string; level: number }[];
    known?: string[];
    byClass?: Record<string, { known: string[] }>;
    prepared?: unknown[];
  }): Parameters<typeof spellsPanelVisible>[0] {
    return {
      identity: { name: "Test", race: "", classes: over.classes ?? [] },
      build: { spells: { known: over.known ?? [], byClass: over.byClass } },
      live: over.prepared ? { spells: { prepared: over.prepared } } : {},
    } as unknown as Parameters<typeof spellsPanelVisible>[0];
  }

  it("hidden for a fighter — no caster class, no spell state", () => {
    expect(spellsPanelVisible(doc({ classes: [{ tag: "fighter", level: 5 }] }), ref)).toBe(false);
  });

  it("hidden for a classless blank document", () => {
    expect(spellsPanelVisible(doc({}), ref)).toBe(false);
  });

  it("visible for any class with a spell list", () => {
    expect(spellsPanelVisible(doc({ classes: [{ tag: "wizard", level: 1 }] }), ref)).toBe(true);
  });

  it("visible for a fighter/wizard multiclass", () => {
    const d = doc({
      classes: [
        { tag: "fighter", level: 5 },
        { tag: "wizard", level: 1 },
      ],
    });
    expect(spellsPanelVisible(d, ref)).toBe(true);
  });

  it("stays visible when the caster class is gone but known spells linger", () => {
    const d = doc({ classes: [{ tag: "fighter", level: 5 }], known: ["spell-id"] });
    expect(spellsPanelVisible(d, ref)).toBe(true);
  });

  it("stays visible for stranded per-class known spells", () => {
    const d = doc({ classes: [], byClass: { wizard: { known: ["spell-id"] } } });
    expect(spellsPanelVisible(d, ref)).toBe(true);
  });

  it("an empty byClass record doesn't keep the panel alive", () => {
    const d = doc({ classes: [{ tag: "fighter", level: 5 }], byClass: { wizard: { known: [] } } });
    expect(spellsPanelVisible(d, ref)).toBe(false);
  });

  it("stays visible for stranded prepared spells", () => {
    const d = doc({ classes: [], prepared: [{ spellId: "x", level: 1 }] });
    expect(spellsPanelVisible(d, ref)).toBe(true);
  });
});

describe("channelSpellLine() (PF1's name-defined cure/inflict/summon-nature's-ally spell lines)", () => {
  it("matches every 'Cure ...' spell up to maxLevel, never 'Secure Shelter' or 'Obscure Object'", () => {
    const names = channelSpellLine(ref, "cure", 4).map((s) => s.name);
    expect(names).toContain("Cure Light Wounds");
    expect(names).toContain("Cure Critical Wounds");
    expect(names).not.toContain("Cure Light Wounds, Mass"); // 5th level, above maxLevel 4
    expect(names).not.toContain("Secure Shelter");
    expect(names).not.toContain("Obscure Object");
  });

  it("matches every 'Inflict ...' spell up to maxLevel", () => {
    const names = channelSpellLine(ref, "inflict", 2).map((s) => s.name);
    expect(names).toContain("Inflict Light Wounds");
    expect(names).toContain("Inflict Moderate Wounds");
    expect(names).not.toContain("Inflict Serious Wounds"); // 3rd level
  });

  it("matches Summon Nature's Ally I-N up to maxLevel", () => {
    const names = channelSpellLine(ref, "summonNature", 3).map((s) => s.name);
    expect(names).toEqual([
      "Summon Nature's Ally I",
      "Summon Nature's Ally II",
      "Summon Nature's Ally III",
    ]);
  });
});

describe("oracleChannelSpellsKnown() (APG/CRB oracle 'Spells' cure/inflict grant)", () => {
  it("returns [] when the choice hasn't been made yet", () => {
    expect(oracleChannelSpellsKnown(ref, undefined, 10)).toEqual([]);
  });

  it("a level-1 oracle who chose cure knows Cure Light Wounds already", () => {
    const names = oracleChannelSpellsKnown(ref, "cure", 1).map((s) => s.name);
    expect(names).toContain("Cure Light Wounds");
    expect(names).not.toContain("Cure Moderate Wounds"); // 2nd level, not yet accessible
  });

  it("scales up with oracle level, gated by what she can actually cast", () => {
    // Oracle reuses the sorcerer's spells-per-day table: 2nd-level access
    // starts at class level 4, 3rd at level 6, 4th at level 8.
    const atFive = oracleChannelSpellsKnown(ref, "inflict", 5).map((s) => s.name);
    expect(atFive).toContain("Inflict Light Wounds");
    expect(atFive).toContain("Inflict Moderate Wounds");
    expect(atFive).not.toContain("Inflict Serious Wounds"); // 3rd level — not yet at oracle 5

    const atSix = oracleChannelSpellsKnown(ref, "inflict", 6).map((s) => s.name);
    expect(atSix).toContain("Inflict Serious Wounds");
    expect(atSix).not.toContain("Inflict Critical Wounds"); // 4th level — not yet at oracle 6
  });
});
