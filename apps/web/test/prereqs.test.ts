import { describe, expect, it } from "bun:test";

import { compute } from "@pf1/engine";
import { loadRefData } from "@pf1/data-pipeline";

import { createEmptyDoc, setRace } from "../src/model/doc.js";
import {
  buildPrereqContext,
  evaluatePrereqs,
  prereqVerdicts,
  unqualifiedSelectedFeats,
  type PrereqContext,
} from "../src/model/prereqs.js";

const ref = loadRefData();

function featByName(name: string) {
  const entry = Object.entries(ref.feats).find(([, f]) => f.name === name);
  if (!entry) throw new Error(`feat not found: ${name}`);
  return entry[1];
}

/** A baseline context: strong abilities, BAB 1, no feats selected, no caster kinds. */
function ctx(over: Partial<PrereqContext> = {}): PrereqContext {
  return {
    abilityTotals: { str: 16, dex: 16, con: 14, int: 16, wis: 12, cha: 10 },
    bab: 1,
    casterLevel: 0,
    characterLevel: 1,
    casterKinds: new Set(),
    selectedFeats: new Set<string>(),
    refData: ref,
    ...over,
  };
}

describe("feat prereq gating", () => {
  it("BLOCKS a feat whose structured prerequisite (a required feat) is unmet", () => {
    // Cleave requires Power Attack (a structured @UUID feat prereq) + Str 13 + BAB 1.
    const cleave = featByName("Cleave");
    const res = evaluatePrereqs(cleave, ctx()); // Power Attack not selected
    expect(res.blocked).toBe(true);
    const powerAttackCheck = res.checks.find((c) => c.label === "Power Attack");
    expect(powerAttackCheck?.met).toBe(false);
  });

  it("ALLOWS a feat once every structured prerequisite is met", () => {
    const powerAttack = featByName("Power Attack");
    const cleave = featByName("Cleave");
    const res = evaluatePrereqs(cleave, ctx({ selectedFeats: new Set([powerAttack.id]) }));
    expect(res.blocked).toBe(false);
    expect(res.checks.every((c) => c.met)).toBe(true);
  });

  it("issue #49: suppresses the prose warning once every fragment is covered by a MET structured check", () => {
    // Cleave's prereqText is "Str 13, Power Attack, base attack bonus +1." —
    // every fragment maps 1:1 to a structured check (ability, feat, BAB).
    // Once all three are met, the redundant prose warning should disappear
    // entirely rather than sit next to three ✓ checks looking contradictory.
    const powerAttack = featByName("Power Attack");
    const cleave = featByName("Cleave");
    const res = evaluatePrereqs(cleave, ctx({ selectedFeats: new Set([powerAttack.id]) }));
    expect(res.blocked).toBe(false);
    expect(res.checks.length).toBeGreaterThan(0);
    expect(res.checks.every((c) => c.met)).toBe(true);
    expect(res.softText).toBeUndefined();
    expect(res.warn).toBe(false);
  });

  it("issue #49: Dodge shows a ✓ Dex 13 check with NO redundant 'Dex 13' prose warning once met", () => {
    // Reproduces the reported bug verbatim: Dodge's prereqText is "Dex 13."
    // and its only structured prereq is the same Dex 13 ability minimum.
    const dodge = featByName("Dodge");
    const res = evaluatePrereqs(dodge, ctx()); // baseline ctx has dex 16
    expect(res.checks).toEqual([{ label: "DEX 13", met: true }]);
    expect(res.softText).toBeUndefined();
    expect(res.warn).toBe(false);
  });

  it("issue #251: Dodge drops the prose duplicate when Dex 13 is unmet (the ✗ check explains it)", () => {
    const dodge = featByName("Dodge");
    const res = evaluatePrereqs(
      dodge,
      ctx({ abilityTotals: { str: 10, dex: 10, con: 10, int: 10, wis: 10, cha: 10 } }),
    );
    expect(res.checks).toEqual([{ label: "DEX 13", met: false }]);
    expect(res.blocked).toBe(true);
    expect(res.softText).toBeUndefined();
    expect(res.warn).toBe(false);
  });

  it("issue #251: Selective Channeling keeps only the prose no check explains", () => {
    // prereqText is "Cha 13, channel energy class feature." — the CHA fragment
    // is the structured check, so only the class feature stays as a manual
    // check, whether the CHA minimum passes or fails.
    const selective = featByName("Selective Channeling");
    const strongCha = { str: 10, dex: 10, con: 10, int: 10, wis: 10, cha: 15 };
    const met = evaluatePrereqs(selective, ctx({ abilityTotals: strongCha }));
    expect(met.checks).toEqual([{ label: "CHA 13", met: true }]);
    expect(met.softText).toBe("channel energy class feature.");
    expect(met.warn).toBe(true);
    expect(met.blocked).toBe(false);

    const weakCha = { ...strongCha, cha: 10 };
    const unmet = evaluatePrereqs(selective, ctx({ abilityTotals: weakCha }));
    expect(unmet.checks).toEqual([{ label: "CHA 13", met: false }]);
    expect(unmet.softText).toBe("channel energy class feature.");
    expect(unmet.blocked).toBe(true);
  });

  it("issue #49: Mobility strips BOTH covered fragments (Dex 13 ability + Dodge feat) once met", () => {
    const dodge = featByName("Dodge");
    const mobility = featByName("Mobility");
    const res = evaluatePrereqs(mobility, ctx({ selectedFeats: new Set([dodge.id]) }));
    expect(res.checks.every((c) => c.met)).toBe(true);
    expect(res.softText).toBeUndefined();
    expect(res.warn).toBe(false);
  });

  it("issue #49: Improved Critical keeps the UNRECOGNIZED 'Proficient with weapon' fragment but drops the covered BAB +8 one", () => {
    // prereqText is "Proficient with weapon, base attack bonus +8." — only the
    // BAB fragment maps to a structured signal; "Proficient with weapon" has
    // no structured equivalent anywhere and must never be silently dropped.
    const improvedCritical = featByName("Improved Critical");
    const res = evaluatePrereqs(improvedCritical, ctx({ bab: 8 }));
    expect(res.checks).toEqual([{ label: "BAB +8", met: true }]);
    expect(res.softText).toBe("Proficient with weapon.");
    expect(res.warn).toBe(true);
  });

  it("BLOCKS on an unmet ability minimum", () => {
    const powerAttack = featByName("Power Attack"); // needs Str 13
    const res = evaluatePrereqs(
      powerAttack,
      ctx({ abilityTotals: { str: 10, dex: 12, con: 12, int: 10, wis: 10, cha: 10 } }),
    );
    expect(res.blocked).toBe(true);
    expect(res.checks.find((c) => c.label.startsWith("STR"))?.met).toBe(false);
  });

  it("WARNS (but does not block) when prereqs are only free text", () => {
    // Mounted Combat's only prereq ("Ride 1 rank") is prose — no structured signals.
    const mounted = featByName("Mounted Combat");
    const res = evaluatePrereqs(mounted, ctx());
    expect(res.blocked).toBe(false);
    expect(res.warn).toBe(true);
    expect(res.checks).toHaveLength(0);
    expect(res.softText).toBeTruthy();
  });
});

describe("prereqVerdicts() — wording that carries the verdict", () => {
  it("labels met, failed and manual lines without relying on color", () => {
    expect(
      prereqVerdicts({
        checks: [
          { label: "CHA 13", met: true },
          { label: "Fighter level 4", met: true, via: "Martial Training" },
          { label: "BAB +6", met: false },
        ],
        softText: "channel energy class feature.",
      }),
    ).toEqual([
      { kind: "met", mark: "✓", text: "CHA 13" },
      { kind: "met", mark: "✓", text: "Fighter level 4 (via Martial Training)" },
      { kind: "unmet", mark: "✗", text: "BAB +6" },
      { kind: "manual", mark: "Check:", text: "channel energy class feature." },
    ]);
  });

  it("has no manual line when every requirement is structured", () => {
    expect(prereqVerdicts({ checks: [{ label: "Dodge", met: true }] })).toEqual([
      { kind: "met", mark: "✓", text: "Dodge" },
    ]);
    expect(prereqVerdicts({ checks: [] })).toEqual([]);
  });
});

describe("issue #108: character level + plain-text feat-name prereqs", () => {
  it("BLOCKS a feat on an unmet character-level minimum", () => {
    // Inner Breath: "Character level 11th, sylph." -- character level is the
    // feat's only structured signal (sylph is a race, stays prose).
    const innerBreath = featByName("Inner Breath");
    const res = evaluatePrereqs(innerBreath, ctx({ characterLevel: 5 }));
    expect(res.blocked).toBe(true);
    expect(res.checks).toEqual([{ label: "Character level 11", met: false }]);
  });

  it("ALLOWS a feat once character level is met, and drops the now-redundant prose warning", () => {
    const innerBreath = featByName("Inner Breath");
    const res = evaluatePrereqs(innerBreath, ctx({ characterLevel: 11 }));
    expect(res.blocked).toBe(false);
    expect(res.checks).toEqual([{ label: "Character level 11", met: true }]);
    // "sylph" has no structured equivalent, so the soft warning survives.
    expect(res.softText).toBe("sylph.");
    expect(res.warn).toBe(true);
  });

  it("Restorative Vigor: ability + plain-text feat name + character level all structure together", () => {
    // prereqText is "Con 15, Combat Vigor, character level 8th." -- "Combat
    // Vigor" is matched by NAME (not a `@UUID` link) via the data-pipeline's
    // resolveNamedFeatPrereqs post-pass.
    const combatVigor = featByName("Combat Vigor");
    const restorativeVigor = featByName("Restorative Vigor");
    const res = evaluatePrereqs(
      restorativeVigor,
      ctx({
        abilityTotals: { str: 10, dex: 10, con: 15, int: 10, wis: 10, cha: 10 },
        characterLevel: 8,
        selectedFeats: new Set([combatVigor.id]),
      }),
    );
    expect(res.blocked).toBe(false);
    expect(res.checks.every((c) => c.met)).toBe(true);
    expect(res.checks).toHaveLength(3);
    // Every prereqText fragment maps to a met structured check -- no residual
    // soft warning.
    expect(res.softText).toBeUndefined();
    expect(res.warn).toBe(false);
  });

  it("Restorative Vigor BLOCKS when the by-name-matched feat (Combat Vigor) isn't selected", () => {
    const restorativeVigor = featByName("Restorative Vigor");
    const res = evaluatePrereqs(
      restorativeVigor,
      ctx({
        abilityTotals: { str: 10, dex: 10, con: 15, int: 10, wis: 10, cha: 10 },
        characterLevel: 8,
      }),
    );
    expect(res.blocked).toBe(true);
    const combatVigorCheck = res.checks.find((c) => c.label === "Combat Vigor");
    expect(combatVigorCheck?.met).toBe(false);
  });
});

describe("issue #108: 'or'-joined @UUID feat refs (featsAnyOf)", () => {
  it("Improvised Weapon Mastery: ALLOWS with only Catch Off-Guard selected (not Throw Anything)", () => {
    const catchOffGuard = featByName("Catch Off-Guard");
    const mastery = featByName("Improvised Weapon Mastery");
    const res = evaluatePrereqs(
      mastery,
      ctx({ bab: 8, selectedFeats: new Set([catchOffGuard.id]) }),
    );
    expect(res.blocked).toBe(false);
    expect(res.checks.every((c) => c.met)).toBe(true);
  });

  it("Improvised Weapon Mastery: ALLOWS with only Throw Anything selected (the other branch)", () => {
    const throwAnything = featByName("Throw Anything");
    const mastery = featByName("Improvised Weapon Mastery");
    const res = evaluatePrereqs(
      mastery,
      ctx({ bab: 8, selectedFeats: new Set([throwAnything.id]) }),
    );
    expect(res.blocked).toBe(false);
  });

  it("Improvised Weapon Mastery: BLOCKS with neither Catch Off-Guard nor Throw Anything selected", () => {
    const mastery = featByName("Improvised Weapon Mastery");
    const res = evaluatePrereqs(mastery, ctx({ bab: 8 }));
    expect(res.blocked).toBe(true);
    const group = res.checks.find((c) => c.label.includes("Catch Off-Guard"));
    expect(group?.met).toBe(false);
  });

  it("Aligned Crafting: ALLOWS with only Craft Wondrous Item selected (not Craft Magic Arms and Armor)", () => {
    const craftWondrousItem = featByName("Craft Wondrous Item");
    const alignedCrafting = featByName("Aligned Crafting");
    const res = evaluatePrereqs(
      alignedCrafting,
      ctx({ selectedFeats: new Set([craftWondrousItem.id]) }),
    );
    expect(res.blocked).toBe(false);
  });

  it("Aligned Crafting: BLOCKS with neither crafting feat selected", () => {
    const alignedCrafting = featByName("Aligned Crafting");
    const res = evaluatePrereqs(alignedCrafting, ctx());
    expect(res.blocked).toBe(true);
  });

  it("negative: an 'and'-joined @UUID feat pair stays all-required (Cleave still needs Power Attack)", () => {
    // Cleave's structured prereq is a flat AND (Power Attack + Str 13 + BAB
    // 1), not an alternative — a genuine AND stays all-required.
    const cleave = featByName("Cleave");
    const res = evaluatePrereqs(cleave, ctx()); // Power Attack not selected
    expect(res.blocked).toBe(true);
  });
});

describe("casterType prerequisite (e.g. Arcane Strike's 'ability to cast arcane spells')", () => {
  it("ALLOWS Arcane Strike for a character with an arcane caster kind", () => {
    const arcaneStrike = featByName("Arcane Strike");
    const res = evaluatePrereqs(arcaneStrike, ctx({ casterKinds: new Set(["arcane"]) }));
    expect(res.blocked).toBe(false);
    expect(res.checks).toEqual([{ label: "Ability to cast arcane spells", met: true }]);
    // The whole prereqText ("Ability to cast arcane spells.") is covered by
    // the met structured check, so no redundant prose warning survives.
    expect(res.softText).toBeUndefined();
    expect(res.warn).toBe(false);
  });

  it("BLOCKS Arcane Strike for a divine-only caster", () => {
    const arcaneStrike = featByName("Arcane Strike");
    const res = evaluatePrereqs(arcaneStrike, ctx({ casterKinds: new Set(["divine"]) }));
    expect(res.blocked).toBe(true);
    expect(res.checks).toEqual([{ label: "Ability to cast arcane spells", met: false }]);
    expect(res.softText).toBeUndefined();
  });

  it("BLOCKS Arcane Strike for a non-caster", () => {
    const arcaneStrike = featByName("Arcane Strike");
    const res = evaluatePrereqs(arcaneStrike, ctx());
    expect(res.blocked).toBe(true);
    expect(res.checks).toEqual([{ label: "Ability to cast arcane spells", met: false }]);
  });
});

describe("unqualifiedSelectedFeats() — issue #9 (retained feat whose prereq was removed)", () => {
  it("flags a selected feat once its required feat is no longer selected", () => {
    const powerAttack = featByName("Power Attack");
    const cleave = featByName("Cleave");
    // Cleave was added while Power Attack was selected; Power Attack was then
    // removed — Cleave stays in build.feats, but its structured prereq is
    // unmet again.
    const context = ctx({ selectedFeats: new Set() }); // Power Attack no longer selected
    expect(unqualifiedSelectedFeats([cleave.id], context)).toEqual([cleave.id]);
    // Power Attack itself (Str 13, met by the baseline ctx()) is still fine —
    // only the dependent (Cleave) is flagged.
    expect(unqualifiedSelectedFeats([powerAttack.id, cleave.id], context)).toEqual([cleave.id]);
  });

  it("does not flag a feat whose prereqs are still met", () => {
    const powerAttack = featByName("Power Attack");
    const cleave = featByName("Cleave");
    const context = ctx({ selectedFeats: new Set([powerAttack.id]) });
    expect(unqualifiedSelectedFeats([cleave.id], context)).toEqual([]);
  });

  it("does not flag a feat with only prose prereqs (never structurally blocked)", () => {
    const mounted = featByName("Mounted Combat");
    expect(unqualifiedSelectedFeats([mounted.id], ctx())).toEqual([]);
  });

  it("respects the ranger combat-style bypass — a waived feat is never flagged", () => {
    // Cleave's prereqs (Power Attack, Str 13, BAB +1) are unmet, but bypassed
    // via the combat-style slug set — same waiver evaluatePrereqs applies.
    const cleave = featByName("Cleave");
    const context = ctx({
      selectedFeats: new Set(),
      bypassBlockedSlugs: new Set(["cleave"]),
    });
    expect(unqualifiedSelectedFeats([cleave.id], context)).toEqual([]);
  });

  it("ignores an id with no matching feat in RefData", () => {
    expect(unqualifiedSelectedFeats(["not-a-real-feat-id"], ctx())).toEqual([]);
  });
});

describe("race prerequisites", () => {
  function raceId(name: string): string {
    const entry = Object.entries(ref.races).find(([, r]) => r.name === name);
    if (!entry) throw new Error(`race not found: ${name}`);
    return entry[0];
  }

  /** The `raceIdentity` set `buildPrereqContext` derives for a named race. */
  function identityFor(name: string): ReadonlySet<string> {
    const doc = setRace(createEmptyDoc("race-prereq-test"), raceId(name));
    return buildPrereqContext(doc, compute(doc, ref), ref).raceIdentity!;
  }

  /** Baseline context with every ability high enough that only race can block. */
  function raceCtx(race?: string): PrereqContext {
    return ctx({
      abilityTotals: { str: 16, dex: 16, con: 14, int: 16, wis: 16, cha: 14 },
      raceIdentity: race ? identityFor(race) : undefined,
    });
  }

  it("BLOCKS a racial feat for the wrong race", () => {
    // Keen Scent: "Wis 13, half-orc or orc."
    const res = evaluatePrereqs(featByName("Keen Scent"), raceCtx("Elf"));
    expect(res.blocked).toBe(true);
    expect(res.checks.find((c) => c.label === "Half-Orc or Orc")?.met).toBe(false);
  });

  it("ALLOWS the same feat for a race the prerequisite names", () => {
    const res = evaluatePrereqs(featByName("Keen Scent"), raceCtx("Orc"));
    expect(res.blocked).toBe(false);
    expect(res.checks.find((c) => c.label === "Half-Orc or Orc")?.met).toBe(true);
  });

  it("qualifies a half-orc for orc feats and a half-elf for elf feats (creature subtypes)", () => {
    // "Half-elves count as both elves and humans for any effect related to race."
    // The same rule holds for half-orcs; the doc's creature subtypes carry it.
    const orcFeat = featByName("Keen Scent"); // half-orc or orc
    expect(evaluatePrereqs(orcFeat, raceCtx("Half-Orc")).blocked).toBe(false);
    // Attuned to the Wild: "Elf."
    const elfFeat = featByName("Attuned to the Wild");
    expect(evaluatePrereqs(elfFeat, raceCtx("Half-Elf")).blocked).toBe(false);
    expect(evaluatePrereqs(elfFeat, raceCtx("Dwarf")).blocked).toBe(true);
  });

  it("qualifies a drow for elf feats (elf subtype), but not an elf for drow feats", () => {
    const elfFeat = featByName("Attuned to the Wild");
    expect(evaluatePrereqs(elfFeat, raceCtx("Drow")).blocked).toBe(false);
    // Umbral Scion's race fragment is "drow"; an elf is not a drow.
    const drowFeat = featByName("Umbral Scion");
    const res = evaluatePrereqs(drowFeat, raceCtx("Elf"));
    expect(res.checks.find((c) => c.label === "Drow")?.met).toBe(false);
  });

  it("drops the prose warning once the race requirement is met", () => {
    // Crowd of Bullies' whole prereq text is "Half-orc." — a met race check
    // covers it, so nothing should remain to warn about.
    const res = evaluatePrereqs(featByName("Crowd of Bullies"), raceCtx("Half-Orc"));
    expect(res.blocked).toBe(false);
    expect(res.warn).toBe(false);
    expect(res.softText).toBeUndefined();
  });

  it("never blocks when the doc's race can't be resolved", () => {
    // No raceIdentity at all (nothing chosen yet, or a stale id): the check is
    // skipped rather than failed, and the prose warning carries the requirement.
    const res = evaluatePrereqs(featByName("Keen Scent"), raceCtx());
    expect(res.blocked).toBe(false);
    expect(res.checks.some((c) => c.label === "Half-Orc or Orc")).toBe(false);
  });
});

describe("prerequisite stand-ins: class levels, virtual feats, ability scores", () => {
  function docWith(
    classes: { tag: string; level: number }[],
    over: { abilities?: Partial<Record<string, number>>; archetypes?: string[] } = {},
  ) {
    const base = createEmptyDoc("stand-in-prereq-test");
    return {
      ...base,
      identity: { ...base.identity, classes },
      abilities: { ...base.abilities, ...over.abilities },
      build: { ...base.build, archetypes: over.archetypes ?? [] },
    };
  }
  function contextFor(doc: ReturnType<typeof docWith>): PrereqContext {
    return buildPrereqContext(doc, compute(doc, ref), ref);
  }

  it("Weapon Specialization's fighter level 4th is a structured check a rogue fails", () => {
    const res = evaluatePrereqs(
      featByName("Weapon Specialization"),
      contextFor(docWith([{ tag: "rogue", level: 6 }])),
    );
    expect(res.checks.find((c) => c.label === "Fighter level 4")?.met).toBe(false);
    expect(res.blocked).toBe(true);
  });

  it("a brawler's Martial Training (ACG) meets it, and names the source", () => {
    const res = evaluatePrereqs(
      featByName("Weapon Specialization"),
      contextFor(docWith([{ tag: "brawler", level: 4 }])),
    );
    expect(res.checks.find((c) => c.label === "Fighter level 4")).toEqual({
      label: "Fighter level 4",
      met: true,
      via: "Martial Training",
    });
    // The met class-level fragment drops out of the prose warning.
    expect(res.softText).not.toContain("fighter level");
  });

  it("an Oxford-comma BAB-or-class group is met by its own class level", () => {
    // Pummeling Bully: "base attack bonus +9, brawler level 5th, or monk level 5th."
    const res = evaluatePrereqs(
      featByName("Pummeling Bully"),
      contextFor(docWith([{ tag: "brawler", level: 5 }])),
    );
    const check = res.checks.find((c) => c.label === "BAB +9 or Brawler level 5 or Monk level 5");
    expect(check).toEqual({ label: "BAB +9 or Brawler level 5 or Monk level 5", met: true });
    expect(res.softText ?? "").not.toMatch(/level 5th/);
  });

  it("Natural Mount (charger, APG) counts as Mounted Combat for Ride-By Attack", () => {
    const res = evaluatePrereqs(
      featByName("Ride-By Attack"),
      contextFor(docWith([{ tag: "cavalier", level: 1 }], { archetypes: ["cavalier:charger"] })),
    );
    expect(res.checks.find((c) => c.label === "Mounted Combat")).toEqual({
      label: "Mounted Combat",
      met: true,
      via: "Natural Mount",
    });
  });

  it("Brawler's Cunning (ACG) lets Int 10 meet Combat Expertise's Int 13", () => {
    const res = evaluatePrereqs(
      featByName("Combat Expertise"),
      contextFor(docWith([{ tag: "brawler", level: 1 }], { abilities: { int: 10 } })),
    );
    expect(res.blocked).toBe(false);
    expect(res.checks[0]).toEqual({ label: "INT 13", met: true, via: "Brawler's Cunning" });
  });

  it("without stand-ins (a companion), only a BAB alternative can meet a class-level group", () => {
    const res = evaluatePrereqs(featByName("Pummeling Bully"), ctx({ bab: 9 }));
    expect(
      res.checks.find((c) => c.label === "BAB +9 or Brawler level 5 or Monk level 5")?.met,
    ).toBe(true);
    expect(
      evaluatePrereqs(featByName("Weapon Specialization"), ctx({ bab: 20 })).checks.find(
        (c) => c.label === "Fighter level 4",
      )?.met,
    ).toBe(false);
  });

  it("a wizard's class-granted Scribe Scroll meets Scribe Spell Equation", () => {
    const doc = docWith([{ tag: "wizard", level: 1 }], { abilities: { int: 15 } });
    const res = evaluatePrereqs(featByName("Scribe Spell Equation"), contextFor(doc));
    expect(res.checks.find((c) => c.label === "Scribe Scroll")?.met).toBe(true);
  });
});
