/**
 * Pure transitions + derived helpers for ability damage/drain/penalty and
 * negative levels — collectively "afflictions". The mechanical effect (the
 * -1-per-2-points modifier math, the drain-lowers-the- score math, the
 * negative-level penalties) all lives in the engine (`@pf1/engine`
 * `collectModifiers` for the character, `abilityAfflictionBuffs` for a tracked
 * creature); this module only edits `doc.live.*` and answers the couple of
 * display-only questions (unconscious? dying?) that the engine deliberately
 * does NOT model (PF1 RAW says "surface a warning," not "compute a knockout").
 *
 * Natural healing: PF1 RAW heals 1 point of ability damage per ability per day
 * of rest, wired into the single "new day" action (`model/rest.ts`
 * `restNewDay`) via {@link restAbilityDamage} below, for the character and
 * every tracked creature alike. Players can still adjust ability damage by
 * hand via the per-ability stepper for anything `restNewDay` doesn't cover
 * (e.g. multiple recoveries at once, or correcting a value).
 */
import { ABILITY_IDS } from "@pf1/schema";
import type { AbilityAfflictions, AbilityId, CharacterDoc, DerivedSheet } from "@pf1/schema";

import { ABILITY_NAMES } from "./names.js";
import { CREATURE_KEYS, type CreatureBuildKey } from "./creatureChanges.js";

/** The three PF1 ability-affliction flavors this module edits. */
export type AbilityAfflictionKind = "damage" | "drain" | "penalty";

/** One active affliction, for list rendering. */
export interface ActiveAbilityAffliction {
  ability: AbilityId;
  kind: AbilityAfflictionKind;
  points: number;
}

const KIND_TO_FIELD = {
  damage: "abilityDamage",
  drain: "abilityDrain",
  penalty: "abilityPenalty",
} as const satisfies Record<AbilityAfflictionKind, keyof AbilityAfflictions>;

function nonNegInt(n: number): number {
  if (Number.isNaN(n)) return 0;
  return Math.max(0, Math.trunc(n));
}

function pointsIn(
  holder: AbilityAfflictions | undefined,
  kind: AbilityAfflictionKind,
  ability: AbilityId,
): number {
  return holder?.[KIND_TO_FIELD[kind]]?.[ability] ?? 0;
}

/** The one-field patch that sets `kind` on `ability`; 0 removes the entry. */
function afflictionPatch(
  holder: AbilityAfflictions | undefined,
  kind: AbilityAfflictionKind,
  ability: AbilityId,
  value: number,
): AbilityAfflictions {
  const field = KIND_TO_FIELD[kind];
  const next = { ...holder?.[field] };
  const clamped = nonNegInt(value);
  if (clamped === 0) delete next[ability];
  else next[ability] = clamped;
  return { [field]: next };
}

function listAfflictions(holder: AbilityAfflictions | undefined): ActiveAbilityAffliction[] {
  const out: ActiveAbilityAffliction[] = [];
  for (const kind of ["damage", "drain", "penalty"] as const) {
    for (const ability of ABILITY_IDS) {
      const points = pointsIn(holder, kind, ability);
      if (points > 0) out.push({ ability, kind, points });
    }
  }
  return out;
}

/** `holder` after one day of natural healing, or undefined when it has no damage to heal. */
function healedOneDay(holder: AbilityAfflictions | undefined): AbilityAfflictions | undefined {
  const map = holder?.abilityDamage;
  if (!map || !ABILITY_IDS.some((id) => (map[id] ?? 0) > 0)) return undefined;
  let next: AbilityAfflictions = {};
  for (const ability of ABILITY_IDS) {
    const points = map[ability] ?? 0;
    if (points > 0) next = afflictionPatch(next, "damage", ability, points - 1);
  }
  return next;
}

/** Current points of `kind` affliction on `ability` (0 when unset). */
export function getAbilityAffliction(
  doc: CharacterDoc,
  kind: AbilityAfflictionKind,
  ability: AbilityId,
): number {
  return pointsIn(doc.live, kind, ability);
}

/**
 * Set `kind` affliction points on `ability`, clamped to >= 0. A value of 0
 * removes the entry entirely (keeps the map tidy / matches back-compat "no
 * entry = 0" semantics rather than accumulating explicit zeros).
 */
export function setAbilityAffliction(
  doc: CharacterDoc,
  kind: AbilityAfflictionKind,
  ability: AbilityId,
  value: number,
): CharacterDoc {
  return {
    ...doc,
    live: { ...doc.live, ...afflictionPatch(doc.live, kind, ability, value) },
  };
}

/** Every `{ability, kind, points}` currently active, for panel rendering. */
export function activeAbilityAfflictions(doc: CharacterDoc): ActiveAbilityAffliction[] {
  return listAfflictions(doc.live);
}

/** A tracked creature's own active afflictions. */
export function activeCreatureAfflictions(
  doc: CharacterDoc,
  key: CreatureBuildKey,
): ActiveAbilityAffliction[] {
  return listAfflictions(doc.live[key]);
}

/** Set a tracked creature's own affliction, like {@link setAbilityAffliction}. No-ops if it isn't tracked. */
export function setCreatureAbilityAffliction(
  doc: CharacterDoc,
  key: CreatureBuildKey,
  kind: AbilityAfflictionKind,
  ability: AbilityId,
  value: number,
): CharacterDoc {
  if (!doc.build[key]) return doc;
  const live = doc.live[key];
  return {
    ...doc,
    live: { ...doc.live, [key]: { ...live, ...afflictionPatch(live, kind, ability, value) } },
  };
}

/**
 * Rest / new day: heal 1 point of ability DAMAGE per currently-damaged
 * ability (PF1 RAW natural healing, one day of rest = 1 point per ability),
 * on the character and on every tracked creature. Ability DRAIN (lowers the
 * score itself; only restoration magic heals it) and ability PENALTIES (tied
 * to whatever ongoing effect caused them, not to daily rest) are deliberately
 * left untouched. Returns the same doc reference when nothing has damage.
 */
export function restAbilityDamage(doc: CharacterDoc): CharacterDoc {
  let live = doc.live;
  const own = healedOneDay(live);
  if (own) live = { ...live, ...own };
  for (const key of CREATURE_KEYS) {
    const healed = healedOneDay(live[key]);
    if (healed) live = { ...live, [key]: { ...live[key], ...healed } };
  }
  return live === doc.live ? doc : { ...doc, live };
}

/** Negative levels, split temporary/permanent (both 0 when unset). */
export function getNegativeLevels(doc: CharacterDoc): { temporary: number; permanent: number } {
  return {
    temporary: doc.live.negativeLevels?.temporary ?? 0,
    permanent: doc.live.negativeLevels?.permanent ?? 0,
  };
}

/** Total negative levels (temporary + permanent) — what the engine penalizes by. */
export function totalNegativeLevels(doc: CharacterDoc): number {
  const { temporary, permanent } = getNegativeLevels(doc);
  return temporary + permanent;
}

/** Set the temporary or permanent negative-level count, clamped to >= 0. */
export function setNegativeLevels(
  doc: CharacterDoc,
  which: "temporary" | "permanent",
  value: number,
): CharacterDoc {
  const current = getNegativeLevels(doc);
  const next = { ...current, [which]: nonNegInt(value) };
  return { ...doc, live: { ...doc.live, negativeLevels: next } };
}

/** True when any affliction (ability or negative-level) is currently active. */
export function hasAnyAffliction(doc: CharacterDoc): boolean {
  return activeAbilityAfflictions(doc).length > 0 || totalNegativeLevels(doc) > 0;
}

const PHYSICAL_ABILITIES: ReadonlySet<AbilityId> = new Set(["str", "dex", "con"]);

/**
 * What reaching the damage threshold means for `ability` (PF1 RAW): physical
 * abilities (Str/Dex/Con) knock the character unconscious; mental abilities
 * (Int/Wis/Cha) leave them unable to act coherently.
 */
export function disabledByDamageLabel(ability: AbilityId): string {
  return PHYSICAL_ABILITIES.has(ability) ? "unconscious" : "unable to act coherently";
}

/**
 * The score the rules say `ability` has. Damage and penalty never lower the
 * score (CRB p. 555), but the engine subtracts `2*floor(points/2)` of each
 * from the derived score to land the modifier exactly, so this adds that back.
 * Drain genuinely lowers the score and stays in.
 */
function rulesScore(
  holder: AbilityAfflictions | undefined,
  ability: AbilityId,
  derivedScore: number,
): number {
  const evenPart = (points: number) => 2 * Math.floor(points / 2);
  return (
    derivedScore +
    evenPart(pointsIn(holder, "damage", ability)) +
    evenPart(pointsIn(holder, "penalty", ability))
  );
}

/**
 * Per-ability "unconscious/helpless" warning (PF1 RAW: Str/Dex/Con damage
 * reaching the current score) or "unable to act coherently" (Int/Wis/Cha),
 * compared against the rules score rather than the engine's reduced one, which
 * would trigger far too early.
 */
function damageReachesScore(
  holder: AbilityAfflictions | undefined,
  ability: AbilityId,
  derivedScore: number,
): boolean {
  const damage = pointsIn(holder, "damage", ability);
  return damage > 0 && damage >= rulesScore(holder, ability, derivedScore);
}

/** {@link damageReachesScore} for the character's own sheet. */
export function isDisabledByDamage(
  doc: CharacterDoc,
  derived: DerivedSheet,
  ability: AbilityId,
): boolean {
  return damageReachesScore(doc.live, ability, derived.abilities[ability].total);
}

/** What one affliction does right now, e.g. "−1 mod", "score −2", "no penalty until 2 points". */
export function afflictionEffectLabel(kind: AbilityAfflictionKind, points: number): string {
  if (kind === "drain") return `score −${points}`;
  const modPenalty = Math.floor(points / 2);
  return modPenalty === 0 ? "no penalty until 2 points" : `−${modPenalty} mod`;
}

/** How an afflicted ability should read on a stat tile. */
export interface AfflictedAbilityDisplay {
  /** The score as the rules read it: drain lowers it, damage and penalty don't. */
  score: number;
  /** One short tag per affliction, e.g. "1 damage". */
  tags: string[];
  /** One sentence per affliction, for a tooltip. */
  detail: string;
}

/** Display for an ability with damage, drain or penalty on it; undefined when it has none. */
export function afflictedAbilityDisplay(
  holder: AbilityAfflictions | undefined,
  ability: AbilityId,
  derivedScore: number,
): AfflictedAbilityDisplay | undefined {
  const active = listAfflictions(holder).filter((a) => a.ability === ability);
  if (active.length === 0) return undefined;
  return {
    score: rulesScore(holder, ability, derivedScore),
    tags: active.map((a) => `${a.points} ${a.kind}`),
    detail: active
      .map(
        (a) =>
          `${a.points} ${ABILITY_NAMES[ability]} ${a.kind}: ${afflictionEffectLabel(a.kind, a.points)}.`,
      )
      .join(" "),
  };
}

/** True when total negative levels have reached/exceeded the character's Hit Dice (= level here). */
export function negLevelDeathWarning(doc: CharacterDoc, derived: DerivedSheet): boolean {
  const total = totalNegativeLevels(doc);
  return total > 0 && total >= derived.level;
}

/**
 * PF1 RAW: an ability score reduced to 0 or below has an immediate mechanical
 * consequence independent of HP — Str 0 leaves a creature helpless (unable to
 * move), Dex 0 leaves it paralyzed, Con 0 kills it outright (`model/hp.ts`
 * `hpState` enforces the death itself, checked first and independent of the
 * HP-loss dying track — see its doc comment), and Int/Wis/Cha 0 knocks it
 * unconscious. Reads the derived TOTAL (damage + drain + penalty, already
 * combined by the engine), not raw build score, so it reacts to drain and
 * penalties too, not just damage.
 *
 * Distinct from {@link isDisabledByDamage} above: that warns when ability
 * DAMAGE alone reaches the *current* score (RAW's separate "damage equals
 * current score" unconsciousness rule). This one fires when the derived total
 * has actually been driven to 0 or below by any combination of afflictions.
 * The two can both be true for the same ability at once (heavy damage alone
 * can push the derived total to 0) — callers should word them so they read as
 * complementary facts, not a duplicated warning.
 */
export function abilityZeroWarnings(
  derived: DerivedSheet,
): { ability: AbilityId; effect: string }[] {
  return zeroWarnings((id) => derived.abilities[id].total);
}

function zeroWarnings(score: (id: AbilityId) => number): { ability: AbilityId; effect: string }[] {
  return ABILITY_IDS.filter((id) => score(id) <= 0).map((ability) => ({
    ability,
    effect: ABILITY_ZERO_EFFECT[ability],
  }));
}

/**
 * Both warnings above for a tracked creature, from its derived ability scores:
 * which abilities' damage has reached the current score, and which scores have
 * dropped to 0 or below.
 */
export function creatureAfflictionWarnings(
  doc: CharacterDoc,
  key: CreatureBuildKey,
  abilities: Readonly<Record<AbilityId, { score: number }>>,
): { disabled: AbilityId[]; zero: { ability: AbilityId; effect: string }[] } {
  const live = doc.live[key];
  return {
    disabled: ABILITY_IDS.filter((id) => damageReachesScore(live, id, abilities[id].score)),
    zero: zeroWarnings((id) => abilities[id].score),
  };
}

const ABILITY_ZERO_EFFECT: Record<AbilityId, string> = {
  str: "helpless (unable to move)",
  dex: "paralyzed",
  con: "dead",
  int: "unconscious",
  wis: "unconscious",
  cha: "unconscious",
};
