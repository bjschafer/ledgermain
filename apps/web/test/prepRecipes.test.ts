/**
 * Preparation recipes (#246): save/plan/apply a prepared caster's named
 * loadout. Every fixture is hand-computed against the CRB spell tables and
 * the vendored data; `preparationContext` is the same pure context the
 * Prepare view derives, so these tests double as its contract.
 */

import { describe, expect, it } from "bun:test";

import { compute } from "@pf1/engine";
import { loadRefData } from "@pf1/data-pipeline";
import type { CharacterDoc, PrepRecipe } from "@pf1/schema";

import {
  addClass,
  createEmptyDoc,
  setClericDomains,
  setClassLevel,
  setWizardSchool,
  toggleFeat,
  toggleKnownSpell,
} from "../src/model/doc.js";
import {
  prepareDomainSpell,
  prepareSchoolSpell,
  prepareSpell,
  setExpendedAt,
} from "../src/model/preparedSpells.js";
import {
  applyRecipe,
  applyRecipesAfterRest,
  deleteRecipe,
  planRecipe,
  preparationContext,
  prepRecipes,
  renameRecipe,
  saveRecipe,
  updateRecipe,
} from "../src/model/prepRecipes.js";
import { restNewDay } from "../src/model/rest.js";

const ref = loadRefData();

function spellId(name: string): string {
  const entry = Object.entries(ref.spells).find(([, s]) => s.name === name);
  if (!entry) throw new Error(`spell not found: ${name}`);
  return entry[0];
}

function featId(name: string): string {
  const entry = Object.entries(ref.feats).find(([, f]) => f.name === name);
  if (!entry) throw new Error(`feat not found: ${name}`);
  return entry[0];
}

const FIREBALL = spellId("Fireball");
const MAGIC_MISSILE = spellId("Magic Missile");
const BLESS = spellId("Bless");
const BURNING_HANDS = spellId("Burning Hands");
const SLEEP = spellId("Sleep");

function fresh(): CharacterDoc {
  return createEmptyDoc("t");
}

/** A level-5 wizard with the classic blast kit in the spellbook. */
function wizardDoc(level = 5): CharacterDoc {
  let doc = setClassLevel(addClass(fresh(), "wizard"), "wizard", level);
  doc = toggleKnownSpell(doc, ref, FIREBALL, "wizard");
  doc = toggleKnownSpell(doc, ref, MAGIC_MISSILE, "wizard");
  doc = toggleKnownSpell(doc, ref, SLEEP, "wizard");
  return doc;
}

/** The pure preparation context for one caster, computed against `doc`. */
function ctxFor(doc: CharacterDoc, casterTag: string) {
  const sheet = compute(doc, ref);
  const ctx = preparationContext(doc, sheet, ref, casterTag);
  if (!ctx) throw new Error(`no context for ${casterTag}`);
  return ctx;
}

describe("save / rename / update / delete", () => {
  it("save copies the caster's loadout, multiplicity and metamagic included", () => {
    let doc = wizardDoc();
    doc = prepareSpell(doc, FIREBALL);
    doc = prepareSpell(doc, FIREBALL); // duplicates preserved
    doc = prepareSpell(doc, MAGIC_MISSILE, undefined, [{ slug: "empower-spell" }]);
    const saved = saveRecipe(doc, ref, "wizard", "Travel");

    expect(prepRecipes(saved)).toHaveLength(1);
    const recipe = prepRecipes(saved)[0]!;
    expect(recipe.name).toBe("Travel");
    expect(recipe.casterTag).toBe("wizard");
    expect(recipe.entries).toEqual([
      { spellId: FIREBALL },
      { spellId: FIREBALL },
      { spellId: MAGIC_MISSILE, metamagic: [{ slug: "empower-spell" }] },
    ]);
    // The recipe never references the live instances (a later unprepare
    // must not mutate the stored entries).
    const pruned = prepareSpell(saved, SLEEP);
    expect(prepRecipes(pruned)[0]!.entries).toEqual(recipe.entries);
  });

  it("save never copies expended state, and domain/school kinds persist", () => {
    let doc = setClassLevel(addClass(fresh(), "cleric"), "cleric", 5);
    doc = setClericDomains(doc, ["Fire"]);
    doc = prepareSpell(doc, BLESS);
    doc = prepareDomainSpell(doc, BURNING_HANDS);
    doc = setExpendedAt(doc, 0, true); // Bless is cast
    const recipe = saveRecipe(doc, ref, "cleric", "Dungeon").build.spells.recipes![0]!;
    expect(recipe.entries).toEqual([
      { spellId: BLESS },
      { spellId: BURNING_HANDS, kind: "domain" },
    ]);
  });

  it("rename keeps the id; delete removes exactly one; update overwrites from current", () => {
    let doc = wizardDoc();
    doc = prepareSpell(doc, FIREBALL);
    doc = saveRecipe(doc, ref, "wizard", "Travel");
    const id = prepRecipes(doc)[0]!.id;

    const renamed = renameRecipe(doc, id, "Dungeon");
    expect(prepRecipes(renamed)[0]!.name).toBe("Dungeon");
    expect(prepRecipes(renamed)[0]!.id).toBe(id);

    doc = saveRecipe(doc, ref, "wizard", "Second");
    expect(prepRecipes(doc)).toHaveLength(2);
    const updated = updateRecipe(doc, ref, id)!;
    expect(prepRecipes(updated)).toHaveLength(2);
    expect(prepRecipes(updated).find((r) => r.id === id)!.entries).toEqual([{ spellId: FIREBALL }]);

    const deleted = deleteRecipe(updated, id);
    expect(prepRecipes(deleted).map((r) => r.name)).toEqual(["Second"]);
    // Unknown ids are no-ops.
    expect(renameRecipe(deleted, "nope", "x")).toBe(deleted);
    expect(deleteRecipe(deleted, "nope")).toBe(deleted);
    expect(updateRecipe(deleted, ref, "nope")).toBeUndefined();
  });
});

describe("planRecipe: legality and capacity", () => {
  it("applies a plain loadout inside capacity", () => {
    let doc = wizardDoc();
    doc = prepareSpell(doc, FIREBALL);
    doc = prepareSpell(doc, MAGIC_MISSILE);
    const recipe = saveRecipe(doc, ref, "wizard", "Travel").build.spells.recipes![0]!;
    const plan = planRecipe(ctxFor(doc, "wizard"), ref, recipe);
    expect(plan.skippedCount).toBe(0);
    expect(plan.applicable).toHaveLength(2);
  });

  it("flags a spell removed from the spellbook: no longer in your spellbook", () => {
    let doc = wizardDoc();
    doc = prepareSpell(doc, FIREBALL);
    const recipe = saveRecipe(doc, ref, "wizard", "Travel").build.spells.recipes![0]!;
    // The spell leaves the spellbook after the recipe was saved.
    doc = toggleKnownSpell(doc, ref, FIREBALL, "wizard");
    const plan = planRecipe(ctxFor(doc, "wizard"), ref, recipe);
    expect(plan.skippedCount).toBe(1);
    expect(plan.outcomes[0]!.reason).toBe("no longer in your spellbook");
  });

  it("flags metamagic that now needs a higher slot than the caster reaches", () => {
    // Level 5 wizard reaches 3rd; an empowered fireball needs a 5th slot.
    let doc = wizardDoc(9); // reaches 5th, so it fits...
    doc = toggleFeat(doc, featId("Empower Spell"));
    doc = prepareSpell(doc, FIREBALL, undefined, [{ slug: "empower-spell" }]);
    const recipe = saveRecipe(doc, ref, "wizard", "Travel").build.spells.recipes![0]!;
    expect(planRecipe(ctxFor(doc, "wizard"), ref, recipe).skippedCount).toBe(0);

    // ...but the same recipe on a level-5 wizard cannot land.
    const lower = wizardDoc(5);
    const plan = planRecipe(ctxFor(lower, "wizard"), ref, recipe);
    expect(plan.skippedCount).toBe(1);
    expect(plan.outcomes[0]!.reason).toBe(
      `Fireball + Empower Spell needs a level-5 slot, you reach 3`,
    );
    expect(plan.outcomes[0]!.slotLevel).toBe(5);
  });

  it("flags a lost metamagic feat", () => {
    let doc = wizardDoc(9);
    doc = toggleFeat(doc, featId("Empower Spell"));
    doc = prepareSpell(doc, FIREBALL, undefined, [{ slug: "empower-spell" }]);
    const recipe = saveRecipe(doc, ref, "wizard", "Travel").build.spells.recipes![0]!;
    const stripped = {
      ...doc,
      build: { ...doc.build, feats: doc.build.feats.filter((f) => f !== featId("Empower Spell")) },
    };
    const plan = planRecipe(ctxFor(stripped, "wizard"), ref, recipe);
    expect(plan.skippedCount).toBe(1);
    expect(plan.outcomes[0]!.reason).toBe("Fireball no longer has Empower Spell");
  });

  it("respects one domain slot per level and reports a lost domain", () => {
    let doc = setClassLevel(addClass(fresh(), "cleric"), "cleric", 5);
    doc = setClericDomains(doc, ["Fire"]);
    doc = prepareDomainSpell(doc, BURNING_HANDS); // Fire L1
    doc = prepareDomainSpell(doc, FIREBALL); // Fire L3
    const recipe = saveRecipe(doc, ref, "cleric", "Travel").build.spells.recipes![0]!;
    expect(planRecipe(ctxFor(doc, "cleric"), ref, recipe).skippedCount).toBe(0);

    // Lose the Fire domain: every domain entry says why.
    doc = setClericDomains(doc, ["Air"]);
    const plan = planRecipe(ctxFor(doc, "cleric"), ref, recipe);
    expect(plan.skippedCount).toBe(2);
    expect(plan.outcomes[0]!.reason).toContain("no longer offered");
    expect(plan.outcomes[1]!.reason).toContain("no longer offered");
  });

  it("skips entries past a full level, in order, saying why", () => {
    // Level-1 wizard: one level-1 slot. Recipe asks for three level-1 spells.
    let doc = wizardDoc(1);
    doc = prepareSpell(doc, MAGIC_MISSILE);
    const recipe = saveRecipe(doc, ref, "wizard", "Overfull").build.spells.recipes![0]!;
    const padded: PrepRecipe = {
      ...recipe,
      entries: [{ spellId: MAGIC_MISSILE }, { spellId: SLEEP }, { spellId: MAGIC_MISSILE }],
    };
    const plan = planRecipe(ctxFor(doc, "wizard"), ref, padded);
    expect(plan.applicable.map((o) => o.spellId)).toEqual([MAGIC_MISSILE]);
    expect(plan.outcomes[1]!.reason).toContain("level 1 is full");
    expect(plan.outcomes[2]!.reason).toContain("level 1 is full");
  });

  it("reduced level: a spell the caster no longer reaches is skipped with the slot it needs", () => {
    let doc = wizardDoc(9);
    doc = prepareSpell(doc, FIREBALL); // level-3 slot
    const recipe = saveRecipe(doc, ref, "wizard", "Travel").build.spells.recipes![0]!;
    const reduced = wizardDoc(3); // reaches 2nd
    const plan = planRecipe(ctxFor(reduced, "wizard"), ref, recipe);
    expect(plan.skippedCount).toBe(1);
    expect(plan.outcomes[0]!.reason).toBe("needs a level-3 slot, you reach 2");
  });

  it("two casters: a recipe applies only to its own class", () => {
    let doc = wizardDoc(5);
    doc = addClass(doc, "cleric");
    doc = setClassLevel(doc, "cleric", 5);
    doc = setClericDomains(doc, ["Fire"]);
    doc = prepareSpell(doc, FIREBALL); // wizard (primary)
    doc = prepareSpell(doc, BLESS, "cleric"); // cleric, explicit classTag
    doc = prepareDomainSpell(doc, BURNING_HANDS, "cleric");

    const wizRecipe = saveRecipe(doc, ref, "wizard", "Blasts").build.spells.recipes![0]!;
    const clcRecipe = saveRecipe(doc, ref, "cleric", "Heals").build.spells.recipes![0]!;
    expect(wizRecipe.entries).toEqual([{ spellId: FIREBALL }]);
    expect(clcRecipe.entries).toEqual([
      { spellId: BLESS },
      { spellId: BURNING_HANDS, kind: "domain" },
    ]);

    // Apply replaces only the wizard's instances; the cleric's survive.
    const applied = applyRecipe(doc, ref, ctxFor(doc, "wizard"), wizRecipe);
    expect(applied.blockedBySpentSlots).toBe(false);
    const tags = applied.doc.live.spells!.prepared.map((p) => p.classTag ?? "wizard");
    expect(tags.sort()).toEqual(["cleric", "cleric", "wizard"]);
  });

  it("school slots: one per level, persisted in the recipe, refilled by apply", () => {
    // Evocation specialist. The school slot must be filled from the
    // spellbook (PF1 RAW), so Burning Hands is learned first.
    let doc = wizardDoc(5);
    doc = toggleKnownSpell(doc, ref, BURNING_HANDS, "wizard");
    doc = setWizardSchool(doc, "evo", ref);
    doc = prepareSchoolSpell(doc, BURNING_HANDS);
    const recipe = saveRecipe(doc, ref, "wizard", "Specialist").build.spells.recipes![0]!;
    expect(recipe.entries).toEqual([{ spellId: BURNING_HANDS, kind: "school" }]);

    const plan = planRecipe(ctxFor(doc, "wizard"), ref, recipe);
    expect(plan.skippedCount).toBe(0);

    // Dropping the specialty makes the school entry stale.
    const uni = setWizardSchool(doc, "uni", ref);
    const lost = planRecipe(ctxFor(uni, "wizard"), ref, recipe);
    expect(lost.skippedCount).toBe(1);
    expect(lost.outcomes[0]!.reason).toContain("school slot");

    // Two school entries at one level: the second is skipped.
    const padded: PrepRecipe = {
      ...recipe,
      entries: [...recipe.entries, { spellId: BURNING_HANDS, kind: "school" }],
    };
    const doubled = planRecipe(ctxFor(doc, "wizard"), ref, padded);
    expect(doubled.skippedCount).toBe(1);
    expect(doubled.outcomes[1]!.reason).toContain("school slot is filled");
  });

  it("a partially spent day blocks apply: spent slots must go through New day", () => {
    let doc = wizardDoc();
    doc = prepareSpell(doc, FIREBALL);
    const recipe = saveRecipe(doc, ref, "wizard", "Travel").build.spells.recipes![0]!;
    doc = setExpendedAt(doc, 0, true);

    const applied = applyRecipe(doc, ref, ctxFor(doc, "wizard"), recipe);
    expect(applied.blockedBySpentSlots).toBe(true);
    expect(applied.doc).toBe(doc); // unchanged
  });

  it("stale entries apply the valid ones and leave skipped slots visibly empty", () => {
    let doc = wizardDoc();
    doc = prepareSpell(doc, FIREBALL);
    doc = prepareSpell(doc, MAGIC_MISSILE);
    const recipe = saveRecipe(doc, ref, "wizard", "Travel").build.spells.recipes![0]!;
    // Magic Missile leaves the spellbook: the recipe now has one stale entry.
    doc = toggleKnownSpell(doc, ref, MAGIC_MISSILE, "wizard");

    const applied = applyRecipe(doc, ref, ctxFor(doc, "wizard"), recipe);
    expect(applied.blockedBySpentSlots).toBe(false);
    expect(applied.doc.live.spells!.prepared).toEqual([{ spellId: FIREBALL, expended: false }]);
    expect(applied.plan.skippedCount).toBe(1);
    expect(applied.plan.applicable).toHaveLength(1);
  });

  it("cancel semantics: planning changes nothing, and apply is a fresh doc", () => {
    let doc = wizardDoc();
    doc = prepareSpell(doc, FIREBALL);
    const recipe = saveRecipe(doc, ref, "wizard", "Travel").build.spells.recipes![0]!;
    const before = doc;
    planRecipe(ctxFor(doc, "wizard"), ref, recipe);
    expect(doc).toBe(before);
    const applied = applyRecipe(doc, ref, ctxFor(doc, "wizard"), recipe);
    expect(applied.doc).not.toBe(doc);
    expect(applied.doc.live.spells!.prepared).toEqual([{ spellId: FIREBALL, expended: false }]);
  });
});

describe("recipes and the rest flow", () => {
  it("applying after a rest replaces the loadout with everything un-expended", () => {
    let doc = wizardDoc();
    doc = prepareSpell(doc, FIREBALL);
    doc = prepareSpell(doc, MAGIC_MISSILE);
    const recipe = saveRecipe(doc, ref, "wizard", "Travel").build.spells.recipes![0]!;
    doc = setExpendedAt(doc, 0, true);
    doc = setExpendedAt(doc, 1, true);

    const rested = restNewDay(doc, undefined, ref);
    const applied = applyRecipe(rested.doc, ref, ctxFor(rested.doc, "wizard"), recipe);
    expect(applied.blockedBySpentSlots).toBe(false);
    expect(applied.doc.live.spells!.prepared).toEqual([
      { spellId: FIREBALL, expended: false },
      { spellId: MAGIC_MISSILE, expended: false },
    ]);
  });

  it("recipes survive the rest untouched (they are build, not live)", () => {
    let doc = wizardDoc();
    doc = prepareSpell(doc, FIREBALL);
    doc = saveRecipe(doc, ref, "wizard", "Travel");
    const rested = restNewDay(doc, undefined, ref);
    expect(prepRecipes(rested.doc)).toEqual(prepRecipes(doc));
  });

  it("reload round-trip: save, rest, apply reproduces the saved day", () => {
    let doc = wizardDoc();
    doc = prepareSpell(doc, FIREBALL);
    doc = prepareSpell(doc, SLEEP);
    doc = prepareSpell(doc, MAGIC_MISSILE);
    doc = saveRecipe(doc, ref, "wizard", "Travel");
    const recipe = prepRecipes(doc)[0]!;

    // Simulate a reload: the doc goes through JSON and back.
    const reloaded: CharacterDoc = JSON.parse(JSON.stringify(doc));
    const day1 = applyRecipe(reloaded, ref, ctxFor(reloaded, "wizard"), recipe);
    expect(day1.doc.live.spells!.prepared.map((p) => p.spellId)).toEqual([
      FIREBALL,
      SLEEP,
      MAGIC_MISSILE,
    ]);
    expect(prepRecipes(day1.doc)[0]!.name).toBe("Travel");
  });

  // Ability damage costs -1 per 2 points (CRB p. 555), and a night's rest heals
  // 1 point. Int 12 with 2 damage reads as Int 10 (no bonus 1st-level slot);
  // after rest, 1 damage leaves the +1 modifier and the bonus slot back.
  it("New day plans a recipe against the rested sheet, not the damaged one", () => {
    let doc = wizardDoc(1);
    doc = { ...doc, abilities: { ...doc.abilities, int: 12 } };
    doc = prepareSpell(doc, MAGIC_MISSILE);
    doc = prepareSpell(doc, SLEEP);
    doc = saveRecipe(doc, ref, "wizard", "Travel");
    const recipe = prepRecipes(doc)[0]!;
    doc = { ...doc, live: { ...doc.live, abilityDamage: { int: 2 } } };

    const rested = restNewDay(doc, compute(doc, ref), ref);
    const { doc: day, applied } = applyRecipesAfterRest(rested.doc, ref, { wizard: recipe }, [
      "wizard",
    ]);
    expect(applied).toEqual([{ tag: "wizard", recipe, skipped: 0 }]);
    expect(day.live.spells!.prepared.map((p) => p.spellId)).toEqual([MAGIC_MISSILE, SLEEP]);
  });
});

describe("hybrid caster (arcanist)", () => {
  it("plans against the readied-spells cap, not the slot pool", () => {
    let doc = setClassLevel(addClass(fresh(), "arcanist"), "arcanist", 1);
    doc = toggleKnownSpell(doc, ref, MAGIC_MISSILE, "arcanist");
    doc = prepareSpell(doc, MAGIC_MISSILE);
    const recipe = saveRecipe(doc, ref, "arcanist", "Blasts").build.spells.recipes![0]!;
    const plan = planRecipe(ctxFor(doc, "arcanist"), ref, recipe);
    expect(plan.skippedCount).toBe(0);

    // The level-1 readied cap is 2: a third distinct spell is skipped.
    doc = toggleKnownSpell(doc, ref, SLEEP, "arcanist");
    doc = toggleKnownSpell(doc, ref, BURNING_HANDS, "arcanist");
    const padded: PrepRecipe = {
      ...recipe,
      entries: [...recipe.entries, { spellId: SLEEP }, { spellId: BURNING_HANDS }],
    };
    const ctx = ctxFor(doc, "arcanist");
    const plan2 = planRecipe(ctx, ref, padded);
    expect(plan2.skippedCount).toBe(1);
    expect(plan2.outcomes[2]!.reason).toContain("ready only 2");
  });
});
