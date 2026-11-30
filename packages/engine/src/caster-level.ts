/**
 * Caster-level helpers. PF1 caster level is *per casting class*, never summed
 * across classes, and for a few classes it diverges from class level (e.g.
 * paladin/ranger don't cast until 4th level, using a `classLevel - 3`
 * formula from then on). The vendored Class type doesn't carry a casting
 * progression, so this module is the single seam where a data-driven version
 * can later replace the tag-keyed tables below.
 *
 * Note: the `@cl` roll-data field (`rolldata.ts`) is a separate, looser
 * reading for formula evaluation. It shares `OFFSET_CASTER_TAGS`
 * (paladin/ranger/antipaladin's `-3` offset), so a formula like Divine
 * Favor's `min(3, floor(@cl/3))` reads the same CL a paladin's sheet
 * displays. For bloodrager/medium (level-gated, no offset), `rolldata.ts`'s
 * `cl` already agreed with this module's `LEVEL_GATED_CASTER_TAGS` entries
 * without needing a code change there: a single-classed bloodrager/medium's
 * raw class level already equals its CL once the gate is reached, and
 * `tables.ts`'s `BLOODRAGER_SPELLS_PER_DAY`/`MEDIUM_SPELLS_PER_DAY`/
 * `*_SPELLS_KNOWN` return `null`/zero below the gate, so no formula is ever
 * evaluated pre-gate in practice.
 *
 * Prestige casting advancement (Eldritch Knight, Mystic
 * Theurge, and any future "+1 level of existing spellcasting class" prestige
 * class) extends this module with `effectiveCasterClassLevel` /
 * `effectiveCasterLevel` / `castingAdvancementBonus` / `CASTER_KIND` /
 * `eligibleAdvancementTargets` below. The distinction that matters everywhere
 * else in the codebase: a caller that needs a class's NUMBERS (spells per
 * day/known/prepared, CL for display or feat prereqs) should route the class
 * level it feeds into the functions above through `effectiveCasterClassLevel`
 * first; a caller computing a class-FEATURE grant (bloodline/mystery/patron/
 * discipline/spirit bonus spells known, domain access, etc.) reads
 * `classFeatureLevel` instead: casting advancement grants table numbers only
 * and never accelerates a class feature, while an aligned-class option
 * (`class-feature-level.ts`) advances both.
 */
import type { AbilityId, CharacterDoc, Class, RefData } from "@pf1/schema";

import { classFeatureLevel } from "./class-feature-level.js";
import { classByTag } from "./refdata-index.js";

/** Tags of classes recognised as casters in the data slice. */
const FULL_CASTER_TAGS = new Set([
  "wizard",
  "cleric",
  "sorcerer",
  "druid",
  "oracle",
  "arcanist",
  "magus",
  "alchemist",
  "investigator",
  "inquisitor",
  "summoner",
  "summonerUnchained",
  "skald",
  "witch",
  "shaman",
  "warpriest",
  "hunter",
  "mesmerist",
  "occultist",
  "spiritualist",
  // Psychic (Occult Adventures): int-based spontaneous FULL 9-level caster,
  // CL = class level from 1st level on with no late-start gate — a plain
  // member of this set like sorcerer/oracle. (Medium, its Occult Adventures
  // sibling, is a `LEVEL_GATED_CASTER_TAGS` entry instead — see below.
  // Kineticist casts no spells at all.)
  "psychic",
  // Bard: a true full caster for CL purposes — CL = bard level from 1st
  // level on, no late-start gate and no offset. (Not to be confused with
  // paladin/ranger/antipaladin below, which DO diverge — see
  // `OFFSET_CASTER_TAGS`.)
  "bard",
  // Prophet of Kalistrade and Red Mantis Assassin cast from their own
  // ten-level tables, CL = prestige class level.
  "prophetOfKalistrade",
  "redMantisAssassin",
]);

/**
 * Classes whose caster level is exactly `classLevel` (no `-3`-style offset)
 * ONCE a minimum class level is reached, but cast NOTHING at all below that
 * level — a shape `FULL_CASTER_TAGS`'s binary "classLevel or 0" switch can't
 * represent (it would wrongly report a nonzero CL at levels below the gate,
 * with zero actual spellcasting to back it up).
 *
 * - **Bloodrager** (ACG): gate = 4th level. Confirmed via PF1 Core Rulebook
 *   ch.9's default caster-level rule plus an official Paizo designer ruling
 *   (Owen K.C. Stephens / Mark Seifter: a bloodrager's minimum caster level
 *   for 1st-level spells is 4, not 1 — i.e. NOT `bloodragerLevel - 3`-style;
 *   see also `packages/engine/src/tables.ts`'s `BLOODRAGER_SPELLS_PER_DAY`
 *   doc comment, which cites the same ruling for the spells-per-day table).
 * - **Medium** (Occult Adventures): gate = 4th level, verified on aonprd.com
 *   — a medium's spells-per-day table (`MEDIUM_SPELLS_PER_DAY` in
 *   `tables.ts`) starts at 4th level with the same "nothing before, flat
 *   `classLevel` from then on" shape as bloodrager, not psychic's "casts
 *   from 1st" shape.
 *
 * A future class added here must NOT copy paladin/ranger's `-3` offset
 * formula — this table is strictly for the "late start, then flat
 * `classLevel`" shape, not the "late start, then `classLevel - N`" shape.
 */
const LEVEL_GATED_CASTER_TAGS: Readonly<Record<string, number>> = {
  bloodrager: 4,
  medium: 4,
};

/**
 * The CRB half-caster shape: no spellcasting at all through 3rd level, then
 * CL = `classLevel - offset` from the gate level on (paladin, ranger,
 * antipaladin — RAW "his caster level is equal to 1/2 his level"... in
 * practice tabulated as `level - 3` from 4th on, per the class's own spells-
 * per-day table). Distinct from `LEVEL_GATED_CASTER_TAGS`'s "late start, then
 * FLAT classLevel" shape (bloodrager/medium) — do not merge the two tables.
 */
export const OFFSET_CASTER_TAGS: Readonly<Record<string, { gate: number; offset: number }>> = {
  paladin: { gate: 4, offset: 3 },
  ranger: { gate: 4, offset: 3 },
  antipaladin: { gate: 4, offset: 3 },
};

/**
 * Per-class caster level. Defaults to class level for full casters (incl.
 * bard, a true full caster despite its "spontaneous, capped at 6th-level
 * spells" flavor — CL still tracks bard level 1:1), 0 for non-casters, and
 * (for `LEVEL_GATED_CASTER_TAGS` entries) 0 below the gate level then class
 * level from the gate on. `OFFSET_CASTER_TAGS` entries (paladin, ranger,
 * antipaladin) are 0 below their gate, then `classLevel - offset` from the
 * gate on.
 *
 * Warpriest and hunter (ACG) both cast starting at 1st level with CL equal to
 * class level throughout (verified on aonprd.com — neither has the "-3"-style
 * divergence paladin/ranger do), so they're plain members of
 * `FULL_CASTER_TAGS` like cleric/druid/oracle.
 *
 * Mesmerist, occultist, and spiritualist (Occult Adventures) all cast psychic
 * spells starting at 1st level with CL equal to class level throughout (no
 * "-3"-style divergence — verified on aonprd.com, same as warpriest/hunter
 * above), so they're plain members of `FULL_CASTER_TAGS` too.
 */
export function casterLevelForClass(tag: string, classLevel: number): number {
  if (FULL_CASTER_TAGS.has(tag)) return classLevel;
  const gate = LEVEL_GATED_CASTER_TAGS[tag];
  if (gate !== undefined) return classLevel >= gate ? classLevel : 0;
  const offsetShape = OFFSET_CASTER_TAGS[tag];
  if (offsetShape !== undefined) {
    return classLevel >= offsetShape.gate ? classLevel - offsetShape.offset : 0;
  }
  return 0;
}

/** A character's highest single-class caster level — used for feat prereqs. */
export function casterLevel(doc: CharacterDoc): number {
  let cl = 0;
  for (const c of doc.identity.classes) {
    cl = Math.max(cl, casterLevelForClass(c.tag, classFeatureLevel(doc, c.tag)));
  }
  return cl;
}

/** Whether a class tag is recognised as a caster at all (regardless of current level-gating). */
export function isCasterTag(tag: string): boolean {
  return FULL_CASTER_TAGS.has(tag) || tag in LEVEL_GATED_CASTER_TAGS || tag in OFFSET_CASTER_TAGS;
}

/**
 * The ability score that governs each casting class's spells: bonus slots,
 * save DCs, and concentration. One entry per `isCasterTag` class.
 */
export const CASTING_ABILITY: Readonly<Record<string, AbilityId>> = {
  wizard: "int",
  sorcerer: "cha",
  cleric: "wis",
  paladin: "cha",
  ranger: "wis",
  bard: "cha",
  druid: "wis",
  arcanist: "int",
  magus: "int",
  oracle: "cha",
  alchemist: "int",
  investigator: "int",
  inquisitor: "wis",
  summoner: "cha",
  skald: "cha",
  witch: "int",
  shaman: "wis",
  warpriest: "wis",
  hunter: "wis",
  bloodrager: "cha",
  antipaladin: "cha",
  summonerUnchained: "cha",
  mesmerist: "cha",
  occultist: "int",
  spiritualist: "wis",
  psychic: "int",
  medium: "cha",
  prophetOfKalistrade: "cha",
  redMantisAssassin: "cha",
};

/**
 * Casters whose "spells" are extracts: drunk, not cast, so they never make a
 * concentration check.
 */
export const EXTRACT_CASTER_TAGS: ReadonlySet<string> = new Set(["alchemist", "investigator"]);

// ---------------------------------------------------------------------------
// Prestige casting advancement (2)
// ---------------------------------------------------------------------------

/**
 * Caster "kind" classification (arcane / divine / psychic) — used to validate
 * a prestige class's casting-advancement slot target (`Class.castingAdvancement`
 * in `@pf1/schema`'s `refdata.ts`): an `"arcane"`/`"divine"` slot may only
 * advance a class of the matching kind; an `"any"` slot accepts any of the
 * three (see `slotAccepts` below for why).
 *
 * Bard, paladin, ranger, and antipaladin are all modeled by
 * `casterLevelForClass` above (bard: `FULL_CASTER_TAGS`; paladin/ranger/
 * antipaladin: `OFFSET_CASTER_TAGS`) as well as having an entry here — this
 * table answers a different question (advancement-target kind, not CL) so it
 * stays alongside those, not instead of them. Antipaladin is divine for the
 * same reason: it is a paladin's mirror-image class.
 *
 * Cross-check against `ARCANE_CASTER_TAGS` in `packages/engine/src/compute.ts`
 * (used for arcane-spell-failure display): every tag marked `"arcane"` here —
 * wizard, sorcerer, bard, magus, witch, arcanist, bloodrager, summoner,
 * summonerUnchained, skald — is also in that set. The two lists answer
 * different questions (ASF display vs. advancement-target eligibility) but
 * describe the same underlying "is this class arcane" fact and must never
 * diverge on membership.
 *
 * Alchemist and investigator are deliberately ABSENT even though both are in
 * `FULL_CASTER_TAGS` above: PF1 RAW has them prepare "extracts", not spells,
 * from a "formula book", not a spellbook — a `kind` slot targets an "existing
 * spellcasting class", which neither is, so a kind slot pointed at either
 * always contributes 0. A slot that NAMES the class instead (Master Chymist's
 * "+1 level of alchemist") reaches it anyway via `classTags` — being named is
 * the printed text's own answer to the question this table asks.
 */
export const CASTER_KIND: Readonly<Record<string, "arcane" | "divine" | "psychic">> = {
  // Arcane
  wizard: "arcane",
  sorcerer: "arcane",
  bard: "arcane",
  magus: "arcane",
  witch: "arcane",
  arcanist: "arcane",
  bloodrager: "arcane",
  summoner: "arcane",
  summonerUnchained: "arcane",
  skald: "arcane",
  prophetOfKalistrade: "arcane",
  redMantisAssassin: "arcane",
  // Divine
  cleric: "divine",
  druid: "divine",
  paladin: "divine",
  ranger: "divine",
  antipaladin: "divine",
  oracle: "divine",
  inquisitor: "divine",
  shaman: "divine",
  warpriest: "divine",
  hunter: "divine",
  // Psychic (Occult Adventures)
  psychic: "psychic",
  medium: "psychic",
  mesmerist: "psychic",
  occultist: "psychic",
  spiritualist: "psychic",
};

type AdvancementSlot = NonNullable<Class["castingAdvancement"]>[number];

/**
 * Whether a casting-advancement `slot` may target `targetTag`.
 *
 * A slot whose printed column names classes outright ("+1 level of witch
 * class", "+1 level of cleric or paladin", "+1 level of alchemist") carries
 * `classTags`, and that list REPLACES the kind check: the named class is
 * eligible on the strength of being named. This is the only way Master
 * Chymist can advance an alchemist, whose extracts are deliberately not a
 * `CASTER_KIND` (see that table's doc comment). `isCasterTag` still gates it,
 * so a slot can never advance a class the sheet computes no spellcasting for.
 *
 * Otherwise `"arcane"`/`"divine"`/`"psychic"` slots require an exact `CASTER_KIND` match.
 * An `"any"` slot (RAW: "+1 level of existing spellcasting class", no kind
 * restriction in the printed text — e.g. Loremaster) accepts arcane, divine,
 * OR psychic: psychic casters postdate the classes that print `"any"` slots,
 * but nothing in the RAW text of an `"any"` slot excludes them either, so
 * this errs permissive there while `"arcane"`/`"divine"` slots stay strict
 * (a Mystic Theurge's arcane slot must never accept a psychic class — its
 * text names "arcane spellcasting class" explicitly). A target with no
 * `CASTER_KIND` entry at all (a non-caster, or an extract-preparer like
 * alchemist/investigator) is never compatible with any slot kind.
 */
function slotAccepts(slot: AdvancementSlot, targetTag: string): boolean {
  if (slot.classTags) return slot.classTags.includes(targetTag) && isCasterTag(targetTag);
  const kind = CASTER_KIND[targetTag];
  if (!kind) return false;
  return slot.kind === "any" || kind === slot.kind;
}

/** First `RefData.classes` entry whose `tag` matches, or `undefined` — classes are keyed by Foundry id, not tag. */
function classDefByTag(refData: RefData, tag: string) {
  return classByTag(refData, tag);
}

/**
 * The bonus effective class level `targetTag` gains from every prestige
 * class + slot on the document whose STORED choice points at it (see
 * `CharacterDoc.build.castingAdvancement`'s doc comment in `@pf1/schema`
 * `character.ts` for the storage shape). Defensive by construction: a stale
 * target (the target class was removed from the build since the choice was
 * made), a target of the wrong kind for its slot (garbage written directly to
 * the doc, or a kind that changed after a `refData` update), or a target not
 * on `identity.classes` at all all contribute exactly 0 — invalid/stale
 * stored state must never inflate a character's numbers. A `pick` slot adds
 * 1 only while its stored pick level is one of its `levels`, at or below the
 * prestige class's level, and not already claimed by an earlier pick slot of
 * the same class.
 */
export function castingAdvancementBonus(
  doc: CharacterDoc,
  refData: RefData,
  targetTag: string,
): number {
  if (!isCasterTag(targetTag)) return 0;
  if (!doc.identity.classes.some((c) => c.tag === targetTag)) return 0;

  let bonus = 0;
  for (const prestige of doc.identity.classes) {
    const classDef = classDefByTag(refData, prestige.tag);
    const slots = classDef?.castingAdvancement;
    if (!slots) continue;
    const chosen = doc.build.castingAdvancement?.[prestige.tag];
    if (!chosen) continue;
    const picks = doc.build.castingAdvancementPicks?.[prestige.tag];
    slots.forEach((slot, i) => {
      if (chosen[i] !== targetTag) return;
      if (!slotAccepts(slot, targetTag)) return;
      if (!slot.pick) {
        bonus += slot.levels.filter((level) => level <= prestige.level).length;
        return;
      }
      const at = picks?.[i];
      if (at == null || at > prestige.level || !slot.levels.includes(at)) return;
      const claimedEarlier = slots.some((other, j) => j < i && other.pick && picks?.[j] === at);
      if (!claimedEarlier) bonus += 1;
    });
  }
  return bonus;
}

/**
 * The levels `prestigeTag`'s pick slot `slotIndex` may record its option at:
 * its listed `levels` the prestige class has reached, minus any level another
 * of the class's pick slots already holds. Empty for a non-pick slot.
 */
export function availableAdvancementPickLevels(
  doc: CharacterDoc,
  refData: RefData,
  prestigeTag: string,
  slotIndex: number,
): number[] {
  const slots = classDefByTag(refData, prestigeTag)?.castingAdvancement;
  const slot = slots?.[slotIndex];
  if (!slots || !slot?.pick) return [];
  const level = doc.identity.classes.find((c) => c.tag === prestigeTag)?.level ?? 0;
  const picks = doc.build.castingAdvancementPicks?.[prestigeTag];
  const taken = new Set(
    slots.flatMap((other, j) =>
      j !== slotIndex && other.pick && picks?.[j] != null ? [picks[j]] : [],
    ),
  );
  return slot.levels.filter((l) => l <= level && !taken.has(l));
}

/**
 * `tag`'s effective class level: its `classFeatureLevel` plus
 * `castingAdvancementBonus`, clamped to 20 (the longest progression table;
 * a ten-row prestige table reads its last row past 10). This is an
 * EFFECTIVE CLASS LEVEL, not a caster
 * level — feed it through `casterLevelForClass(tag, ...)` for a class whose
 * CL diverges from class level, or straight into a spells-per-day/known/
 * prepared table (those already encode a class's own late-start gate, e.g.
 * bloodrager below 4th, from the raw class-level column).
 *
 * Returns 0 for a class the document doesn't have at all, same as
 * `castingAdvancementBonus` — advancement alone never manufactures a nonzero
 * level for a class the character doesn't actually have.
 */
export function effectiveCasterClassLevel(
  doc: CharacterDoc,
  refData: RefData,
  tag: string,
): number {
  const featureLevel = classFeatureLevel(doc, tag);
  if (featureLevel === 0) return 0;
  return Math.min(20, featureLevel + castingAdvancementBonus(doc, refData, tag));
}

/**
 * Highest single-class caster level across the document, advancement-aware (2)
 * — the `refData`-aware counterpart to `casterLevel` above, for callers (e.g.
 * `PrereqContext.casterLevel`) that need feat caster-level prerequisites to
 * see a prestige class's advancement. A Wizard 5 / Eldritch Knight 1 (EK slot
 * 0 → wizard) reads CL 6 here even though the plain `casterLevel(doc)` (still
 * used anywhere `refData` isn't in scope) reads CL 5.
 */
export function effectiveCasterLevel(doc: CharacterDoc, refData: RefData): number {
  let cl = 0;
  for (const c of doc.identity.classes) {
    cl = Math.max(cl, casterLevelForClass(c.tag, effectiveCasterClassLevel(doc, refData, c.tag)));
  }
  return cl;
}

/**
 * Valid target class tags for `prestigeTag`'s slot `slotIndex`: every class on
 * `identity.classes` (other than the prestige class itself — which can never
 * target itself, since prestige classes carry no `CASTER_KIND` entry of their
 * own) that is a real caster of a kind the slot accepts. Exported for the
 * chunk-3 builder UI's target picker; the same `slotAccepts` check
 * `castingAdvancementBonus` uses, so a stored choice this function would
 * reject is exactly the choice that contributes 0 there.
 */
export function eligibleAdvancementTargets(
  doc: CharacterDoc,
  refData: RefData,
  prestigeTag: string,
  slotIndex: number,
): string[] {
  const slot = classDefByTag(refData, prestigeTag)?.castingAdvancement?.[slotIndex];
  if (!slot) return [];
  return doc.identity.classes
    .map((c) => c.tag)
    .filter((tag) => tag !== prestigeTag && slotAccepts(slot, tag));
}
