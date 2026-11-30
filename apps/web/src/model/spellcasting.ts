/**
 * Pure spellcasting model for the builder UI. Keeps caster-class knowledge in
 * one place so the registry can be extended when more spell lists are vendored.
 *
 * Wizard, sorcerer, cleric, paladin, ranger, bard, druid, and arcanist are
 * modelled today. Cleric domain spell lists live in `refData.domainSpellLists`;
 * RAW grants exactly ONE domain-spell prepare-slot per accessible spell level
 * TOTAL (not one per chosen domain) — a second domain only widens which
 * spells may fill that one slot. The tracker's Spells panel renders those
 * slots. The UI falls back gracefully
 * for any caster tag not in CASTER_MODELS. Paladin/ranger are prepared divine
 * half-casters like cleric but with no cantrips and no bonus domain-style
 * slots. Bard is a spontaneous arcane caster like sorcerer (own
 * spells-per-day/known tables, caps at 6th-level spells). Druid is a full
 * prepared-divine caster identical in shape to cleric but with no domain
 * slots. Arcanist (ACG) is a HYBRID caster: a wizard-shaped unbounded
 * spellbook (`build.spells.known`, `preparesFromClassList: false`,
 * `grantsAllCantrips: true` — same simplification as wizard/cleric/druid,
 * treating prepared cantrips as at-will once readied) from which a LIMITED
 * number of spells are prepared each day (`preparedProgression`, wizard-
 * shaped), then cast spontaneously by spending a slot of the matching level
 * from a SEPARATE per-day slot pool (`progression`, sorcerer-shaped) — casting
 * never expends the specific prepared spell. See `preparedCapacityByLevel`
 * below and the "hybrid" branch in `PreparedSpellsPanel.tsx`. Magus is a
 * plain int-based prepared caster (own spells-per-day table, capped at
 * 6th-level spells) — modeled identically to wizard. Oracle is a plain
 * cha-based spontaneous caster casting from the cleric spell list, reusing
 * the sorcerer's spells-per-day/known tables (numerically identical per the
 * SRD) plus mystery-granted bonus spells known (`mysterySpellsKnown` below).
 * Alchemist (APG) and investigator (ACG) are int-based prepared "extract"
 * casters with NO 0-level extracts at all (unlike wizard/cleric cantrips,
 * there is no 0-level tier to grant — `grantsAllCantrips: false`, same as
 * paladin/ranger) and cap at 6th-level extracts; both are modeled here as
 * ordinary prepared casters (`preparation: "prepared"`, own spellbook-
 * equivalent "Formula Book") — the self-targeting/infusion/shareable-with-
 * allies nuances of how an extract is actually consumed are display-only
 * prose, not modeled as distinct mechanics.
 * Inquisitor (APG, Wis), Summoner (APG, Cha), and Skald (ACG, Cha) are three
 * more 6-level-max spontaneous casters, each with 0-level spells cast at will
 * once known (`grantsAllCantrips: false`, same as sorcerer/bard/oracle). Their
 * own `progression`/`knownProgression` tags (`"inquisitor"`/`"summoner"`/
 * `"skald"`) resolve to the bard's tables under the hood (`@pf1/engine`
 * `tables.ts` — verified numerically identical to bard's at every level, not
 * just similarly-shaped). Judgments (inquisitor), eidolon (summoner), and
 * raging song (skald) are separate subsystems, out of scope here — only the
 * spellcasting model is built.
 * Witch (APG) is a plain int-based prepared-arcane caster modeled like
 * wizard, reusing the wizard spells-per-day table (verified identical per the
 * SRD) — her familiar stores her spells like a spellbook (starts with all
 * 0-level witch spells plus 3 + Int-mod 1st-level spells, +2 per new level),
 * so `knownLabel` reads "Familiar's Spells" rather than "Spellbook". Shaman
 * (ACG) is a plain wis-based prepared-divine caster modeled like cleric/druid
 * (reusing the cleric spells-per-day table, also verified identical), with a
 * Spirit Magic bonus-spontaneous-cast mechanic tied to her chosen spirit —
 * one bonus slot per spell level she can cast, tracked as its own pool in
 * `model/preparedSpells.ts` (see its "Shaman Spirit Magic" section) and
 * surfaced in the tracker's Spells panel.
 * Warpriest (ACG) is a plain wis-based prepared-divine caster with orisons —
 * own spells-per-day table (with a 0-level column), modeled identically to
 * cleric otherwise (`grantsAllCantrips: true`, `preparesFromClassList: true`)
 * — sacred weapon, blessings, and fervor are separate class features not
 * modeled as part of casting. Hunter (ACG) is a wis-based spontaneous divine
 * caster with a genuine spells-known cap (NOT "knows every spell on her
 * list" — the SRD is explicit that her selection is "extremely limited"),
 * reusing the bard's spells-per-day/known tables (numerically identical per
 * the SRD, verified against the raw "Table: Hunter"/"Table: Hunter Spells
 * Known" — same reuse posture as oracle/sorcerer). Bloodrager (ACG) is a
 * cha-based spontaneous arcane caster that gains no spellcasting at all
 * until 4th level and caps at 4th-level spells (own spells-per-day/known
 * tables, both null below level 4) — bloodline bonus spells and bloodrage
 * are separate class features not modeled here.
 * Mesmerist (Cha), Occultist (Int), and Spiritualist (Wis) (Occult
 * Adventures) are three more 6-level-max spontaneous PSYCHIC casters (own
 * spell lists; psychic magic is NOT arcane, so none of the three incur
 * arcane spell failure and none are in `compute.ts`'s `ARCANE_CASTER_TAGS`).
 * Mesmerist's and spiritualist's Spells per Day / Spells Known tables, and
 * occultist's Spells per Day table, are numerically identical to the bard's
 * (verified against aonprd.com's live class pages, all 20 rows) — reused via
 * `tables.ts`'s `MESMERIST_SPELLS_PER_DAY = BARD_SPELLS_PER_DAY`-style
 * aliases, same posture as `oracle: progression: "sorcerer"` above.
 * Occultist is the one exception to every other spontaneous model here: it
 * has NO `knownProgression` at all, because the SRD publishes no generic
 * "Spells Known" table for it — an occultist's known spells are instead
 * granted by her chosen implement schools (one spell per accessible spell
 * level per school), so her known-spell cap is doc-aware rather than
 * class-level-only (see `CASTER_MODELS.occultist` and
 * `model/occultistImplements.ts`). Mesmerist Tricks (a resource pool) and
 * Consummate Liar (a flat Bluff bonus) ride the generic vendored
 * `uses.maxFormula`/`changes[]` pipeline for free; Painful Stare and Hypnotic
 * Stare are hand-authored display details in `tables.ts`
 * (`painfulStareLabel`/`hypnoticStareLabel`, wired into
 * `resolveClassFeatures` in `packages/engine/src/archetypes.ts`).
 */

import {
  CASTING_ABILITY,
  baseSpellsKnown,
  baseSpellsPerDay,
  baseSpellsPrepared,
  BLOODRAGER_BLOODLINES,
  ORACLE_CURSES,
  ORACLE_MYSTERIES,
  PSYCHIC_DISCIPLINES,
  resolveWitchPatron,
  SHAMAN_SPIRITS,
  type SpellKnownProgression,
  type SpellPreparedProgression,
  type SpellProgression,
} from "@pf1/engine";
import type {
  AbilityId,
  CharacterDoc,
  DerivedCastingAdjustment,
  ElementalSchoolTag,
  RefData,
  WizardSchoolTag,
} from "@pf1/schema";

// ---------------------------------------------------------------------------
// Bonus spells per day
// ---------------------------------------------------------------------------

/**
 * PF1 bonus-spells-per-day granted by a high casting-ability score.
 *
 * Formula: a caster with modifier M gains bonus spell(s) for spell level L
 * when M >= L, counted as floor((M - L) / 4) + 1.
 * Cantrips (spell level 0) never grant bonus spells.
 *
 * @example
 *   bonusSpellsForLevel(3, 1) // → 1  (Int +3: qualifies, (3-1)/4 = 0, +1)
 *   bonusSpellsForLevel(5, 1) // → 2  (Int +5: (5-1)/4 = 1, +1 = 2)
 *   bonusSpellsForLevel(5, 5) // → 1  (Int +5: (5-5)/4 = 0, +1 = 1)
 *   bonusSpellsForLevel(0, 1) // → 0  (modifier too low)
 *   bonusSpellsForLevel(3, 0) // → 0  (cantrips: always 0)
 */
export function bonusSpellsForLevel(abilityMod: number, spellLevel: number): number {
  if (spellLevel === 0) return 0;
  if (abilityMod < spellLevel) return 0;
  return Math.floor((abilityMod - spellLevel) / 4) + 1;
}

// ---------------------------------------------------------------------------
// Casting-economy adjustments (engine hand tables)
// ---------------------------------------------------------------------------

/**
 * A caster class's summed slot/known/prepared count deltas from
 * `DerivedSheet.castingAdjustments`, ready for the fold in
 * {@link spellSlotsByLevel} / {@link spellsKnownLimitsByLevel} /
 * {@link preparedCapacityByLevel}: `each` applies at every leveled spell
 * level (1–9, never cantrips), `byLevel` at its explicit levels only
 * (cantrips included when an adjustment names level 0). Adjustments only
 * ever EDIT levels the class progression already emits — they never add a
 * slot row at a level the caster can't reach.
 */
export interface CastingDeltas {
  each: number;
  byLevel: ReadonlyMap<number, number>;
}

/**
 * Sum the sheet's casting adjustments for one caster class and count kind.
 * Returns `undefined` when nothing matches so callers can pass the result
 * straight through as the optional fold parameter.
 */
export function castingDeltasFor(
  adjustments: readonly DerivedCastingAdjustment[] | undefined,
  classTag: string,
  kind: DerivedCastingAdjustment["kind"],
): CastingDeltas | undefined {
  if (!adjustments) return undefined;
  let each = 0;
  const byLevel = new Map<number, number>();
  let any = false;
  for (const adj of adjustments) {
    if (adj.classTag !== classTag || adj.kind !== kind) continue;
    any = true;
    if (adj.spellLevels === "each") {
      each += adj.delta;
    } else {
      for (const level of adj.spellLevels) {
        byLevel.set(level, (byLevel.get(level) ?? 0) + adj.delta);
      }
    }
  }
  return any ? { each, byLevel } : undefined;
}

/** The summed delta at one spell level (0 without deltas; `each` skips cantrips). */
function deltaAt(deltas: CastingDeltas | undefined, level: number): number {
  if (!deltas) return 0;
  return (level >= 1 ? deltas.each : 0) + (deltas.byLevel.get(level) ?? 0);
}

// ---------------------------------------------------------------------------
// Caster-model registry
// ---------------------------------------------------------------------------

export interface CasterModel {
  /**
   * "hybrid" (arcanist, ACG) prepares a limited number of spells from her
   * spellbook each day (like `"prepared"`, capped by `preparedProgression`)
   * but then CASTS spontaneously from among those prepared spells by spending
   * a per-level slot (like `"spontaneous"`, capped by `progression`) — casting
   * never expends the specific prepared spell, only a slot.
   */
  preparation: "prepared" | "spontaneous" | "hybrid";
  /** The ability score that governs spellcasting for this class. */
  ability: AbilityId;
  /**
   * Spells-per-day progression table this class uses (engine `tables.ts`).
   * For a `"hybrid"` caster this is the CASTING slot-pool table (sorcerer-
   * shaped) — see `preparedProgression` for the separate wizard-shaped daily
   * prepare cap.
   */
  progression: SpellProgression;
  /**
   * Spells-known progression (spontaneous casters only). When set, the builder
   * shows the known-limit advisory and the tracker uses it to cap additions.
   */
  knownProgression?: SpellKnownProgression;
  /**
   * Spells-PREPARED progression (`"hybrid"` casters only, e.g. arcanist): how
   * many distinct spells from the spellbook may be readied each day at each
   * spell level. Distinct from `progression`'s per-day slot count (how many
   * TIMES those prepared spells may be cast) — see `preparedCapacityByLevel`.
   */
  preparedProgression?: SpellPreparedProgression;
  /** What the "known" list represents in the UI (e.g. "Spellbook"). */
  knownLabel: string;
  /** One-line guidance on how many spells this caster learns per level. */
  learnGuidance: string;
  /** One-line explanation of prepared-vs-spontaneous for the UI hint. */
  blurb: string;
  /**
   * True if this caster knows every cantrip on its class list for free (no
   * selection needed) — e.g. a wizard's spellbook starts with all 0-level
   * wizard spells. When true the builder excludes cantrips from the
   * spellbook and the tracker sources them from the class list as read-only
   * at-will spells. When false (e.g. sorcerer), cantrips are capped by the
   * class's spells-known table at level 0 and picked/removed the same way as
   * any other known spell level; the tracker still casts them at will
   * (unlimited, no slot spent) once known.
   */
  grantsAllCantrips: boolean;
  /**
   * True when this caster has no curated "known" list at all — every spell on
   * the class list is available to prepare each day (e.g. cleric). When true,
   * the builder shows the class list read-only instead of an Add/Remove
   * picker, and the tracker's prepare-from picker sources directly from the
   * class list instead of `build.spells.known`.
   */
  preparesFromClassList: boolean;
}

const CASTER_MODEL_DEFS: Record<string, Omit<CasterModel, "ability">> = {
  wizard: {
    preparation: "prepared",
    progression: "wizard",
    knownLabel: "Spellbook",
    learnGuidance:
      "Wizards add 2 spells to their spellbook at each new level (more can be scribed from scrolls).",
    blurb:
      "Prepared caster: spells live in your spellbook, then you prepare a subset each day. Your spellbook is your \u201cknown\u201d list here.",
    grantsAllCantrips: true,
    preparesFromClassList: false,
  },
  sorcerer: {
    preparation: "spontaneous",
    progression: "sorcerer",
    knownProgression: "sorcerer",
    knownLabel: "Spells Known",
    learnGuidance:
      "Sorcerers learn a fixed set of spells known at each level (see spells-known table), including a limited number of cantrips. You can cast any spell you know by spending a slot of that level; cantrips are cast at will.",
    blurb:
      "Spontaneous caster: you know a limited set of spells and cast any of them on the fly by spending a slot of the appropriate level. No daily preparation needed.",
    grantsAllCantrips: false,
    preparesFromClassList: false,
  },
  cleric: {
    preparation: "prepared",
    progression: "cleric",
    knownLabel: "Cleric List",
    learnGuidance:
      "Clerics have no spellbook and nothing to learn: the entire cleric spell list below is always available to prepare from. Your domain(s) also grant one bonus prepare-slot per accessible spell level (total, not per domain), drawable from any chosen domain's spell list (see Domain picker above).",
    blurb:
      "Prepared divine caster: there's no \u201cknown\u201d list to curate. Prepare any spell(s) from the full cleric list each day, plus one domain spell per accessible level (one slot total, even with two domains). A good (or good-worshiping) cleric can spontaneously lose a prepared spell to cast a cure spell instead, of the same level or lower; an evil one likewise for inflict spells: see \u201cCast as cure/inflict\u2026\u201d on each prepared spell in the tracker.",
    grantsAllCantrips: true,
    preparesFromClassList: true,
  },
  paladin: {
    preparation: "prepared",
    progression: "paladin",
    knownLabel: "Paladin List",
    learnGuidance:
      "Paladins have no spellbook and nothing to learn: the entire paladin spell list below is always available to prepare from once you reach 4th level. Paladins never gain cantrips.",
    blurb:
      "Prepared divine caster: there's no “known” list to curate: prepare any spell(s) from the full paladin list each day, from spell level 1 up to a maximum of 4th, starting at 4th level.",
    grantsAllCantrips: false,
    preparesFromClassList: true,
  },
  ranger: {
    preparation: "prepared",
    progression: "ranger",
    knownLabel: "Ranger List",
    learnGuidance:
      "Rangers have no spellbook and nothing to learn: the entire ranger spell list below is always available to prepare from once you reach 4th level. Rangers never gain cantrips.",
    blurb:
      "Prepared divine caster: there's no “known” list to curate: prepare any spell(s) from the full ranger list each day, from spell level 1 up to a maximum of 4th, starting at 4th level.",
    grantsAllCantrips: false,
    preparesFromClassList: true,
  },
  bard: {
    preparation: "spontaneous",
    progression: "bard",
    knownProgression: "bard",
    knownLabel: "Spells Known",
    learnGuidance:
      "Bards learn a fixed set of spells known at each level (see spells-known table), including a limited number of cantrips. You can cast any spell you know by spending a slot of that level; cantrips are cast at will. Bards cap out at 6th-level spells.",
    blurb:
      "Spontaneous caster: you know a limited set of spells and cast any of them on the fly by spending a slot of the appropriate level. No daily preparation needed.",
    grantsAllCantrips: false,
    preparesFromClassList: false,
  },
  druid: {
    preparation: "prepared",
    progression: "druid",
    knownLabel: "Druid List",
    learnGuidance:
      "Druids have no spellbook and nothing to learn: the entire druid spell list below is always available to prepare from.",
    blurb:
      "Prepared divine caster: there's no “known” list to curate: prepare any spell(s) from the full druid list each day. A druid can also spontaneously lose a prepared spell to cast a summon nature's ally spell instead, of the same level or lower; see “Cast as Summon Nature's Ally…” on each prepared spell in the tracker.",
    grantsAllCantrips: true,
    preparesFromClassList: true,
  },
  arcanist: {
    preparation: "hybrid",
    progression: "arcanist",
    preparedProgression: "arcanist",
    knownLabel: "Spellbook",
    learnGuidance:
      "Arcanists add 2 spells to their spellbook at each new level (more can be scribed from scrolls), same as a wizard.",
    blurb:
      "Hybrid caster: each day, prepare a limited number of spells from your spellbook (wizard-style, capped by the Spells Prepared table) in the tracker's Spells panel, then cast any of them spontaneously by spending a slot of that level (sorcerer-style, capped by the Spells per Day table). Casting never expends the specific prepared spell, only a slot.",
    grantsAllCantrips: true,
    preparesFromClassList: false,
  },
  magus: {
    preparation: "prepared",
    progression: "magus",
    knownLabel: "Spellbook",
    learnGuidance:
      "Magi begin play with their spellbook containing all 0-level magus spells plus 3 1st-level magus spells of choice, plus a number of additional 1st-level spells equal to their Intelligence modifier. At each new magus level, they add 2 more magus spells of any level they can cast to their spellbook, same as a wizard.",
    blurb:
      "Prepared caster: spells live in your spellbook (int-based, magus spell list, caps at 6th-level spells), then you prepare a subset each day, exactly like a wizard. Your spellbook is your “known” list here.",
    grantsAllCantrips: true,
    preparesFromClassList: false,
  },
  oracle: {
    preparation: "spontaneous",
    // Oracle's Spells per Day / Spells Known tables are numerically identical
    // to the sorcerer's (PF1 SRD — verified against aonprd.com/d20pfsrd.com:
    // both match at every spot-checked level, including L20's all-6s/all-3s-
    // downshift shape), so the sorcerer progression tables are reused rather
    // than duplicated — same posture as `druid: DRUID_SPELLS_PER_DAY =
    // WIZARD_SPELLS_PER_DAY` in `@pf1/engine` `tables.ts`.
    progression: "sorcerer",
    knownProgression: "sorcerer",
    knownLabel: "Spells Known",
    learnGuidance:
      "Oracles learn a fixed set of spells known at each level from the cleric spell list (see spells-known table), starting with 4 orisons and 2 1st-level spells at 1st level. An oracle also adds every “cure” spell OR every “inflict” spell she can cast to her known list for free: a permanent choice made at 1st level (pick Cure or Inflict below); once chosen, the spells are added automatically as you reach the levels to cast them. Her mystery (see the Mystery picker) also grants one bonus spell known at 2nd level and every two levels thereafter.",
    blurb:
      "Spontaneous divine caster: you know a limited set of spells drawn from the cleric list and cast any of them on the fly by spending a slot of the appropriate level. No daily preparation needed; orisons (cantrips) are cast at will once known.",
    grantsAllCantrips: false,
    preparesFromClassList: false,
  },
  alchemist: {
    preparation: "prepared",
    progression: "alchemist",
    knownLabel: "Formula Book",
    learnGuidance:
      "Alchemists begin play with 2 first-level formulae of their choice, plus a number of additional formulae equal to their Intelligence modifier. At each new alchemist level, they gain one new formula of any level they can create; formulae can also be added by studying a wizard's spellbook (same costs/time as a wizard learning a new spell). Alchemists have no 0-level extracts at all.",
    blurb:
      "Prepared caster: your formula book holds every extract formula you know; prepare a subset each day like a wizard preparing spells. Modeled here as an ordinary prepared caster: extracts are physically brewed, self-targeting/shareable, and consumed as items rather than cast directly, none of which is modeled beyond the per-day preparation count.",
    grantsAllCantrips: false,
    preparesFromClassList: false,
  },
  investigator: {
    preparation: "prepared",
    // Investigator (ACG) extracts-per-day are numerically identical to the
    // alchemist's own table (PF1 ACG SRD — cross-checked against aonprd.com
    // and d20pfsrd.com, both matching exactly at every level), so the
    // alchemist progression key is reused rather than duplicated (see
    // `INVESTIGATOR_EXTRACTS_PER_DAY = ALCHEMIST_EXTRACTS_PER_DAY` in
    // `@pf1/engine` `tables.ts`).
    progression: "investigator",
    knownLabel: "Formula Book",
    learnGuidance:
      "Investigators begin play with 2 first-level formulae of their choice, plus a number of additional formulae equal to their Intelligence modifier. At each new investigator level, they gain one new formula of any level they can create; formulae can also be added by studying a wizard's spellbook, or by studying another investigator's or an alchemist's formula book (and vice versa). Investigators have no 0-level extracts at all.",
    blurb:
      "Prepared caster: your formula book holds every extract formula you know; prepare a subset each day like a wizard preparing spells. Modeled here as an ordinary prepared caster: extracts are physically brewed, self-targeting/shareable, and consumed as items rather than cast directly, none of which is modeled beyond the per-day preparation count.",
    grantsAllCantrips: false,
    preparesFromClassList: false,
  },
  inquisitor: {
    preparation: "spontaneous",
    // Inquisitor's Spells per Day / Spells Known tables (APG) are numerically
    // identical to the bard's (verified against aonprd.com and
    // legacy.aonprd.com: both match at every spot-checked level, 1-20,
    // including the all-5s/all-6s L20 shape), so the bard progression tables
    // are reused rather than duplicated — same posture as `oracle: sorcerer`
    // above.
    progression: "inquisitor",
    knownProgression: "inquisitor",
    knownLabel: "Spells Known",
    learnGuidance:
      "Inquisitors learn a fixed set of spells known at each level from the inquisitor spell list (see spells-known table), starting with 4 orisons and 2 1st-level spells at 1st level. You can cast any spell you know by spending a slot of that level; orisons (cantrips) are cast at will once known. Inquisitors cap out at 6th-level spells. (Judgments, bane, and the other inquisitor class features are separate subsystems, not modeled here.)",
    blurb:
      "Spontaneous divine caster: you know a limited set of spells drawn from the inquisitor list and cast any of them on the fly by spending a slot of the appropriate level. No daily preparation needed.",
    grantsAllCantrips: false,
    preparesFromClassList: false,
  },
  summoner: {
    preparation: "spontaneous",
    // Summoner's Spells per Day / Spells Known tables (APG) are numerically
    // identical to the bard's (verified against aonprd.com and
    // legacy.aonprd.com, both matching exactly), so the bard progression
    // tables are reused rather than duplicated — same posture as
    // `oracle: sorcerer` above.
    progression: "summoner",
    knownProgression: "summoner",
    knownLabel: "Spells Known",
    learnGuidance:
      "Summoners learn a fixed set of spells known at each level from the (very short) summoner spell list (see spells-known table), starting with 4 orisons and 2 1st-level spells at 1st level. You can cast any spell you know by spending a slot of that level; orisons (cantrips) are cast at will once known. Summoners cap out at 6th-level spells. (The eidolon, life link, and the summoner's other companion-focused class features are a separate subsystem, not modeled here.)",
    blurb:
      "Spontaneous arcane caster: you know a limited set of spells drawn from the summoner list and cast any of them on the fly by spending a slot of the appropriate level. No daily preparation needed.",
    grantsAllCantrips: false,
    preparesFromClassList: false,
  },
  skald: {
    preparation: "spontaneous",
    // Skald's Spells per Day / Spells Known tables (ACG) are numerically
    // identical to the bard's — unsurprising, since a skald casts "arcane
    // spells drawn from the bard spell list" (verified against aonprd.com and
    // legacy.aonprd.com, both matching exactly) — so the bard progression
    // tables are reused rather than duplicated, same posture as
    // `oracle: sorcerer` above.
    progression: "skald",
    knownProgression: "skald",
    knownLabel: "Spells Known",
    learnGuidance:
      "Skalds learn a fixed set of spells known at each level from the bard spell list (see spells-known table), starting with 4 cantrips and 2 1st-level spells at 1st level. You can cast any spell you know by spending a slot of that level; cantrips are cast at will once known. Skalds cap out at 6th-level spells.",
    blurb:
      "Spontaneous arcane caster: you know a limited set of spells drawn from the bard list and cast any of them on the fly by spending a slot of the appropriate level. No daily preparation needed. (Raging song, the skald's rage-powered bardic-performance-alike, is a separate subsystem and not part of this casting model.)",
    grantsAllCantrips: false,
    preparesFromClassList: false,
  },
  witch: {
    preparation: "prepared",
    // Witch's Spells per Day table is numerically identical to the wizard's
    // (PF1 APG SRD — verified against aonprd.com's "Table: Witch": exact
    // match at every level, including the L20 all-4s row), so the wizard
    // progression table is reused rather than duplicated — same posture as
    // `magus`/`druid` above.
    progression: "witch",
    knownLabel: "Familiar's Spells",
    learnGuidance:
      "A witch's familiar stores her spells like a spellbook: it begins play storing all 0-level witch spells plus 3 1st-level spells of her choice, plus a number of additional 1st-level spells equal to her Intelligence modifier. At each new witch level, she adds 2 more spells of any level she can cast to her familiar.",
    blurb:
      "Prepared caster: your familiar stores your spells like a spellbook (int-based, witch spell list), then you prepare a subset each day, exactly like a wizard. “Familiar's Spells” is your “known” list here. The familiar-link mechanics themselves (losing access if the familiar dies, etc.) aren't modeled.",
    grantsAllCantrips: true,
    preparesFromClassList: false,
  },
  shaman: {
    preparation: "prepared",
    // Shaman's Spells per Day table is numerically identical to the
    // cleric's/wizard's (PF1 ACG SRD — verified against aonprd.com's "Table:
    // Shaman": exact match at every level, including the L20 all-4s row), so
    // the cleric progression table is reused rather than duplicated — same
    // posture as `cleric`/`druid` above.
    progression: "shaman",
    knownLabel: "Shaman List",
    learnGuidance:
      "Shamans have no spellbook and nothing to learn: the entire shaman spell list below is always available to prepare from. Her chosen spirit (see the Spirit picker) also grants a Spirit Magic spell list, one spell per spell level, 1st through 9th, shown as bonus known spells once she can cast that level. RAW she can additionally cast ONE of those spirit-magic spells per spell level per day SPONTANEOUSLY, without expending a normal prepared slot, tracked as its own bonus-slot pool in the tracker's Spells panel (Spirit Magic section, below your ordinary prepared loadout).",
    blurb:
      "Prepared divine caster: there's no “known” list to curate: prepare any spell(s) from the full shaman list each day, plus your spirit's Spirit Magic bonus spells (shown once accessible), one bonus spontaneous slot per spell level, tracked separately in the tracker's Spirit Magic section. Spirit-specific hexes (see the Hexes picker) are a separate class feature, not part of casting.",
    grantsAllCantrips: true,
    preparesFromClassList: true,
  },
  warpriest: {
    preparation: "prepared",
    progression: "warpriest",
    knownLabel: "Warpriest List",
    learnGuidance:
      "Warpriests have no spellbook and nothing to learn: the entire warpriest list below is always available to prepare from, including orisons.",
    blurb:
      "Prepared divine caster: there's no “known” list to curate: prepare any spell(s) from the full warpriest list each day, plus orisons at will. (Sacred weapon, blessings, and fervor are separate class features, not modeled as part of casting.)",
    grantsAllCantrips: true,
    preparesFromClassList: true,
  },
  hunter: {
    preparation: "spontaneous",
    // Hunter's Spells per Day / Spells Known tables (ACG) are numerically
    // identical to the bard's (verified against the raw "Table: Hunter" /
    // "Table: Hunter Spells Known" on legacy.aonprd.com, both capping at
    // 6th-level spells with the same known-count progression), so the bard
    // progression tables are reused rather than duplicated — same posture as
    // `oracle: progression: "sorcerer"` above.
    progression: "bard",
    knownProgression: "bard",
    knownLabel: "Spells Known",
    learnGuidance:
      "Unlike druids and rangers, a hunter's spell selection is extremely limited: she learns a fixed set of spells known at each level (see spells-known table), including a limited number of orisons, drawn from the combined druid/ranger list. She begins play knowing four 0-level spells and two 1st-level spells of her choice.",
    blurb:
      "Spontaneous divine caster: you know a limited set of spells and cast any of them on the fly by spending a slot of the appropriate level. No daily preparation needed; orisons (cantrips) are cast at will once known. (Animal Focus and the animal companion are separate class features, not modeled as part of casting.)",
    grantsAllCantrips: false,
    preparesFromClassList: false,
  },
  bloodrager: {
    preparation: "spontaneous",
    progression: "bloodrager",
    knownProgression: "bloodrager",
    knownLabel: "Spells Known",
    learnGuidance:
      "Bloodragers gain no spellcasting at all until 4th level, learning a fixed set of spells known from the bloodrager list from then on (see spells-known table). Bloodragers never gain cantrips/orisons.",
    blurb:
      "Spontaneous arcane caster: you gain no spells until 4th level, then know a limited set of spells (up to 4th level) and cast any of them on the fly by spending a slot of the appropriate level. No daily preparation needed. (Bloodline bonus spells and bloodrage are separate class features, not modeled here.)",
    grantsAllCantrips: false,
    preparesFromClassList: false,
  },
  antipaladin: {
    preparation: "prepared",
    // Antipaladin (APG) is a mirror of paladin: "His base daily spell
    // allotment is the same as that of a paladin" (vendored "Antipaladin
    // Spells" class-feature description, verbatim) — reuses the paladin
    // progression table (`antipaladin: PALADIN_RANGER_SPELLS_PER_DAY` in
    // `@pf1/engine` `tables.ts`) rather than duplicating it, same posture as
    // `oracle: sorcerer` above.
    progression: "antipaladin",
    knownLabel: "Antipaladin List",
    learnGuidance:
      "Antipaladins have no spellbook and nothing to learn: the entire antipaladin spell list below is always available to prepare from once you reach 4th level. Antipaladins never gain cantrips.",
    blurb:
      "Prepared divine caster: there's no “known” list to curate: prepare any spell(s) from the full antipaladin list each day, from spell level 1 up to a maximum of 4th, starting at 4th level.",
    grantsAllCantrips: false,
    preparesFromClassList: true,
  },
  summonerUnchained: {
    preparation: "spontaneous",
    // Summoner (Unchained)'s Spells per Day / Spells Known tables (PZO1128)
    // are numerically identical to the base summoner's — see
    // `SUMMONER_UNCHAINED_SPELLS_PER_DAY`/`_KNOWN`'s doc comment in
    // `@pf1/engine` `tables.ts` — so its own `"summonerUnchained"`
    // progression/knownProgression tags alias the summoner's tables under the
    // hood, same posture as `oracle: sorcerer` above. Its SPELL LIST itself
    // does differ (vendored separately as `refData.spellLists.summonerUnchained`
    // — e.g. Haste/Slow moved from 2nd to 3rd level vs. the base summoner
    // list), which `casterClassesOf`/`knownSpellsFor` already resolve
    // correctly since both are keyed by classTag, not by progression.
    progression: "summonerUnchained",
    knownProgression: "summonerUnchained",
    knownLabel: "Spells Known",
    learnGuidance:
      "Summoners learn a fixed set of spells known at each level from the (very short) summoner spell list (see spells-known table), starting with 4 orisons and 2 1st-level spells at 1st level. You can cast any spell you know by spending a slot of that level; orisons (cantrips) are cast at will once known. Summoners cap out at 6th-level spells. (The eidolon, life link, and the summoner's other companion-focused class features are a separate subsystem, not modeled here, same posture as the base summoner.)",
    blurb:
      "Spontaneous arcane caster: you know a limited set of spells drawn from the Unchained summoner list and cast any of them on the fly by spending a slot of the appropriate level. No daily preparation needed.",
    grantsAllCantrips: false,
    preparesFromClassList: false,
  },
  mesmerist: {
    preparation: "spontaneous",
    // Mesmerist's Spells per Day / Spells Known tables (Occult Adventures)
    // are numerically identical to the bard's (verified against aonprd.com,
    // all 20 rows for both tables), so the bard progression tables are
    // reused rather than duplicated — same posture as
    // inquisitor/summoner/skald/hunter above.
    progression: "mesmerist",
    knownProgression: "mesmerist",
    knownLabel: "Spells Known",
    learnGuidance:
      "Mesmerists learn a fixed set of spells known at each level from the mesmerist spell list (see spells-known table), starting with 4 knacks (0-level spells) and 2 first-level spells at 1st level. You can cast any spell you know by spending a slot of that level; knacks are cast at will once known. Mesmerists cap out at 6th-level spells. (Mesmerist Tricks, a resource pool, and the display-only Consummate Liar and Painful Stare bonuses are separate class features; which specific tricks are implanted is not modeled, same posture as other prose-only, choice-bearing subsystems in this engine.)",
    blurb:
      "Spontaneous psychic caster: you know a limited set of spells drawn from the mesmerist list and cast any of them on the fly by spending a slot of the appropriate level. No daily preparation needed. Psychic magic is not arcane, so no arcane spell failure applies.",
    grantsAllCantrips: false,
    preparesFromClassList: false,
  },
  occultist: {
    preparation: "spontaneous",
    // Occultist's Spells per Day table (Occult Adventures) is numerically
    // identical to the bard's (verified against aonprd.com, all 20 rows) —
    // same posture as hunter's direct bard-table reuse above. UNLIKE every
    // other spontaneous model in this registry, occultist deliberately has
    // NO `knownProgression`: the SRD publishes no generic "Spells Known"
    // table for this class at all. An occultist's spells known are instead
    // granted entirely by her implement schools (two chosen at 1st level,
    // one more at 2nd level and every 4 levels thereafter, to a maximum of
    // seven, repeatable to learn extra spells from the same school — see
    // `model/occultistImplements.ts` and the builder's `ImplementPicker`;
    // resonant/focus powers ride the same picker), each granting one spell
    // per accessible spell level. Leaving `knownProgression` unset here
    // means the STATIC `spellsKnownLimitsByLevel` table lookup can't express
    // this cap (it depends on `doc.build.occultistImplements`, not just
    // class level) — `model/preparedSpells.ts`'s
    // `occultistKnownSpellLimitsByLevel` is the doc-aware replacement the
    // builder's known-spell picker actually uses.
    progression: "occultist",
    knownLabel: "Spells Known",
    learnGuidance:
      "An occultist's spells known are governed by her implement schools: add spells to your known list according to your implement selections (see the Implements picker). She gains two implement schools at 1st level, a further school at 2nd level and every 4 levels thereafter (to a maximum of seven; a school can be picked more than once to learn an extra spell from it), each granting one spell of every spell level she can cast, INCLUDING knacks (0-level). Your known-spell cap at every level equals your total implement picks, shown as an advisory limit, same soft posture as a sorcerer's spells-known cap. Mental Focus (a resource pool spent to activate focus powers) rides the generic per-day pool pipeline; resonant and focus powers themselves are picked in the Implements section, not part of casting.",
    blurb:
      "Spontaneous psychic caster: casts spells known from her implement schools by spending a slot of the appropriate level. No daily preparation needed. Psychic magic is not arcane, so no arcane spell failure applies. Implements, resonant powers, and focus powers are picked in the Implements section, not here.",
    grantsAllCantrips: false,
    preparesFromClassList: false,
  },
  spiritualist: {
    preparation: "spontaneous",
    // Spiritualist's Spells per Day / Spells Known tables (Occult
    // Adventures) are numerically identical to the bard's (verified against
    // aonprd.com, all 20 rows for both tables) — same posture as
    // inquisitor/summoner/skald/hunter/mesmerist above. Note the governing
    // ability is Wisdom, not Charisma — unlike most other 6-level
    // spontaneous casters in this registry.
    progression: "spiritualist",
    knownProgression: "spiritualist",
    knownLabel: "Spells Known",
    learnGuidance:
      "Spiritualists learn a fixed set of spells known at each level from the spiritualist spell list (see spells-known table), starting with 4 knacks (0-level spells) and 2 first-level spells at 1st level. You can cast any spell you know by spending a slot of that level; knacks are cast at will once known. Spiritualists cap out at 6th-level spells. (The phantom, the spiritualist's eidolon-like companion, is a separate subsystem, not modeled here, same posture as the summoner's eidolon.)",
    blurb:
      "Spontaneous psychic caster: you know a limited set of spells drawn from the spiritualist list and cast any of them on the fly by spending a slot of the appropriate level. No daily preparation needed. Psychic magic is not arcane, so no arcane spell failure applies.",
    grantsAllCantrips: false,
    preparesFromClassList: false,
  },
  psychic: {
    preparation: "spontaneous",
    // Psychic's Spells per Day AND Spells Known tables (Occult Adventures)
    // are numerically identical to the sorcerer's — verified against the raw
    // "Table: Psychic" / "Table: Psychic Spells Known" on legacy.aonprd.com,
    // exact match at every one of the 20 levels for both tables — so the
    // sorcerer progression tables are reused rather than duplicated, same
    // posture as `oracle` above (which reuses both the same way).
    progression: "psychic",
    knownProgression: "sorcerer",
    knownLabel: "Spells Known",
    learnGuidance:
      "Psychics learn a fixed set of spells known at each level from the psychic spell list, shown in the spells-known table: 4 knacks and 2 first-level spells at 1st level. The counts are fixed and not adjusted by Intelligence. Your discipline, chosen in the Discipline picker, grants one additional bonus spell known at 1st level, 4th level, and every 2 levels after that, through 18th.",
    blurb:
      "Spontaneous psychic caster, Intelligence based: cast any known spell by spending a slot of the appropriate level, no daily preparation needed. Knacks are cast at will once known. Psychic magic is neither arcane nor divine, so no arcane spell failure applies.",
    grantsAllCantrips: false,
    preparesFromClassList: false,
  },
  medium: {
    preparation: "spontaneous",
    progression: "medium",
    knownProgression: "medium",
    knownLabel: "Spells Known",
    learnGuidance:
      "Mediums gain no spellcasting at all until 4th level (2 knacks at 1st level aside: knacks are known from 1st but the first real spell slot arrives at 4th), learning a fixed set of spells known from the medium list from then on (see spells-known table); the counts are fixed and not adjusted by Charisma. Mediums cap out at 4th-level spells.",
    blurb:
      "Spontaneous psychic caster, Charisma based: spells cap at 4th level and don't start until 4th class level, though knacks are known from 1st and cast at will. Cast any known spell by spending a slot of the appropriate level, no daily preparation needed. Spirits, the channeled legend chosen at each day's seance, plus spirit surge, shared seance, and taboos, aren't modeled.",
    grantsAllCantrips: false,
    preparesFromClassList: false,
  },
  prophetOfKalistrade: {
    preparation: "spontaneous",
    progression: "prophetOfKalistrade",
    knownProgression: "prophetOfKalistrade",
    knownLabel: "Spells Known",
    learnGuidance:
      "Prophets of Kalistrade learn a fixed set of spells known at each level (see spells-known table), drawn from the sorcerer/wizard list but limited to divination and enchantment, up to 4th level. Two more spells join the list at each even prophet level (divine favor and floating disk at 2nd, through discern lies and divination at 10th); they appear on the list from the start, so wait for that level before taking one. No cantrips.",
    blurb:
      "Spontaneous arcane caster, Charisma based: cast any known spell by spending a slot of the appropriate level, no daily preparation needed. Purchase Spells (casting a known spell by sacrificing gold) is not tracked here.",
    grantsAllCantrips: false,
    preparesFromClassList: false,
  },
  redMantisAssassin: {
    preparation: "spontaneous",
    progression: "redMantisAssassin",
    knownProgression: "redMantisAssassin",
    knownLabel: "Spells Known",
    learnGuidance:
      "Red Mantis assassins learn a fixed set of spells known at each level (see spells-known table), drawn from the sorcerer/wizard list but limited to illusion and transmutation, up to 4th level. Two more spells join the list at each even assassin level (obscuring mist and true strike at 2nd, through dimension door and modify memory at 10th); they appear on the list from the start, so wait for that level before taking one. No cantrips.",
    blurb:
      "Spontaneous arcane caster, Charisma based: cast any known spell by spending a slot of the appropriate level, no daily preparation needed. No arcane spell failure in light armor.",
    grantsAllCantrips: false,
    preparesFromClassList: false,
  },
};

export const CASTER_MODELS: Record<string, CasterModel> = Object.fromEntries(
  Object.entries(CASTER_MODEL_DEFS).map(([tag, def]) => [
    tag,
    { ...def, ability: CASTING_ABILITY[tag] ?? "int" },
  ]),
);

/** Returns the CasterModel for `tag`, or `undefined` if it is not in the registry. */
export function casterModelFor(tag: string): CasterModel | undefined {
  return CASTER_MODELS[tag];
}

// ---------------------------------------------------------------------------
// Granted cantrips
// ---------------------------------------------------------------------------

/**
 * The cantrips (level-0 spells) a caster with `grantsAllCantrips` knows for
 * free, derived from the class spell list. Sorted by name. Empty when the
 * class has no vendored spell list. Callers should only invoke this for models
 * whose `grantsAllCantrips` is true; the grant semantics are the caller's
 * responsibility (this just reads the level-0 slice of the class list).
 */
export function grantedCantrips(
  refData: RefData,
  casterTag: string,
): { id: string; name: string }[] {
  const ids = refData.spellLists[casterTag]?.[0];
  if (!ids) return [];
  const out: { id: string; name: string }[] = [];
  for (const id of ids) {
    const sp = refData.spells[id];
    out.push({ id, name: sp?.name ?? id });
  }
  return out.sort((a, b) => a.name.localeCompare(b.name));
}

// ---------------------------------------------------------------------------
// Spell slots per day
// ---------------------------------------------------------------------------

/** Slot capacity at one spell level: base (table) + bonus (ability) + adjustment = total. */
export interface SpellSlotLevel {
  /** Spell level, 0–9. */
  level: number;
  /** Base slots from the class progression table. */
  base: number;
  /** Bonus slots from a high casting ability (0 for cantrips). */
  bonus: number;
  /**
   * Summed casting-economy adjustment folded into `total` (see
   * {@link CastingDeltas}); present only when nonzero. May exceed what
   * `total` actually moved when the clamp at 0 bit.
   */
  adjustment?: number;
  /** Slots available to prepare at this level (never below 0). */
  total: number;
}

/**
 * Highest spell level `progression` ever grants at any class level (read off
 * class level 20, the top of every progression table) — the ceiling a
 * quarter/half-caster's or 6-level caster's early-bonus-spells homebrew must
 * never exceed, even under `"all"` (see {@link spellSlotsByLevel}'s
 * `earlyBonusSpells` parameter).
 */
function maxEverSpellLevel(progression: SpellProgression): number {
  for (let level = 9; level >= 1; level--) {
    if (baseSpellsPerDay(progression, 20, level) !== null) return level;
  }
  return 0;
}

/**
 * Spell levels the early-bonus-spells homebrew (`earlyBonusSpells`) unlocks
 * on top of the RAW-accessible levels at `classLevel` — i.e. levels the class
 * progression table hasn't reached yet, but which are unlocked anyway by
 * {@link bonusSpellsForLevel}. Shared by {@link spellSlotsByLevel} (to emit
 * the bonus-only slot rows) and {@link unlockedSpellLevels} (to report the
 * unlocked level set), so the three guards stay in one place:
 *
 * 1. The caster must already have SOME RAW-accessible level at `classLevel`
 *    (a delayed caster like paladin/ranger gets nothing from this rule until
 *    their class table itself grants a level, e.g. paladin/ranger level 4).
 * 2. The level must be within the setting's cap (`"toSecond"` → 2nd,
 *    `"all"` → 9th) AND within {@link maxEverSpellLevel} — a bard never gets
 *    an early 7th-level slot just because Charisma is high enough to qualify.
 * 3. {@link bonusSpellsForLevel} must actually grant a bonus slot at that
 *    level for `abilityMod`.
 */
function earlyBonusLevels(
  model: CasterModel,
  classLevel: number,
  abilityMod: number,
  earlyBonusSpells: "toSecond" | "all" | undefined,
): number[] {
  if (!earlyBonusSpells) return [];
  if (accessibleSpellLevels(model, classLevel).length === 0) return [];
  const settingCap = earlyBonusSpells === "toSecond" ? 2 : 9;
  const cap = Math.min(settingCap, maxEverSpellLevel(model.progression));
  const out: number[] = [];
  for (let level = 1; level <= cap; level++) {
    if (baseSpellsPerDay(model.progression, classLevel, level) !== null) continue;
    if (bonusSpellsForLevel(abilityMod, level) > 0) out.push(level);
  }
  return out;
}

/**
 * Slots-per-day for every spell level the caster can access at `classLevel`,
 * combining the engine's base table with ability bonus spells. Levels with no
 * access (base `null`) are omitted, UNLESS `earlyBonusSpells` is set and the
 * level qualifies for early access (see {@link earlyBonusLevels}) — such a
 * level is emitted with `base: 0` (the class table still hasn't reached it,
 * only the bonus-spells homebrew has). `abilityMod` is the final
 * casting-ability modifier from the computed sheet.
 */
export function spellSlotsByLevel(
  model: CasterModel,
  classLevel: number,
  abilityMod: number,
  earlyBonusSpells?: "toSecond" | "all",
  slotDeltas?: CastingDeltas,
): SpellSlotLevel[] {
  const out: SpellSlotLevel[] = [];
  const early = new Set(earlyBonusLevels(model, classLevel, abilityMod, earlyBonusSpells));
  for (let level = 0; level <= 9; level++) {
    const base = baseSpellsPerDay(model.progression, classLevel, level);
    if (base === null && !early.has(level)) continue;
    const bonus = bonusSpellsForLevel(abilityMod, level);
    const adjustment = deltaAt(slotDeltas, level);
    out.push({
      level,
      base: base ?? 0,
      bonus,
      ...(adjustment !== 0 ? { adjustment } : {}),
      total: Math.max(0, (base ?? 0) + bonus + adjustment),
    });
  }
  return out;
}

/**
 * Spell levels (0–9) this caster can access at `classLevel`, per the base
 * progression table. Ability-score bonus spells never unlock a new level, so
 * (unlike {@link spellSlotsByLevel}) this needs no ability modifier — it's
 * cheap to call from the builder, before a computed sheet exists, to filter
 * a spell-list reference down to what's actually reachable yet.
 *
 * Deliberately UNCHANGED by the early-bonus-spells homebrew — callers that
 * need a prerequisite-style "can this caster cast spells of level N at all"
 * check (e.g. `classPrereqs.ts`) must keep using this, not
 * {@link unlockedSpellLevels}: a homebrew slot that comes and goes with an
 * Int headband shouldn't satisfy a prestige-class prerequisite.
 */
export function accessibleSpellLevels(model: CasterModel, classLevel: number): number[] {
  const out: number[] = [];
  for (let level = 0; level <= 9; level++) {
    if (baseSpellsPerDay(model.progression, classLevel, level) !== null) out.push(level);
  }
  return out;
}

/**
 * {@link accessibleSpellLevels}, plus whatever extra levels the
 * early-bonus-spells homebrew unlocks (see {@link earlyBonusLevels} for the
 * three guards). A superset used everywhere the UI decides which spell
 * levels are usable for slot display, preparation, and spell pickers — NOT
 * for prestige-class casting prerequisites (see {@link accessibleSpellLevels}).
 */
export function unlockedSpellLevels(
  model: CasterModel,
  classLevel: number,
  abilityMod: number,
  earlyBonusSpells?: "toSecond" | "all",
): number[] {
  const raw = accessibleSpellLevels(model, classLevel);
  const early = earlyBonusLevels(model, classLevel, abilityMod, earlyBonusSpells);
  return [...new Set([...raw, ...early])].sort((a, b) => a - b);
}

// ---------------------------------------------------------------------------
// Spells-known limits (spontaneous casters)
// ---------------------------------------------------------------------------

/**
 * Maximum spells known at each accessible spell level for a spontaneous caster.
 * Levels with no access (null) are omitted. Only meaningful when the model has
 * a `knownProgression`. Returns empty array for prepared casters.
 */
export function spellsKnownLimitsByLevel(
  model: CasterModel,
  classLevel: number,
  knownDeltas?: CastingDeltas,
): { level: number; limit: number }[] {
  if (!model.knownProgression) return [];
  const out: { level: number; limit: number }[] = [];
  for (let level = 0; level <= 9; level++) {
    const limit = baseSpellsKnown(model.knownProgression, classLevel, level);
    if (limit === null) continue;
    out.push({ level, limit: Math.max(0, limit + deltaAt(knownDeltas, level)) });
  }
  return out;
}

/**
 * Class level at which `model`'s progression table first grants access to
 * `spellLevel` at all, or `undefined` if the class never reaches it (e.g.
 * asking a 6th-level caster about spell level 9). Reads the per-day table
 * (`baseSpellsPerDay`, always present) rather than requiring a
 * `knownProgression` — the per-day and spells-known tables always go
 * null/non-null together at every SRD-published class level (a class never
 * gains slots to cast a level before it can select spells of that level, or
 * vice versa), so this also works for occultist, whose known-spell cap has no
 * separate table at all (see `CASTER_MODELS.occultist`'s doc comment). Used to
 * tell a spontaneous caster's spell picker when a not-yet-reached level
 * actually unlocks, distinct from the soft over-the-known-cap advisory.
 */
export function spellLevelUnlockClassLevel(
  model: CasterModel,
  spellLevel: number,
): number | undefined {
  for (let classLevel = 1; classLevel <= 20; classLevel++) {
    if (baseSpellsPerDay(model.progression, classLevel, spellLevel) !== null) return classLevel;
  }
  return undefined;
}

// ---------------------------------------------------------------------------
// Spells-prepared capacity ("hybrid" caster, e.g. arcanist)
// ---------------------------------------------------------------------------

/**
 * Maximum number of distinct spells a `"hybrid"` caster (e.g. arcanist) may
 * have PREPARED (readied from her spellbook) at each spell level, including
 * cantrips (level 0) — unlike {@link spellSlotsByLevel}'s per-day slot pool,
 * this is RAW never adjusted by ability-score bonus spells (no vendored/SRD
 * bonus column for "spells prepared"). Levels with no access (null) are
 * omitted. Returns empty array when the model has no `preparedProgression`.
 *
 * The early-bonus-spells homebrew is the one exception: when `earlyBonusSpells`
 * and `abilityMod` are both passed, a level the prepared-progression table
 * hasn't reached yet but that {@link spellSlotsByLevel} unlocks early gets a
 * capacity equal to that level's bonus slot count — otherwise the early cast
 * slot(s) `spellSlotsByLevel` grants would have nothing preparable to fill
 * them. Omit both parameters (or pass no `earlyBonusSpells`) to keep the
 * RAW-only, table-driven result.
 */
export function preparedCapacityByLevel(
  model: CasterModel,
  classLevel: number,
  abilityMod?: number,
  earlyBonusSpells?: "toSecond" | "all",
  preparedDeltas?: CastingDeltas,
): { level: number; limit: number }[] {
  if (!model.preparedProgression) return [];
  const out: { level: number; limit: number }[] = [];
  for (let level = 0; level <= 9; level++) {
    const limit = baseSpellsPrepared(model.preparedProgression, classLevel, level);
    if (limit === null) continue;
    out.push({ level, limit: Math.max(0, limit + deltaAt(preparedDeltas, level)) });
  }
  if (earlyBonusSpells !== undefined && abilityMod !== undefined) {
    const covered = new Set(out.map((o) => o.level));
    for (const level of earlyBonusLevels(model, classLevel, abilityMod, earlyBonusSpells)) {
      if (covered.has(level)) continue;
      out.push({ level, limit: bonusSpellsForLevel(abilityMod, level) });
    }
    out.sort((a, b) => a.level - b.level);
  }
  return out;
}

// ---------------------------------------------------------------------------
// Spell detail helpers (Task 2)
// ---------------------------------------------------------------------------

/**
 * Save DC for a spell: 10 + spell level + casting-ability modifier.
 * Only meaningful when the spell actually allows a saving throw.
 *
 * @example
 *   spellSaveDC(3, 4) // → 17  (10 + 3 + 4)
 */
export function spellSaveDC(spellLevel: number, abilityMod: number): number {
  return 10 + spellLevel + abilityMod;
}

/**
 * Concentration check DC to cast defensively (to avoid provoking an AoO):
 * 15 + 2 × spell level. This is the standard PF1 defensive-casting DC.
 *
 * @example
 *   concentrationDC(3) // → 21  (15 + 6)
 *   concentrationDC(0) // → 15  (cantrips)
 */
export function concentrationDC(spellLevel: number): number {
  return 15 + 2 * spellLevel;
}

// ---------------------------------------------------------------------------
// Concentration DC reference table (CRB p.206-207) — every situation OTHER
// than defensive casting (see `concentrationDC` above).
// ---------------------------------------------------------------------------

/**
 * One row of PF1's "Concentration Checks" table (CRB p.206-207, "Injuries
 * and Distractions"). Every DC is `base(spellLevel) [+ externalAmount]` —
 * `base` is the part this app can compute unassisted; `externalTerm`, when
 * present, names an amount the sheet has no way to know (damage just taken,
 * an opponent's CMB, ...) so the reference table shows the known part plus a
 * plain-language reminder of what to add, rather than inventing a number or
 * silently omitting the row. This is a display/reference surface only — the
 * app computes and explains a DC, it never rolls the check itself.
 */
export interface ConcentrationScenario {
  id: string;
  /** Short label for the triggering situation. */
  label: string;
  /** The DC's fixed part (10/15/20 + spell level, or 5 for the mildest wind row) at a given spell level. */
  base: (spellLevel: number) => number;
  /** Name of an amount this DC also adds that the app cannot know, e.g. "damage taken" — undefined when `base` is the whole DC. */
  externalTerm?: string;
}

/**
 * Every "Concentration Checks" table row except defensive casting (which
 * gets its own top-level {@link concentrationDC} — it's the one every spell
 * row shows inline, per `SpellDetail`). Order matches the CRB table's own
 * grouping: injury/damage rows, then the grappled row, then the four
 * motion/weather rows (increasing severity), then entangled, then the
 * generic "affected by a non-damaging spell" catch-all.
 */
export const CONCENTRATION_SCENARIOS: readonly ConcentrationScenario[] = [
  {
    id: "injured",
    label: "Injured while casting (took damage this turn)",
    base: (lvl) => 10 + lvl,
    externalTerm: "the damage taken",
  },
  {
    id: "continuousDamage",
    label: "Taking continuous damage (ongoing fire, etc.)",
    base: (lvl) => 10 + lvl,
    externalTerm: "half the damage last dealt",
  },
  {
    id: "grappled",
    label: "Grappled or pinned",
    base: (lvl) => 10 + lvl,
    externalTerm: "the grappler's CMB",
  },
  {
    id: "vigorousMotion",
    label: "Vigorous motion (moving mount, small boat in rough water, a wagon)",
    base: (lvl) => 10 + lvl,
  },
  {
    id: "violentMotion",
    label: "Violent motion (rowboat in rough water, wagon on a rough road, a mount at a run)",
    base: (lvl) => 15 + lvl,
  },
  {
    id: "extremelyViolentMotion",
    label: "Extremely violent motion (earthquake, storm-tossed ship)",
    base: (lvl) => 20 + lvl,
  },
  {
    id: "windRainSleet",
    label: "High wind carrying blinding rain or sleet",
    base: (lvl) => 5 + lvl,
  },
  {
    id: "windHailDebris",
    label: "Wind-driven hail, dust, or debris",
    base: (lvl) => 10 + lvl,
  },
  {
    id: "entangled",
    label: "Entangled (net, tanglefoot bag, or similar)",
    base: (lvl) => 15 + lvl,
  },
  {
    id: "nonDamagingSpell",
    label: "Affected by another non-damaging spell effect while casting",
    base: (lvl) => lvl,
    externalTerm: "that effect's save DC",
  },
] as const;

/** One resolved row of {@link CONCENTRATION_SCENARIOS} at a specific spell level, ready to display. */
export interface ConcentrationScenarioResult {
  id: string;
  label: string;
  /** The known part of the DC (`base(spellLevel)`, or `base(spellLevel) + externalTerm's amount` — unknowable here). */
  dc: number;
  externalTerm?: string;
}

/**
 * Every non-defensive-casting concentration DC at `spellLevel`, resolved for
 * display (see {@link ConcentrationScenario} for the "known part + named
 * external amount" shape). Order matches {@link CONCENTRATION_SCENARIOS}.
 */
export function concentrationScenarios(spellLevel: number): ConcentrationScenarioResult[] {
  return CONCENTRATION_SCENARIOS.map((s) => ({
    id: s.id,
    label: s.label,
    dc: s.base(spellLevel),
    externalTerm: s.externalTerm,
  }));
}

// ---------------------------------------------------------------------------
// Bloodline bonus spells (sorcerer)
// ---------------------------------------------------------------------------

/**
 * Bloodline bonus spells known at `sorcererLevel` for the given `bloodlineTag`.
 * PF1 rule: a bloodline's level-`L` spell (1-indexed spell level) is unlocked
 * at sorcerer level `2L+1`. Returns the ids of unlocked bloodline spells (only
 * those whose spell level ≤ floor((sorcererLevel-1)/2)). Empty if the tag is
 * unknown to refData or the sorcererLevel is below 3. Sorted by name.
 *
 * These are *bonus* spells known — the builder adds them to the displayed
 * known list automatically and they do NOT count against the spells-known cap.
 *
 * @example
 *   bloodlineSpellsKnown(ref, "Draconic", 7)  // → spells of level 1..3
 *   bloodlineSpellsKnown(ref, "Draconic", 2)  // → []  (starts at L3)
 */
export function bloodlineSpellsKnown(
  refData: RefData,
  bloodlineTag: string | undefined,
  sorcererLevel: number,
): { id: string; name: string; level: number }[] {
  if (!bloodlineTag) return [];
  const list = refData.bloodlineSpellLists[bloodlineTag];
  if (!list) return [];
  const out: { id: string; name: string; level: number }[] = [];
  for (let level = 1; level <= 9; level++) {
    if (2 * level + 1 > sorcererLevel) break;
    for (const id of list[level] ?? []) {
      const sp = refData.spells[id];
      out.push({ id, name: sp?.name ?? id, level });
    }
  }
  return out.sort((a, b) => a.name.localeCompare(b.name));
}

// ---------------------------------------------------------------------------
// Bloodline bonus spells (bloodrager)
// ---------------------------------------------------------------------------

/**
 * Bloodrager bloodline bonus spells known at `bloodragerLevel` for the given
 * `bloodlineTag`. Unlike {@link bloodlineSpellsKnown}'s `2*spellLevel+1`
 * sorcerer cadence, a bloodrager bloodline grants exactly ONE bonus spell
 * each at a fixed 7th/10th/13th/16th-level schedule (PF1 RAW) — see
 * `@pf1/engine` `bloodrager-bloodlines.ts`'s doc comment for why this can't
 * reuse `refData.bloodlineSpellLists`.
 *
 * `BLOODRAGER_BLOODLINES[tag].bonusSpells` carries spell NAMES only (hand-
 * authored, not vendored-id-resolved) — resolved here against
 * `refData.spells` by exact case-insensitive name match. A name with no
 * match in the current vendored slice (a data-version drift, or none at all
 * for a niche spell) still returns an entry, with `id` set to the bloodline-
 * scoped synthetic id (`bloodline:<tag>:<grantedAtLevel>`) rather than a
 * crash — matching the project's soft-degradation posture (e.g.
 * `mysterySpellsKnown`'s "falls back to the table's own `name`" comment).
 *
 * These are *bonus* spells known — same "doesn't count against the cap"
 * status as {@link bloodlineSpellsKnown} — though, unlike that function's
 * caller, the current builder doesn't yet splice these into the known-spells
 * list UI (display-only preview via `BloodragerBloodlinePicker`).
 *
 * @example
 *   bloodragerBonusSpellsKnown(ref, "Abyssal", 10)
 *   // → [{ grantedAtLevel: 7, name: "Ray of Enfeeblement", ... },
 *   //    { grantedAtLevel: 10, name: "Bull's Strength", ... }]
 *   bloodragerBonusSpellsKnown(ref, "Abyssal", 6)  // → []  (starts at 7th)
 */
export function bloodragerBonusSpellsKnown(
  refData: RefData,
  bloodlineTag: string | undefined,
  bloodragerLevel: number,
): { id: string; name: string; grantedAtLevel: 7 | 10 | 13 | 16; spellLevel?: number }[] {
  if (!bloodlineTag) return [];
  const bloodline = BLOODRAGER_BLOODLINES[bloodlineTag];
  if (!bloodline) return [];
  const byName = new Map(
    Object.entries(refData.spells).map(([id, sp]) => [
      sp.name.toLowerCase(),
      { id, level: sp.level },
    ]),
  );
  const out: { id: string; name: string; grantedAtLevel: 7 | 10 | 13 | 16; spellLevel?: number }[] =
    [];
  for (const entry of bloodline.bonusSpells) {
    if (entry.grantedAtLevel > bloodragerLevel) continue;
    const resolved = byName.get(entry.name.toLowerCase());
    out.push({
      id: resolved?.id ?? `bloodline:${bloodlineTag}:${entry.grantedAtLevel}`,
      name: entry.name,
      grantedAtLevel: entry.grantedAtLevel,
      spellLevel: resolved?.level,
    });
  }
  return out;
}

// ---------------------------------------------------------------------------
// Oracle mystery + curse bonus spells
// ---------------------------------------------------------------------------

/**
 * Oracle mystery bonus spells known at `oracleLevel` for the given
 * `mysteryTag`. Unlike {@link bloodlineSpellsKnown}'s `2L+1` formula, a
 * mystery grants exactly one bonus spell at oracle level 2 and every two
 * levels thereafter (PF1 RAW), so `OracleMysteryDef.bonusSpells` is already
 * keyed by the ORACLE level that unlocks it (see `@pf1/engine`
 * `oracle-mysteries.ts`'s doc comment) — this just filters by that level and
 * resolves each entry's vendored spell id against `refData.spells` (falling
 * back to the table's own `name` if a data drift ever drops the id).
 *
 * These are *bonus* spells known — the tracker/builder add them to the
 * displayed known list automatically and they do NOT count against the
 * spells-known cap.
 *
 * `replacedLevels` drops the entries an active archetype's Bonus Spell
 * schedule replaces ("These bonus spells replace the oracle's mystery bonus
 * spells from these levels") — pass
 * `sheet.bonusKnownSpells?.mysteryReplacedLevels` through; `"all"` empties
 * the list.
 *
 * @example
 *   mysterySpellsKnown(ref, "life", 5)  // → [Detect Undead, Lesser Restoration]
 *   mysterySpellsKnown(ref, "life", 1)  // → []  (starts at oracle level 2)
 */
export function mysterySpellsKnown(
  refData: RefData,
  mysteryTag: string | undefined,
  oracleLevel: number,
  replacedLevels?: readonly number[] | "all",
): { id: string; name: string; level: number }[] {
  if (!mysteryTag) return [];
  if (replacedLevels === "all") return [];
  const mystery = ORACLE_MYSTERIES[mysteryTag];
  if (!mystery) return [];
  const replaced = new Set(replacedLevels ?? []);
  return mystery.bonusSpells
    .filter((sp) => sp.level <= oracleLevel && !replaced.has(sp.level))
    .map((sp) => ({ id: sp.id, name: refData.spells[sp.id]?.name ?? sp.name, level: sp.level }))
    .sort((a, b) => a.name.localeCompare(b.name));
}

/**
 * Oracle curse bonus spells known at `oracleLevel` for the given `curseTag`
 * (only "haunted" grants any, at 1st/5th/10th/15th level). Same shape and
 * "bonus, uncapped" posture as {@link mysterySpellsKnown}.
 */
export function curseSpellsKnown(
  refData: RefData,
  curseTag: string | undefined,
  oracleLevel: number,
): { id: string; name: string; level: number }[] {
  if (!curseTag) return [];
  const curse = ORACLE_CURSES[curseTag];
  if (!curse?.bonusSpells) return [];
  return curse.bonusSpells
    .filter((sp) => sp.level <= oracleLevel)
    .map((sp) => ({ id: sp.id, name: refData.spells[sp.id]?.name ?? sp.name, level: sp.level }))
    .sort((a, b) => a.name.localeCompare(b.name));
}

// ---------------------------------------------------------------------------
// Cure/inflict/summon-nature's-ally "spell lines" — PF1's three name-defined
// spell groups, used by the oracle's auto-known cure/inflict grant below and
// by the cleric/druid spontaneous-conversion casting in
// `model/preparedSpells.ts`.
// ---------------------------------------------------------------------------

export type ChannelSpellLine = "cure" | "inflict" | "summonNature";

/**
 * Name prefix for each spell line (case-insensitive, followed by a space) —
 * a PREFIX match, not a substring match: the vendored data has unrelated
 * spells (Obscure Object, Obscured Script, Secure Shelter) whose name merely
 * *contains* "cure", so anchoring to the start of the name is required to
 * avoid false positives. Verified against the full vendored spell slice.
 */
const CHANNEL_SPELL_LINE_PREFIX: Record<ChannelSpellLine, RegExp> = {
  cure: /^cure\s/i,
  inflict: /^inflict\s/i,
  summonNature: /^summon nature's ally\s/i,
};

/**
 * Every vendored spell on one of PF1's three name-defined "spell lines" —
 * cure, inflict (Oracle's "Spells" class feature, CRB p.38, verbatim: "cure
 * spells include all spells with 'cure' in the name, inflict spells include
 * all spells with 'inflict' in the name"), or Summon Nature's Ally I-IX
 * (CRB p.40-41, Druid's "Spontaneous Casting") — at or below `maxLevel`.
 * None of the three is grouped by anything structured in the vendored data
 * (no shared `Spell.group`/tag), so this is a hand-authored name-prefix
 * match (see {@link CHANNEL_SPELL_LINE_PREFIX}), sorted by level then name.
 */
export function channelSpellLine(
  refData: RefData,
  line: ChannelSpellLine,
  maxLevel: number,
): { id: string; name: string; level: number }[] {
  const pattern = CHANNEL_SPELL_LINE_PREFIX[line];
  const out: { id: string; name: string; level: number }[] = [];
  for (const [id, sp] of Object.entries(refData.spells)) {
    if (sp.level > maxLevel) continue;
    if (!pattern.test(sp.name)) continue;
    out.push({ id, name: sp.name, level: sp.level });
  }
  return out.sort((a, b) => a.level - b.level || a.name.localeCompare(b.name));
}

/**
 * Oracle's auto-known cure/inflict spells (PF1 APG/CRB "Spells" class
 * feature, verbatim): "In addition to the spells gained... each oracle also
 * adds all of either the cure spells or the inflict spells to her list of
 * spells known... These spells are added as soon as the oracle is capable of
 * casting them. This choice is made when the oracle gains her first level
 * and cannot be changed." Unlike {@link mysterySpellsKnown}'s fixed
 * per-mystery list, this list is defined purely by NAME (see
 * {@link channelSpellLine}) and — unlike the cleric's spontaneous-casting
 * cure/inflict split (`model/preparedSpells.ts`'s
 * `clericSpontaneousAlignment`) — is NOT alignment-gated: it's a free
 * one-time build choice (`build.oracleChannelAlignment`).
 *
 * Returns `[]` when `alignment` is `undefined` (not yet chosen) — nothing is
 * guessed on the player's behalf, same as an unset `mysteryTag`.
 *
 * These are *bonus* spells known — the tracker/builder add them to the
 * displayed known list automatically and they do NOT count against the
 * spells-known cap, same posture as {@link mysterySpellsKnown}.
 *
 * @example
 *   oracleChannelSpellsKnown(ref, "cure", 3)  // → Cure Light/Moderate/Serious Wounds
 *   oracleChannelSpellsKnown(ref, undefined, 3)  // → []  (not chosen yet)
 */
export function oracleChannelSpellsKnown(
  refData: RefData,
  alignment: "cure" | "inflict" | undefined,
  oracleLevel: number,
): { id: string; name: string; level: number }[] {
  if (!alignment) return [];
  const accessible = new Set(accessibleSpellLevels(CASTER_MODELS.oracle!, oracleLevel));
  return channelSpellLine(refData, alignment, 9).filter((sp) => accessible.has(sp.level));
}

// ---------------------------------------------------------------------------
// Witch patron bonus spells
// ---------------------------------------------------------------------------

/**
 * Case-insensitive spell-name -> id index over `refData.spells`, cached per
 * `RefData` instance (a `WeakMap` so it never outlives — or gets confused
 * across — a swapped-in test fixture's `refData`). Unlike
 * `mysterySpellsKnown`'s bonus spells (real vendored Foundry `_id`s copied
 * straight from the mystery's own prose — see `@pf1/engine`
 * `oracle-mysteries.ts`'s doc comment), a witch patron's bonus spells carry
 * ONLY a name (`@pf1/engine` `witch-patrons.ts`'s doc comment explains why —
 * no vendored per-patron linkage exists to copy an id from), so
 * {@link patronSpellsKnown} resolves them by name at runtime instead.
 */
const spellNameIndexCache = new WeakMap<RefData, Map<string, string>>();
function spellIdByName(refData: RefData, name: string): string | undefined {
  let index = spellNameIndexCache.get(refData);
  if (!index) {
    index = new Map();
    for (const [id, sp] of Object.entries(refData.spells)) {
      index.set(sp.name.toLowerCase(), id);
    }
    spellNameIndexCache.set(refData, index);
  }
  return index.get(name.toLowerCase());
}

/**
 * Witch patron bonus spells known at `witchLevel` for the given `patronTag`.
 * Same "bonus, uncapped, unlocked at a fixed even class level" shape as
 * {@link mysterySpellsKnown} (PF1 RAW: "at 2nd level and every two levels
 * thereafter, a witch learns an additional spell based on her patron... added
 * to the list of spells she knows") — added to the familiar's known spells
 * rather than an oracle's spontaneous list, but the mechanic is otherwise
 * identical, so `WitchPatronDef.bonusSpells` is already keyed by the WITCH
 * level that unlocks it (see `@pf1/engine` `witch-patrons.ts`'s doc comment).
 * Resolved via `resolveWitchPatron` rather than the hand-authored
 * `WITCH_PATRONS` table directly, so a vendored-only patron whose prose the
 * engine's parser could extract a progression from also gets one here. A
 * "unique" patron yields nothing until `themeTag` (`build.witchPatronTheme`)
 * names one of its themes.
 *
 * Unlike `mysterySpellsKnown`, this resolves each entry's spell by NAME (via
 * {@link spellIdByName}) rather than a vendored id, since patrons carry no
 * id to begin with — when a name doesn't resolve against the vendored spell
 * slice, a synthetic `patron:<slug>` id is used instead so the entry still
 * displays by name (degrading gracefully, same posture `mysterySpellsKnown`'s
 * own id-fallback documents — see that function's doc comment).
 *
 * Sorted by unlock LEVEL (ascending), not name — a player reading this list
 * wants "what do I get next", not alphabetical order.
 *
 * @example
 *   patronSpellsKnown(ref, "healing", 5)  // → 2 spells (unlocked at L2, L4)
 *   patronSpellsKnown(ref, "healing", 1)  // → []  (starts at witch level 2)
 */
export function patronSpellsKnown(
  refData: RefData,
  patronTag: string | undefined,
  witchLevel: number,
  themeTag?: string,
): { id: string; name: string; level: number }[] {
  if (!patronTag) return [];
  const patron = resolveWitchPatron(patronTag, refData, themeTag);
  if (!patron) return [];
  return patron.bonusSpells
    .filter((sp) => sp.level <= witchLevel)
    .map((sp) => {
      const id = spellIdByName(refData, sp.name);
      const name = id ? (refData.spells[id]?.name ?? sp.name) : sp.name;
      return {
        id: id ?? `patron:${sp.name.toLowerCase().replace(/[^a-z0-9]+/g, "-")}`,
        name,
        level: sp.level,
      };
    })
    .sort((a, b) => a.level - b.level || a.name.localeCompare(b.name));
}

// ---------------------------------------------------------------------------
// Psychic discipline bonus spells
// ---------------------------------------------------------------------------

/**
 * Psychic discipline bonus spells known at `psychicLevel` for the given
 * `disciplineTag`. A discipline grants one bonus spell at psychic level 1,
 * another at 4th, and every 2 levels thereafter until 18th (PF1 Occult
 * Adventures RAW — a different cadence from both bloodlines' `2L+1` and
 * mysteries' flat every-2-from-2nd, hence its own helper), so
 * `PsychicDisciplineDef.bonusSpells` is already keyed by the PSYCHIC level
 * that unlocks it (see `@pf1/engine` `psychic-disciplines.ts`'s doc comment)
 * — this just filters by that level and resolves each entry's vendored spell
 * id against `refData.spells` (falling back to the table's own `name`).
 *
 * These are *bonus* spells known — the tracker/builder add them to the
 * displayed known list automatically and they do NOT count against the
 * spells-known cap ("These spells are in addition to the number of spells
 * given on Table: Psychic Spells Known").
 *
 * @example
 *   disciplineSpellsKnown(ref, "faith", 5)  // → [Bless, Spiritual Weapon]
 *   disciplineSpellsKnown(ref, "faith", 0)  // → []  (no psychic levels)
 */
export function disciplineSpellsKnown(
  refData: RefData,
  disciplineTag: string | undefined,
  psychicLevel: number,
): { id: string; name: string; level: number }[] {
  if (!disciplineTag) return [];
  const discipline = PSYCHIC_DISCIPLINES[disciplineTag];
  if (!discipline) return [];
  return discipline.bonusSpells
    .filter((sp) => sp.level <= psychicLevel)
    .map((sp) => ({ id: sp.id, name: refData.spells[sp.id]?.name ?? sp.name, level: sp.level }))
    .sort((a, b) => a.name.localeCompare(b.name));
}

// ---------------------------------------------------------------------------
// Shaman spirit magic bonus spells
// ---------------------------------------------------------------------------

/**
 * Shaman Spirit Magic bonus spells accessible at `shamanLevel` for the given
 * `spiritTag`. Unlike {@link mysterySpellsKnown}'s
 * `OracleMysteryBonusSpell.level` (an ORACLE level threshold), a
 * `ShamanSpiritMagicSpell.level` is the SPELL's own level (1st-9th, per the
 * vendored per-spirit prose — see `@pf1/engine` `shaman-spirits.ts`'s doc
 * comment) — a spirit's level-N spell becomes accessible the moment the shaman
 * can cast spells of that level at all (PF1 RAW: "she has one spell slot per
 * day of each shaman spell level she can cast"), so this filters against
 * {@link accessibleSpellLevels} (the shaman caster model) rather than a fixed
 * per-spell unlock level.
 *
 * These are *bonus* spells known — the tracker/builder add them to the
 * displayed known list automatically (see `CASTER_MODELS.shaman`'s
 * `learnGuidance` for the caveat on the daily-spontaneous-cast mechanic this
 * does NOT track as a separate resource pool).
 *
 * @example
 *   shamanSpiritSpellsKnown(ref, "life", 5) // → [Detect Undead, Lesser
 *   Restoration, Neutralize Poison] shamanSpiritSpellsKnown(ref, "life", 0) //
 *   → [] (no shaman levels)
 */
export function shamanSpiritSpellsKnown(
  refData: RefData,
  spiritTag: string | undefined,
  shamanLevel: number,
): { id: string; name: string; level: number }[] {
  if (!spiritTag) return [];
  const spirit = SHAMAN_SPIRITS[spiritTag];
  if (!spirit) return [];
  const accessible = new Set(accessibleSpellLevels(CASTER_MODELS.shaman!, shamanLevel));
  return spirit.spiritMagicSpells
    .filter((sp) => accessible.has(sp.level))
    .map((sp) => ({ id: sp.id, name: refData.spells[sp.id]?.name ?? sp.name, level: sp.level }))
    .sort((a, b) => a.name.localeCompare(b.name));
}

// ---------------------------------------------------------------------------
// Wizard specialization schools
// ---------------------------------------------------------------------------

/**
 * Wizard specialization school tag -> display label. Hand-authored (trivial;
 * the vendored Foundry data has no arcane-school display-name mapping, only
 * the bare `Spell.school` abbreviation each spell carries). The single source
 * of truth for both the builder's school/opposition pickers and the spell
 * browse filter chips.
 */
export const SCHOOL_LABELS: Record<WizardSchoolTag, string> = {
  abj: "Abjuration",
  con: "Conjuration",
  div: "Divination",
  enc: "Enchantment",
  evo: "Evocation",
  ill: "Illusion",
  nec: "Necromancy",
  trs: "Transmutation",
  uni: "Universalist",
};

/** All wizard school tags (the eight specialist schools + Universalist). */
export const SCHOOL_TAGS: WizardSchoolTag[] = [
  "abj",
  "con",
  "div",
  "enc",
  "evo",
  "ill",
  "nec",
  "trs",
  "uni",
];

/**
 * Elemental arcane school tag -> display label (see `ElementalSchoolTag` /
 * `WizardSchool` doc comments in `@pf1/schema`). Kept separate from
 * `SCHOOL_LABELS`/`SCHOOL_TAGS` rather than merged in: `OppositionPicker`
 * iterates `SCHOOL_TAGS` to offer the two-of-eight standard opposition
 * schools, which doesn't apply to an elemental pick (which opposes a single
 * element instead — see `ElementalOppositionPicker`).
 */
export const ELEMENTAL_SCHOOL_LABELS: Record<ElementalSchoolTag, string> = {
  "air-elemental": "Air (Elemental)",
  "earth-elemental": "Earth (Elemental)",
  "fire-elemental": "Fire (Elemental)",
  "water-elemental": "Water (Elemental)",
  "wood-elemental": "Wood (Elemental)",
  "metal-elemental": "Metal (Elemental)",
  "void-elemental": "Void (Elemental)",
  "aether-elemental": "Aether (Elemental)",
};

/** All elemental school tags. */
export const ELEMENTAL_SCHOOL_TAGS: ElementalSchoolTag[] = [
  "air-elemental",
  "earth-elemental",
  "fire-elemental",
  "water-elemental",
  "wood-elemental",
  "metal-elemental",
  "void-elemental",
  "aether-elemental",
];

/** True when `tag` names an elemental school rather than one of the nine standard ones. */
export function isElementalSchoolTag(tag: string | undefined): tag is ElementalSchoolTag {
  return tag !== undefined && (ELEMENTAL_SCHOOL_TAGS as string[]).includes(tag);
}

/**
 * Display label for a school tag read off `Spell.school` (a bare `string` in
 * the schema, not narrowed to `WizardSchoolTag`). Falls back to the raw tag
 * for any value outside the known set (shouldn't happen with vendored data,
 * but keeps display code crash-free).
 */
export function schoolLabel(tag: string): string {
  return SCHOOL_LABELS[tag as WizardSchoolTag] ?? tag;
}

// ---------------------------------------------------------------------------
// Multiclass caster-class helpers
// ---------------------------------------------------------------------------

/**
 * Every class on the document that has a vendored spell list, in
 * `identity.classes` array order. A single-class caster returns a one-element
 * array; a non-caster returns `[]`. This is the one place that enumerates
 * "which classes cast spells" — everything else (the builder's class
 * switcher, the tracker panel, `primaryCasterClassTag`) should call this
 * instead of re-deriving it.
 */
export function casterClassesOf(
  doc: CharacterDoc,
  refData: RefData,
): { tag: string; level: number }[] {
  return doc.identity.classes.filter((c) => !!refData.spellLists[c.tag]);
}

/**
 * Whether to show the Spells panels (builder + tracker) at all. A fighter has
 * no use for a permanently-empty "Spells" panel in either column.
 *
 * Hidden only when the character both has no caster class AND holds no spell
 * state — a document that somehow carries known/prepared spells without a
 * caster class (a class removed after spells were picked) keeps the panel, so
 * that state never becomes unreachable.
 */
export function spellsPanelVisible(doc: CharacterDoc, refData: RefData): boolean {
  if (casterClassesOf(doc, refData).length > 0) return true;
  if (doc.build.spells.known.length > 0) return true;
  if (Object.values(doc.build.spells.byClass ?? {}).some((b) => b.known.length > 0)) return true;
  return (doc.live.spells?.prepared.length ?? 0) > 0;
}

/**
 * The document's *primary* caster class: the first (in `identity.classes`
 * order) class with a spell list, or `undefined` if the character casts no
 * spells at all. Legacy per-class spell state — the flat `build.spells.known`
 * list, a `PreparedSpell` with no `classTag`, and the flat
 * `live.spells.slotsUsed` — is always attributed to this class, which is what
 * makes every pre-multiclass document (and every single-caster document
 * going forward) load and behave identically with zero migration.
 */
export function primaryCasterClassTag(doc: CharacterDoc, refData: RefData): string | undefined {
  return casterClassesOf(doc, refData)[0]?.tag;
}

/**
 * The class tag to actually *store* on a new per-class record (a
 * `PreparedSpell.classTag`, a `slotsUsedByClass` key, …): `undefined` when
 * `classTag` is the primary caster class (so the record lands in the legacy
 * flat field instead of `byClass`/`slotsUsedByClass`), else `classTag`
 * unchanged. Centralizes the "primary class stays in the flat field" rule so
 * `model/doc.ts`, `model/preparedSpells.ts`, and `model/spontaneousSpells.ts`
 * don't each re-derive it.
 */
export function storedClassTag(
  doc: CharacterDoc,
  refData: RefData,
  classTag: string,
): string | undefined {
  return classTag === primaryCasterClassTag(doc, refData) ? undefined : classTag;
}

/**
 * The known-spell list for `classTag`: the flat `build.spells.known` for the
 * primary caster class, or `build.spells.byClass[classTag].known` (defaulting
 * to `[]`) for any other caster class. The only correct way to read a
 * multiclass character's spellbook — never read `doc.build.spells.known`
 * directly outside this module once more than one caster class is possible.
 */
export function knownSpellsFor(doc: CharacterDoc, refData: RefData, classTag: string): string[] {
  if (classTag === primaryCasterClassTag(doc, refData)) return doc.build.spells.known;
  return doc.build.spells.byClass?.[classTag]?.known ?? [];
}

/**
 * Write `known` as the spell list for `classTag`, routing to the flat
 * `build.spells.known` for the primary caster class or to
 * `build.spells.byClass[classTag]` otherwise. Paired with {@link knownSpellsFor}.
 */
export function setKnownSpellsFor(
  doc: CharacterDoc,
  refData: RefData,
  classTag: string,
  known: string[],
): CharacterDoc {
  if (classTag === primaryCasterClassTag(doc, refData)) {
    return { ...doc, build: { ...doc.build, spells: { ...doc.build.spells, known } } };
  }
  return {
    ...doc,
    build: {
      ...doc.build,
      spells: {
        ...doc.build.spells,
        byClass: { ...doc.build.spells.byClass, [classTag]: { known } },
      },
    },
  };
}
