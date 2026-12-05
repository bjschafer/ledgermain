/**
 * DR / energy resistance / spell resistance derivation.
 *
 * This module only *derives* the numbers; applying them to an incoming hit
 * lives in `damage-resolution.ts`, which consumes the {@link Defenses} built
 * here. Spell resistance remains display-only (nothing in this engine rolls
 * against it).
 *
 * Sources, all flowing in through the same `collectModifiers` pipeline as
 * every other change target (race/item/class-feature/buff/condition — see
 * `collect.ts`), plus one hand-authored class feature:
 *
 *   - `spellResist` — the only SR-ish target that actually occurs in the
 *     vendored slice (Diamond Soul class feature, a "Spell Resistance" buff,
 *     and three Robe of the Archmagi item variants). No `dr`/`eres`-shaped
 *     target occurs anywhere in the vendored data today (races/items/class-
 *     features/buffs) — DR and energy resistance are not modeled via
 *     Foundry `changes[]` in this system at all upstream. `dr` / `dr.<bypass>`
 *     / `eres.<energy>` are this engine's own convention (mirroring the
 *     existing `skill.<id>` prefix family) so a user-authored buff CAN grant
 *     them; see BuffsPanel.
 *   - Barbarian Damage Reduction — hand-authored progression, clean-room from
 *     the SRD (the vendored class feature's `changes[]` is empty; see
 *     `tables.ts` `barbarianDamageReduction`).
 *   - Antipaladin Damage Reduction (Aura of Depravity 17th / Unholy Champion
 *     20th) — same hand-authored posture, clean-room from the SRD (both
 *     features' `changes[]` are empty upstream; see `tables.ts`
 *     `antipaladinDamageReduction`). Unlike the rest of the antipaladin's aura
 *     family (Cowardice/Despair/Vengeance/Sin — all enemies-within-10-ft
 *     debuffs with no self-facing number), this one IS a genuine static bonus
 *     to the antipaladin's own sheet.
 *
 * PF1 rule reused for grouping: DR/energy-resistance from multiple sources of
 * the *same* qualifier does not stack — only the single highest value applies.
 * That is a different rule than typed-bonus stacking (`stacking.ts`), so it is
 * reimplemented here rather than routed through `resolveStack` (whose
 * "untyped always sums" behavior is correct for ability/skill bonuses but
 * wrong for DR/resistance qualifiers).
 *
 * Zero-value entries (the "dr-at-0 wart"): unlike `ac`/`skill.*`,
 * which are always-rendered running totals a zero-value component quietly
 * disappears into, this module only materializes `DerivedSheet.defenses` (and
 * the UI's whole "Defenses" stat-group) when at least one dr/resistance/sr
 * entry exists AT ALL. A conditional `dr`-/`eres`- target `Change` (e.g.
 * `if(eq(@armor.type,0),5,0)`) still produces a `CollectedModifier` even when
 * its formula evaluates to 0 — so without this filtering, an armored character
 * with no other DR source would show a spurious "DR/— 0" seal.
 * `groupByQualifier` drops any qualifier whose winning (highest) value is not
 * positive, and `computeSr` does the same for spell resistance — see each
 * function for the exact rule. Found via Warlord's (fighter archetype)
 * Sun-Bronzed Skin, `dr` gated on `@armor.type == 0`; see
 * `archetype-classification.ts`'s entry for that feature.
 */

import type {
  CharacterDoc,
  Defenses,
  DefenseEntry,
  ImmunityEntry,
  ModifierComponent,
  RefData,
} from "@pf1/schema";

import {
  antipaladinDamageReductionReplaced,
  barbarianDamageReductionReplaced,
} from "./archetypes.js";
import type { CollectedModifier } from "./collect.js";
import { forTarget } from "./collect.js";
import { DR_NONE_QUALIFIER, normalizeQualifier, qualifierLabel } from "./damage-types.js";
import { resolveStack } from "./stacking.js";
import { antipaladinDamageReduction, barbarianDamageReduction } from "./tables.js";
import { classFeatureLevel } from "./class-feature-level.js";
import { NAMED_AFFLICTION_IMMUNITY_LABELS } from "./named-afflictions.js";

const DR_TARGET = "dr";
const DR_PREFIX = "dr.";
const DR_NONLETHAL_TARGET = "drNonlethal";
const DR_NONLETHAL_PREFIX = "drNonlethal.";
const ERES_PREFIX = "eres.";
const IMM_PREFIX = "imm.";
const CONVERT_PREFIX = "convert.";

function isDrTarget(target: string): boolean {
  return target === DR_TARGET || target.startsWith(DR_PREFIX);
}

function drQualifier(target: string): string {
  return target === DR_TARGET
    ? DR_NONE_QUALIFIER
    : normalizeQualifier(target.slice(DR_PREFIX.length));
}

function isDrNonlethalTarget(target: string): boolean {
  return target === DR_NONLETHAL_TARGET || target.startsWith(DR_NONLETHAL_PREFIX);
}

function drNonlethalQualifier(target: string): string {
  return target === DR_NONLETHAL_TARGET
    ? DR_NONE_QUALIFIER
    : normalizeQualifier(target.slice(DR_NONLETHAL_PREFIX.length));
}

/** `"DR 10/—"`, or `"DR 10/— vs. nonlethal"` for a nonlethal-only line. */
export function drLabel(
  entry: Pick<DefenseEntry, "total" | "qualifier" | "nonlethalOnly">,
): string {
  return `DR ${entry.total}/${qualifierLabel(entry.qualifier)}${entry.nonlethalOnly ? " vs. nonlethal" : ""}`;
}

/**
 * `convert.<slug>` targets: rules that change the kind of damage taken.
 * Closed vocabulary for the same reason as {@link EFFECT_IMMUNITY_LABELS};
 * `resolveDamage` implements each slug.
 */
export const DAMAGE_CONVERSION_LABELS: Readonly<Record<string, string>> = {
  precisionToNonlethal: "precision damage taken becomes nonlethal",
};

function isEresTarget(target: string): boolean {
  return target.startsWith(ERES_PREFIX);
}

function eresQualifier(target: string): string {
  return normalizeQualifier(target.slice(ERES_PREFIX.length));
}

function isImmTarget(target: string): boolean {
  return target.startsWith(IMM_PREFIX);
}

/**
 * Immunity to something that isn't a damage type. These gate whole effects
 * rather than reduce a number, except `precisionDamage` and `nonlethalDamage`,
 * which `resolveDamage` applies to terms carrying those tags.
 * Slug → the wording to show the player, taken from the published racial
 * traits and class features these come from (`data-pipeline`'s
 * `SUPPLEMENTAL_RACE_EFFECT_IMMUNITY` and
 * `SUPPLEMENTAL_CLASS_FEATURE_EFFECT_IMMUNITY`): the elves' "magic sleep
 * effects" is narrower than the androids' "sleep effects", so the two are
 * separate slugs rather than one rounded-off "sleep". Likewise the paladin
 * auras' "charm spells and spell-like abilities" / "compulsion spells and
 * spell-like abilities" are narrower than full-school immunity, so their
 * labels keep the spells-only qualifier.
 *
 * A closed vocabulary on purpose. An `immEffect.<slug>` change naming
 * something absent from this table is dropped rather than shown under its raw
 * slug — a display-only defense whose label is a guess is worse than one that
 * isn't there, and the supplement that authors these is right next to it.
 */
export const EFFECT_IMMUNITY_LABELS: Readonly<Record<string, string>> = {
  magicSleep: "magic sleep effects",
  sleep: "sleep effects",
  paralysis: "paralysis",
  phantasms: "phantasms",
  poison: "poison",
  disease: "disease",
  fatigue: "fatigue",
  exhaustion: "exhaustion",
  fear: "fear effects",
  charm: "charm spells and spell-like abilities",
  compulsion: "compulsion spells and spell-like abilities",
  emotion: "emotion effects",
  mindAffecting: "mind-affecting effects",
  criticalHits: "critical hits",
  precisionDamage: "precision damage",
  undeath: "becoming undead",
  magicalAging: "magical aging",
  petrification: "petrification",
  stunned: "being stunned",
  dazed: "being dazed",
  dazzled: "being dazzled",
  staggered: "being staggered",
  deathEffects: "death effects",
  nonlethalDamage: "nonlethal damage",
  bleed: "bleed",
  polymorph: "polymorph effects",
  curse: "curses",
  energyDrain: "energy drain",
  abilityDamage: "ability damage",
  abilityDrain: "ability drain",
  necromancyEffects: "necromancy effects",
  // "immunity to aging" (e.g. the astral eidolon subtype) is broader than
  // the constructs' "magical aging" above — kept separate, same posture as
  // magicSleep vs sleep.
  aging: "aging",
  enchantment: "enchantment effects",
  // Will of Giants' "enchantment effects that target only humanoids, such as
  // charm person and hold person".
  humanoidEnchantments: "enchantments that target only humanoids",
  gazeAttacks: "gaze attacks",
  flanking: "being flanked",
  confusion: "confusion effects",
  pain: "pain effects",
  wisdomDamage: "Wisdom damage",
  contactPoison: "contact poisons",
  // Not needing to breathe (Inner Breath, a nightgaunt mask). Narrower than
  // `gases`: cloudkill harms a creature that holds its breath.
  inhaled: "effects that require breathing, such as inhaled poisons",
  // A sealed air supply (necklace of adaptation), which also keeps out
  // cloudkill and stinking cloud.
  gases: "harmful gases and vapors, including inhaled poisons",
  // One named poison or disease (`poison.blueWhinnis`, `disease.redAche`).
  ...NAMED_AFFLICTION_IMMUNITY_LABELS,
};

const IMM_EFFECT_PREFIX = "immEffect.";

function isImmEffectTarget(target: string): boolean {
  return target.startsWith(IMM_EFFECT_PREFIX);
}

/**
 * Groups immunity sources by damage type. Immunity is a flag, not a
 * magnitude: any source evaluating above zero turns it on, and a type whose
 * every source evaluates to zero is dropped entirely (the same conditional-
 * formula guard `groupByQualifier` applies, and the same posture `senses.ts`
 * uses for its rangeless flag senses). Losing sources are retained, unapplied,
 * for provenance.
 */
function groupImmunities(mods: QualifiedMod[]): ImmunityEntry[] {
  const byQualifier = new Map<string, QualifiedMod[]>();
  for (const m of mods) {
    const list = byQualifier.get(m.qualifier);
    if (list) list.push(m);
    else byQualifier.set(m.qualifier, [m]);
  }

  const entries: ImmunityEntry[] = [];
  for (const [qualifier, list] of byQualifier) {
    if (!list.some((m) => m.value > 0)) continue;
    entries.push({
      qualifier,
      components: list.map((m) => ({
        source: m.source,
        sourceId: m.sourceId,
        type: m.type,
        value: m.value,
        applied: m.value > 0,
      })),
    });
  }

  entries.sort((a, b) => a.qualifier.localeCompare(b.qualifier));
  return entries;
}

interface QualifiedMod {
  qualifier: string;
  type: string;
  value: number;
  source: string;
  sourceId?: string;
  nonlethalOnly?: boolean;
}

/**
 * Groups modifiers by qualifier; within a qualifier, only the single highest
 * value applies (PF1 DR/energy-resistance from the same qualifier doesn't
 * stack). Losing entries stay in `components` with `applied: false`, the same
 * strike-through convention as typed-bonus stacking.
 *
 * A qualifier whose winning value is not positive is dropped entirely (the
 * "dr-at-0 wart") — since it's the highest value in the group, every
 * source for that qualifier evaluated to zero (or, in principle, negative), so
 * there is nothing real to show; a conditional `dr`/`eres` `Change` that
 * evaluates to 0 when its condition is unmet must not materialize a spurious
 * "0" entry just because it was collected at all.
 */
function groupByQualifier(mods: QualifiedMod[]): DefenseEntry[] {
  const byQualifier = new Map<string, QualifiedMod[]>();
  for (const m of mods) {
    const key = m.nonlethalOnly ? `${m.qualifier}\0nonlethal` : m.qualifier;
    const list = byQualifier.get(key);
    if (list) list.push(m);
    else byQualifier.set(key, [m]);
  }

  const entries: DefenseEntry[] = [];
  for (const list of byQualifier.values()) {
    const { qualifier, nonlethalOnly } = list[0]!;
    let bestIdx = 0;
    for (let i = 1; i < list.length; i++) {
      if (list[i]!.value > list[bestIdx]!.value) bestIdx = i;
    }
    if (list[bestIdx]!.value <= 0) continue;
    const components: ModifierComponent[] = list.map((m, i) => ({
      source: m.source,
      sourceId: m.sourceId,
      type: m.type,
      value: m.value,
      applied: i === bestIdx,
    }));
    entries.push({
      total: list[bestIdx]!.value,
      qualifier,
      ...(nonlethalOnly ? { nonlethalOnly: true } : {}),
      components,
    });
  }

  // DR/— first, then by qualifier; a nonlethal-only line follows its
  // ordinary twin.
  entries.sort((a, b) =>
    a.qualifier !== b.qualifier
      ? a.qualifier === DR_NONE_QUALIFIER
        ? -1
        : b.qualifier === DR_NONE_QUALIFIER
          ? 1
          : a.qualifier.localeCompare(b.qualifier)
      : Number(a.nonlethalOnly ?? false) - Number(b.nonlethalOnly ?? false),
  );
  return entries;
}

/**
 * Spell resistance: sources using Foundry's `operator: "set"` (every vendored
 * `spellResist` change does) replace the value outright rather than adding;
 * SR from multiple sources doesn't stack, so only the highest "set" value
 * applies (losers kept, unapplied, for provenance). Any plain additive change
 * (none occur upstream today, but the target supports it) stacks on top via
 * the normal typed-bonus resolver.
 *
 * Returns `undefined` (not a zero-value entry) when the resulting total is
 * not positive — same zero-value guard as `groupByQualifier`'s dr/eres
 * qualifiers, applied here defensively too: no vendored `spellResist` change
 * is conditional today, but a user-authored buff could be, and a spurious
 * "SR 0" seal would be just as wrong as a "DR/— 0" one.
 */
function computeSr(
  collected: CollectedModifier[],
): { total: number; components: ModifierComponent[] } | undefined {
  const mods = forTarget(collected, "spellResist");
  if (mods.length === 0) return undefined;

  const setMods = mods.filter((m) => m.operator === "set");
  const addMods = mods.filter((m) => m.operator !== "set");
  const addStack = resolveStack(addMods);
  const addComponents: ModifierComponent[] = addStack.modifiers.map((m) => ({
    source: m.source,
    sourceId: m.sourceId,
    type: m.type,
    value: m.value,
    applied: m.applied,
  }));

  if (setMods.length === 0) {
    return addStack.total > 0 ? { total: addStack.total, components: addComponents } : undefined;
  }

  let bestIdx = 0;
  for (let i = 1; i < setMods.length; i++) {
    if (setMods[i]!.value > setMods[bestIdx]!.value) bestIdx = i;
  }
  const setComponents: ModifierComponent[] = setMods.map((m, i) => ({
    source: m.source,
    sourceId: m.sourceId,
    type: m.type,
    value: m.value,
    applied: i === bestIdx,
  }));

  const total = setMods[bestIdx]!.value + addStack.total;
  if (total <= 0) return undefined;
  return {
    total,
    components: [...setComponents, ...addComponents],
  };
}

/**
 * Barbarian level (chained + Unchained summed — see
 * `barbarianDamageReductionReplaced`'s doc comment for why summing rather
 * than picking one tag), or 0 if the character has neither.
 */
function barbarianLevel(doc: CharacterDoc): number {
  return classFeatureLevel(doc, "barbarian") + classFeatureLevel(doc, "barbarianUnchained");
}

/**
 * Derives the display-only Defenses line. Returns `undefined` when the
 * character has no DR, no resistances, and no spell resistance at all — the
 * UI renders nothing rather than an empty "Defenses" row.
 */
export function computeDefenses(
  doc: CharacterDoc,
  refData: RefData,
  collected: CollectedModifier[],
): Defenses | undefined {
  const drMods: QualifiedMod[] = collected
    .filter((m) => isDrTarget(m.target) || isDrNonlethalTarget(m.target))
    .map((m) => {
      const nonlethalOnly = isDrNonlethalTarget(m.target);
      return {
        qualifier: nonlethalOnly ? drNonlethalQualifier(m.target) : drQualifier(m.target),
        type: m.type,
        value: m.value,
        source: m.source,
        sourceId: m.sourceId,
        ...(nonlethalOnly ? { nonlethalOnly } : {}),
      };
    });

  const barbLevel = barbarianLevel(doc);
  // an archetype that replaces the barbarian's Damage Reduction (Savage
  // Barbarian, Wildborn, Invulnerable Rager,...) must stop this hardcoded
  // progression from contributing — it isn't a vendored `Change` (the class
  // feature's `changes[]` is empty upstream), so the general swap-suppression
  // in `collect.ts` never touches it; this needs its own check. See
  // `barbarianDamageReductionReplaced`'s doc comment.
  if (barbLevel >= 7 && !barbarianDamageReductionReplaced(doc, refData)) {
    const { amount } = barbarianDamageReduction(barbLevel);
    if (amount > 0) {
      drMods.push({
        qualifier: DR_NONE_QUALIFIER,
        type: "untyped",
        value: amount,
        source: "Damage Reduction",
        sourceId: "barbarian-dr",
      });
    }
  }

  const antipaladinLevel = classFeatureLevel(doc, "antipaladin");
  // Aura of Depravity (17th)/Unholy Champion (20th) grant DR/good — see
  // `antipaladinDamageReduction`'s doc comment. Insinuator's Aura of
  // Indomitability replaces Aura of Depravity at 17th (a vendored 1:1 swap) —
  // same suppression shape as the barbarian check above; see
  // `antipaladinDamageReductionReplaced`'s doc comment for why this also
  // withholds the 20th-level bump for that archetype combo rather than
  // guessing whether Unholy Champion's "increases to 10/good" still applies
  // with no base 5/good to increase from.
  if (antipaladinLevel >= 17 && !antipaladinDamageReductionReplaced(doc, refData)) {
    const { amount, source } = antipaladinDamageReduction(antipaladinLevel);
    if (amount > 0) {
      drMods.push({
        qualifier: "good",
        type: "untyped",
        value: amount,
        source,
        sourceId: "antipaladin-dr",
      });
    }
  }

  const eresMods: QualifiedMod[] = collected
    .filter((m) => isEresTarget(m.target))
    .map((m) => ({
      qualifier: eresQualifier(m.target),
      type: m.type,
      value: m.value,
      source: m.source,
      sourceId: m.sourceId,
    }));

  const immMods: QualifiedMod[] = collected
    .filter((m) => isImmTarget(m.target))
    .map((m) => ({
      qualifier: normalizeQualifier(m.target.slice(IMM_PREFIX.length)),
      type: m.type,
      value: m.value,
      source: m.source,
      sourceId: m.sourceId,
    }));

  const effectImmMods: QualifiedMod[] = collected
    .filter((m) => isImmEffectTarget(m.target))
    .map((m) => ({
      qualifier: m.target.slice(IMM_EFFECT_PREFIX.length),
      type: m.type,
      value: m.value,
      source: m.source,
      sourceId: m.sourceId,
    }))
    // Unknown slugs are dropped rather than displayed raw — see
    // EFFECT_IMMUNITY_LABELS.
    .filter((m) => m.qualifier in EFFECT_IMMUNITY_LABELS);

  const conversionMods: QualifiedMod[] = collected
    .filter((m) => m.target.startsWith(CONVERT_PREFIX))
    .map((m) => ({
      qualifier: m.target.slice(CONVERT_PREFIX.length),
      type: m.type,
      value: m.value,
      source: m.source,
      sourceId: m.sourceId,
    }))
    .filter((m) => m.qualifier in DAMAGE_CONVERSION_LABELS);

  const dr = groupByQualifier(drMods);
  const resistances = groupByQualifier(eresMods);
  const immunities = groupImmunities(immMods);
  const effectImmunities = groupImmunities(effectImmMods);
  const conversions = groupImmunities(conversionMods);
  const sr = computeSr(collected);

  if (
    dr.length === 0 &&
    resistances.length === 0 &&
    immunities.length === 0 &&
    effectImmunities.length === 0 &&
    conversions.length === 0 &&
    !sr
  ) {
    return undefined;
  }
  return {
    dr,
    resistances,
    immunities: immunities.length > 0 ? immunities : undefined,
    effectImmunities: effectImmunities.length > 0 ? effectImmunities : undefined,
    conversions: conversions.length > 0 ? conversions : undefined,
    sr,
  };
}
