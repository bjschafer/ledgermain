/**
 * Named daily preparation recipes (`build.spells.recipes`): save a prepared
 * or hybrid caster's loadout under a name, then re-apply it at a new day
 * instead of rebuilding every level by hand.
 *
 * One shared, pure `preparationContext` holds everything legality and
 * capacity depend on (slots, preparable lists, domain/school eligibility,
 * metamagic ownership, discounts) so the Prepare view, the New day flow and
 * `planRecipe`/`applyRecipe` all judge the same facts. Recipes never store
 * spent state, slot levels or capacities; those are re-derived here at apply
 * time, and stale entries are reported, never silently dropped.
 */

import { classFeatureLevel, compute, effectiveCasterClassLevel, metamagicDef } from "@pf1/engine";
import type {
  AppliedMetamagic,
  CharacterDoc,
  DerivedSheet,
  PrepRecipe,
  RefData,
} from "@pf1/schema";

import { localId } from "./ids.js";
import { domainSecretMetamagicFor, domainSecretWaivers } from "./freeMetamagic.js";
import { metamagicDiscountFor, metamagicDiscountSources, ownedMetamagic } from "./metamagic.js";
import {
  classSpellsByLevel,
  clearPrepared,
  domainSpellLevelMap,
  isSchoolSlotEligible,
  oppositionCost,
  prepareDomainSpell,
  prepareSchoolSpell,
  prepareSpell,
  preparedSpells,
  spellLevelMap,
} from "./preparedSpells.js";
import {
  casterModelFor,
  castingDeltasFor,
  grantedCantrips,
  knownSpellsFor,
  preparedCapacityByLevel,
  shamanSpiritSpellsKnown,
  spellSlotsByLevel,
  storedClassTag,
  type CasterModel,
  type SpellSlotLevel,
} from "./spellcasting.js";

// ---------------------------------------------------------------------------
// Recipes on the doc
// ---------------------------------------------------------------------------

/** Every saved recipe, across casters. */
export function prepRecipes(doc: CharacterDoc): PrepRecipe[] {
  return doc.build.spells.recipes ?? [];
}

/** One caster's recipes, in stored order. */
export function recipesForCaster(doc: CharacterDoc, casterTag: string): PrepRecipe[] {
  return prepRecipes(doc).filter((r) => r.casterTag === casterTag);
}

function withRecipes(doc: CharacterDoc, recipes: PrepRecipe[]): CharacterDoc {
  return {
    ...doc,
    build: { ...doc.build, spells: { ...doc.build.spells, recipes } },
  };
}

/**
 * Copy one caster's current loadout into recipe entries. Domain Secret's
 * always-on applications are re-derived at apply time, so their slugs are
 * filtered out of the saved metamagic rather than copied.
 */
function loadoutEntries(doc: CharacterDoc, refData: RefData, casterTag: string) {
  const classTag = storedClassTag(doc, refData, casterTag);
  const secret = domainSecretWaivers(doc);
  return preparedSpells(doc)
    .filter((p) => (p.classTag ?? undefined) === classTag)
    .map((p) => ({
      spellId: p.spellId,
      ...(p.kind && p.kind !== "normal" ? { kind: p.kind } : {}),
      ...(p.metamagic?.length
        ? {
            metamagic: p.metamagic
              .filter((m) => !(secret.get(p.spellId)?.has(m.slug) ?? false))
              .map((m) => ({ ...m })),
          }
        : {}),
    }));
}

/** Save `casterTag`'s current loadout under `name`. */
export function saveRecipe(
  doc: CharacterDoc,
  refData: RefData,
  casterTag: string,
  name: string,
): CharacterDoc {
  return withRecipes(doc, [
    ...prepRecipes(doc),
    {
      id: localId("recipe-"),
      name,
      casterTag,
      entries: loadoutEntries(doc, refData, casterTag),
    },
  ]);
}

/**
 * Overwrite `recipeId`'s entries with the caster's current loadout.
 * `undefined` when the id is unknown, so the UI can no-op cleanly.
 */
export function updateRecipe(
  doc: CharacterDoc,
  refData: RefData,
  recipeId: string,
): CharacterDoc | undefined {
  const recipe = prepRecipes(doc).find((r) => r.id === recipeId);
  if (!recipe) return undefined;
  const entries = loadoutEntries(doc, refData, recipe.casterTag);
  return withRecipes(
    doc,
    prepRecipes(doc).map((r) => (r.id === recipeId ? { ...r, entries } : r)),
  );
}

/** Rename in place. Same doc reference when the id is unknown. */
export function renameRecipe(doc: CharacterDoc, recipeId: string, name: string): CharacterDoc {
  const recipes = prepRecipes(doc);
  if (!recipes.some((r) => r.id === recipeId)) return doc;
  return withRecipes(
    doc,
    recipes.map((r) => (r.id === recipeId ? { ...r, name } : r)),
  );
}

/** Delete by id. Same doc reference when it wasn't there. */
export function deleteRecipe(doc: CharacterDoc, recipeId: string): CharacterDoc {
  const recipes = prepRecipes(doc);
  if (!recipes.some((r) => r.id === recipeId)) return doc;
  return withRecipes(
    doc,
    recipes.filter((r) => r.id !== recipeId),
  );
}

// ---------------------------------------------------------------------------
// The shared preparation context
// ---------------------------------------------------------------------------

/** One preparable spell at one level. */
export interface PrepChoice {
  id: string;
  name: string;
}

/**
 * Everything a caster's Prepare tab (and a recipe plan) needs to judge
 * legality and capacity, extracted pure so the view hook and the recipe
 * model can't drift apart. All of it is re-derived from the doc, so none of
 * it is ever stored.
 */
export interface PreparationContext {
  /** The model's class tag, as the views get it. */
  casterTag: string;
  /** Stored class tag: undefined for the primary caster class, else the tag. */
  classTag: string | undefined;
  model: CasterModel;
  /** Class-slot capacity by level (base + ability bonus + adjustments). */
  slots: SpellSlotLevel[];
  /** Highest slot level the caster can fill. */
  maxSlotLevel: number;
  /** What may be prepared in a normal slot, by spell level. */
  knownByLevel: Map<number, PrepChoice[]>;
  /** Domain-slot level of a spell, or undefined when no chosen domain offers it. */
  domainLevelOf: (spellId: string) => number | undefined;
  /** True when the caster has domain slots at all (chosen domains / nature bond). */
  hasDomainSlots: boolean;
  /** Whether `spellId` may fill the bonus school slot (specialist wizard). */
  isSchoolSlotEligible: (spellId: string) => boolean;
  /** Normal-slot cost of a spell: 2 for an opposition-school pick, else 1. */
  oppositionCostOf: (spellId: string) => number;
  /** Always-on metamagic cost discount for a spell (Magical Lineage and kin). */
  discountOf: (spellId: string) => number;
  /**
   * Metamagic slugs the character can attach (owned feats plus Domain
   * Secret's permanent picks), so a recipe's saved feats can be re-validated.
   */
  ownedSlugs: ReadonlySet<string>;
  /** spellId -> base level on this class's list. */
  levelOf: (spellId: string) => number | undefined;
  /**
   * The slot level a prepared instance occupies: base + summed metamagic
   * increases less discounts, with Domain Secret's slugs waived exactly as a
   * fresh manual prepare lands them.
   */
  slotLevelOf: (spellId: string, metamagic: readonly AppliedMetamagic[] | undefined) => number;
  /** Hybrid casters (arcanist): readied-spells cap per level, else empty. */
  preparedCapacity: Map<number, number>;
  /** Whether any of this caster's prepared instances is expended. */
  anyExpended: boolean;
}

/**
 * Build the pure preparation context for one caster class. Mirrors what
 * `usePreparedCaster` and the bonus-slot sections derive for the Prepare
 * view, so a recipe is judged by the same rules the panel enforces.
 */
export function preparationContext(
  doc: CharacterDoc,
  sheet: DerivedSheet,
  refData: RefData,
  casterTag: string,
): PreparationContext | undefined {
  const model = casterModelFor(casterTag);
  if (!model) return undefined;
  const classTag = storedClassTag(doc, refData, casterTag);
  const effectiveClassLevel = effectiveCasterClassLevel(doc, refData, casterTag);
  const abilityMod = sheet.abilities[model.ability].mod;
  const earlyBonusSpells = doc.build.settings?.earlyBonusSpells;
  const slotDeltas = castingDeltasFor(sheet.castingAdjustments, casterTag, "slots");
  const slots = spellSlotsByLevel(
    model,
    effectiveClassLevel,
    abilityMod,
    earlyBonusSpells,
    slotDeltas,
  );
  const maxSlotLevel = slots.length > 0 ? slots[slots.length - 1]!.level : 0;
  const levelMap = spellLevelMap(refData, casterTag);

  const known = knownSpellsFor(doc, refData, casterTag);
  const knownIds = new Set<string>();
  const knownByLevel = new Map<number, PrepChoice[]>();
  const addKnown = (level: number, id: string) => {
    if (knownIds.has(id)) return;
    knownIds.add(id);
    const sp = refData.spells[id];
    (knownByLevel.get(level) ?? knownByLevel.set(level, []).get(level)!).push({
      id,
      name: sp?.name ?? id,
    });
  };
  if (model.preparesFromClassList) {
    for (const [lvl, arr] of classSpellsByLevel(refData, casterTag, {
      excludeCantrips: model.grantsAllCantrips,
    })) {
      for (const sp of arr) addKnown(lvl, sp.id);
    }
    // The chosen spirit's list is preparable alongside the base shaman list.
    if (casterTag === "shaman") {
      for (const sp of shamanSpiritSpellsKnown(
        refData,
        doc.build.shamanSpirit,
        classFeatureLevel(doc, casterTag),
      )) {
        addKnown(sp.level, sp.id);
      }
    }
  } else {
    for (const id of known) {
      const lvl = levelMap.get(id);
      if (lvl !== undefined) addKnown(lvl, id);
    }
  }
  // Archetype fixed bonus spells known prepare like any other known spell.
  for (const sp of sheet.bonusKnownSpells?.spells ?? []) {
    if (sp.classTag === casterTag && sp.spellId !== undefined) addKnown(sp.level, sp.spellId);
  }
  for (const arr of knownByLevel.values()) arr.sort((a, b) => a.name.localeCompare(b.name));
  if (model.grantsAllCantrips) {
    knownByLevel.set(
      0,
      grantedCantrips(refData, casterTag).map((c) => ({ id: c.id, name: c.name })),
    );
  }

  // Domain slots: one per accessible level 1-9, from the chosen domains' own
  // lists (a cleric pair or a druid nature bond).
  const domains =
    casterTag === "cleric"
      ? (doc.build.clericDomains ?? [])
      : casterTag === "druid"
        ? doc.build.druidNatureBondDomain
          ? [doc.build.druidNatureBondDomain]
          : []
        : [];
  const hasDomainSlots = domains.length > 0;
  const domainMap = hasDomainSlots
    ? domainSpellLevelMap(refData, domains, casterTag === "druid" ? "druid" : "cleric")
    : new Map<string, number>();

  const hasSchoolSlots =
    casterTag === "wizard" && Boolean(doc.build.wizardSchool) && doc.build.wizardSchool !== "uni";

  const discountSources = metamagicDiscountSources(doc, refData, casterTag);
  const permanentWaivers = domainSecretWaivers(doc);

  const ownedSlugs = new Set<string>();
  for (const def of ownedMetamagic(doc, refData)) ownedSlugs.add(def.slug);
  for (const slugs of permanentWaivers.values()) for (const s of slugs) ownedSlugs.add(s);

  const anyExpended = preparedSpells(doc).some(
    (p) => p.expended && (p.classTag ?? undefined) === classTag,
  );

  // Hybrid (arcanist): readied-spells cap per level. Matches HybridView's
  // own capacity check (a row count, not a distinct-spell count).
  const preparedCapacity = new Map<number, number>();
  if (model.preparation === "hybrid" && model.preparedProgression) {
    const preparedDeltas = castingDeltasFor(sheet.castingAdjustments, casterTag, "prepared");
    for (const { level, limit } of preparedCapacityByLevel(
      model,
      effectiveClassLevel,
      abilityMod,
      earlyBonusSpells,
      preparedDeltas,
    )) {
      preparedCapacity.set(level, limit);
    }
  }

  return {
    casterTag,
    classTag,
    model,
    slots,
    maxSlotLevel,
    knownByLevel,
    domainLevelOf: (spellId) => domainMap.get(spellId),
    hasDomainSlots,
    isSchoolSlotEligible: (spellId) => {
      const sp = refData.spells[spellId];
      return hasSchoolSlots && !!sp && isSchoolSlotEligible(sp, doc, refData);
    },
    oppositionCostOf: (spellId) => {
      const sp = refData.spells[spellId];
      return sp ? oppositionCost(sp, doc, refData) : 1;
    },
    discountOf: (spellId) => metamagicDiscountFor(discountSources, spellId).amount,
    ownedSlugs,
    levelOf: (spellId) => levelMap.get(spellId),
    slotLevelOf: (spellId, metamagic) => {
      const base = levelMap.get(spellId);
      if (base === undefined) return 0;
      const waived = permanentWaivers.get(spellId) ?? EMPTY_SLUGS;
      let increase = 0;
      for (const m of metamagic ?? []) {
        if (waived.has(m.slug)) continue;
        increase += m.levels ?? metamagicDef(m.slug)?.slotIncrease ?? 0;
      }
      return base + Math.max(0, increase - metamagicDiscountFor(discountSources, spellId).amount);
    },
    preparedCapacity,
    anyExpended,
  };
}

const EMPTY_SLUGS: ReadonlySet<string> = new Set();

// ---------------------------------------------------------------------------
// Planning: which entries can land, and why the others can't
// ---------------------------------------------------------------------------

/** What became of one recipe entry at apply time. */
export interface RecipeEntryOutcome {
  spellId: string;
  /** Slot kind the entry asked for ("normal" when the recipe omitted it). */
  kind: "normal" | "domain" | "school";
  /** The saved metamagic, Domain Secret slugs excluded (they re-derive). */
  metamagic: AppliedMetamagic[];
  /** The spell's base level on its list; -1 when the list no longer carries it. */
  baseLevel: number;
  /** The slot level this entry would occupy today. */
  slotLevel: number;
  /** Null when the entry applies; otherwise the player-facing reason it can't. */
  reason: string | null;
}

/** A recipe's full plan: per-entry outcomes plus the skip count. */
export interface RecipePlan {
  outcomes: RecipeEntryOutcome[];
  /** Entries with no reason: what Apply would actually prepare. */
  applicable: RecipeEntryOutcome[];
  /** How many entries Apply would skip, or 0 when everything lands. */
  skippedCount: number;
}

function spellName(refData: RefData, spellId: string): string {
  return refData.spells[spellId]?.name ?? spellId;
}

function featNames(metamagic: readonly AppliedMetamagic[]): string {
  return metamagic.map((m) => metamagicDef(m.slug)?.name ?? m.slug).join(" + ");
}

/**
 * Judge every entry of `recipe` against `ctx`. Stale entries keep their
 * computed slot level and carry a plain reason ("Fire domain lost", "no
 * longer in your spellbook", "needs a 5th slot, you reach 4th"); nothing is
 * dropped silently. Capacity is consumed in entry order, so an over-full
 * level skips its later entries and each skip says why.
 */
export function planRecipe(
  ctx: PreparationContext,
  refData: RefData,
  recipe: PrepRecipe,
): RecipePlan {
  const slotTotal = new Map(ctx.slots.map((s) => [s.level, s.total]));
  const normalUsed = new Map<number, number>();
  const hybridUsed = new Map<number, number>();
  const domainUsed = new Set<number>();
  const schoolUsed = new Set<number>();
  const cantrips = new Set<string>();
  const outcomes: RecipeEntryOutcome[] = [];
  let skippedCount = 0;

  for (const entry of recipe.entries) {
    const kind = entry.kind ?? "normal";
    const metamagic = entry.metamagic ?? [];
    const name = spellName(refData, entry.spellId);
    let baseLevel: number;
    let slotLevel: number;
    let reason: string | null = null;

    // Legality, per slot kind.
    if (kind === "domain") {
      baseLevel = ctx.domainLevelOf(entry.spellId) ?? -1;
      if (!ctx.hasDomainSlots) reason = "domain slots lost";
      else if (baseLevel < 0) reason = `${name} is no longer offered by the chosen domains`;
      slotLevel = baseLevel;
    } else if (kind === "school") {
      baseLevel = ctx.levelOf(entry.spellId) ?? -1;
      if (baseLevel < 0 || !ctx.isSchoolSlotEligible(entry.spellId)) {
        reason = "no longer eligible for the school slot";
        baseLevel = Math.max(baseLevel, 0);
      }
      slotLevel = baseLevel;
    } else {
      baseLevel = ctx.levelOf(entry.spellId) ?? -1;
      const preparable =
        baseLevel >= 0 &&
        (ctx.knownByLevel.get(baseLevel) ?? []).some((c) => c.id === entry.spellId);
      if (!preparable) {
        reason = ctx.model.preparesFromClassList
          ? "not on your class spell list"
          : "no longer in your spellbook";
        baseLevel = Math.max(baseLevel, 0);
      }
      slotLevel = preparable ? ctx.slotLevelOf(entry.spellId, metamagic) : 0;
    }

    // Reach: nothing can land above the highest slot the caster fills today.
    if (reason === null && slotLevel > ctx.maxSlotLevel) {
      if (metamagic.length > 0) {
        reason = `${name} + ${featNames(metamagic)} needs a level-${slotLevel} slot, you reach ${ctx.maxSlotLevel}`;
      } else {
        reason = `needs a level-${slotLevel} slot, you reach ${ctx.maxSlotLevel}`;
      }
    }

    // Metamagic ownership: every saved feat must still be attachable.
    if (reason === null && metamagic.length > 0) {
      const missing = metamagic.filter((m) => !ctx.ownedSlugs.has(m.slug));
      if (missing.length > 0) {
        reason = `${name} no longer has ${featNames(missing)}`;
      }
    }

    // Capacity, in entry order; a level that can't fit an entry skips it.
    if (reason === null && kind === "normal") {
      if (slotLevel === 0) {
        if (cantrips.has(entry.spellId)) reason = "casts at will; one copy is enough";
        else cantrips.add(entry.spellId);
        if (reason === null) {
          const total = slotTotal.get(0) ?? 0;
          const used = normalUsed.get(0) ?? 0;
          if (used >= total) reason = `your cantrip slots (${total}) are full`;
          else normalUsed.set(0, used + 1);
        }
      } else if (ctx.model.preparation === "hybrid") {
        const limit = ctx.preparedCapacity.get(slotLevel) ?? 0;
        const used = hybridUsed.get(slotLevel) ?? 0;
        if (used >= limit) {
          reason = `you may ready only ${limit} spell${limit === 1 ? "" : "s"} at level ${slotLevel}`;
        } else {
          hybridUsed.set(slotLevel, used + 1);
        }
      } else {
        const total = slotTotal.get(slotLevel) ?? 0;
        const cost = ctx.oppositionCostOf(entry.spellId);
        const used = normalUsed.get(slotLevel) ?? 0;
        if (used + cost > total) {
          reason =
            total === 0
              ? `you have no level-${slotLevel} slots`
              : `level ${slotLevel} is full${cost === 2 ? " (costs 2 slots)" : ""}`;
        } else {
          normalUsed.set(slotLevel, used + cost);
        }
      }
    }
    if (reason === null && kind === "domain") {
      if (domainUsed.has(slotLevel)) reason = `the level-${slotLevel} domain slot is filled`;
      else domainUsed.add(slotLevel);
    }
    if (reason === null && kind === "school") {
      if (schoolUsed.has(slotLevel)) reason = `the level-${slotLevel} school slot is filled`;
      else schoolUsed.add(slotLevel);
    }

    if (reason !== null) skippedCount++;
    outcomes.push({ spellId: entry.spellId, kind, metamagic, baseLevel, slotLevel, reason });
  }

  return {
    outcomes,
    applicable: outcomes.filter((o) => o.reason === null),
    skippedCount,
  };
}

// ---------------------------------------------------------------------------
// Applying
// ---------------------------------------------------------------------------

/** The result of applying a recipe: the next doc and what the plan did. */
export interface RecipeApplyResult {
  doc: CharacterDoc;
  plan: RecipePlan;
  /** True when nothing was applied because the caster had spent slots. */
  blockedBySpentSlots: boolean;
}

/**
 * Replace `ctx`'s caster loadout with `recipe`'s applicable entries, all
 * un-expended. Refuses (returns the same doc, `blockedBySpentSlots`) while
 * that caster has anything expended: replacing spent instances mid-day would
 * effectively un-spend them, which only a rest may do. Touches nothing else
 * on the doc: no other caster, no resources, no spent hybrid cast slots.
 */
export function applyRecipe(
  doc: CharacterDoc,
  refData: RefData,
  ctx: PreparationContext,
  recipe: PrepRecipe,
): RecipeApplyResult {
  const plan = planRecipe(ctx, refData, recipe);
  if (ctx.anyExpended) return { doc, plan, blockedBySpentSlots: true };
  let next = clearPrepared(doc, ctx.classTag);
  for (const outcome of plan.applicable) {
    const secret = domainSecretMetamagicFor(next, outcome.spellId);
    // Domain Secret re-derives onto the fresh instance; a saved feat list
    // must not double-carry the same slug.
    const saved = outcome.metamagic.filter((m) => !(secret ?? []).some((s) => s.slug === m.slug));
    const metamagic = [...saved, ...(secret ?? [])];
    const seed = metamagic.length > 0 ? metamagic : undefined;
    if (outcome.kind === "domain") {
      next = prepareDomainSpell(next, outcome.spellId, ctx.classTag, seed);
    } else if (outcome.kind === "school") {
      next = prepareSchoolSpell(next, outcome.spellId, ctx.classTag);
    } else {
      next = prepareSpell(next, outcome.spellId, ctx.classTag, seed);
    }
  }
  return { doc: next, plan, blockedBySpentSlots: false };
}

/**
 * Apply each caster's picked recipe to a doc that has just rested. The sheet
 * is recomputed from the rested doc: rest heals ability damage, which can
 * restore bonus slots the pre-rest sheet no longer counted.
 */
export function applyRecipesAfterRest(
  rested: CharacterDoc,
  refData: RefData,
  picks: Readonly<Record<string, PrepRecipe | undefined>>,
  casterTags: readonly string[],
): { doc: CharacterDoc; applied: { tag: string; recipe: PrepRecipe; skipped: number }[] } {
  const tags = casterTags.filter((tag) => picks[tag] !== undefined);
  if (tags.length === 0) return { doc: rested, applied: [] };
  const sheet = compute(rested, refData);
  let next = rested;
  const applied: { tag: string; recipe: PrepRecipe; skipped: number }[] = [];
  for (const tag of tags) {
    const recipe = picks[tag]!;
    const ctx = preparationContext(next, sheet, refData, tag);
    if (!ctx) continue;
    const result = applyRecipe(next, refData, ctx, recipe);
    next = result.doc;
    applied.push({ tag, recipe, skipped: result.plan.skippedCount });
  }
  return { doc: next, applied };
}
