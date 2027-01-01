/**
 * Pure HP transitions for the live tracker. Each returns a NEW document so they
 * are trivially unit-testable and safe as React state reducers. Derived max HP
 * lives on the computed sheet, so functions that need it take it as a parameter
 * (the document never stores derived values).
 *
 * PF1 model:
 *   - Damage is absorbed by temporary HP first, then reduces current HP (which
 *     may go negative — the table tracks dying/death by the number). Temp HP
 *     is fully soaked before `current` ever changes, so `hpState` below never
 *     needs to look at temp HP — by the time it reads `current`, temp HP has
 *     already been factored in (or the damage never touched `current` at all).
 *   - Healing restores current HP up to max; it never restores temporary HP.
 *     Curing hit point damage also removes an equal amount of nonlethal damage
 *     (PF1 CRB, Nonlethal Damage), floored at 0.
 *   - Nonlethal damage accumulates separately; when it meets/exceeds current
 *     HP the creature is staggered/unconscious — see `hpState`.
 *
 * This module deliberately does not touch ability-damage-driven unconsciousness
 * (Str/Dex/Con damage reaching the current score) or the negative-level death
 * warning — those are HP-independent thresholds already modelled in
 * `model/afflictions.ts` (`isDisabledByDamage`, `negLevelDeathWarning`) and
 * surfaced by `AfflictionsPanel`. `hpState` only covers the HP-total-driven
 * dying/disabled/staggered states; a character can be in more than one of
 * these states at once and the UI shows both independently rather than this
 * module trying to merge them into one status.
 */

import { classByTag, compute } from "@pf1/engine";
import type { CharacterDoc, DerivedSheet, RefData } from "@pf1/schema";

type Hp = CharacterDoc["live"]["hp"];

function withHp(doc: CharacterDoc, hp: Hp): CharacterDoc {
  return { ...doc, live: { ...doc.live, hp } };
}

function nonNeg(n: number): number {
  return Number.isNaN(n) ? 0 : Math.max(0, Math.trunc(n));
}

/** Apply `amount` of (lethal) damage — temp HP soaks it first, then current. */
export function applyDamage(doc: CharacterDoc, amount: number): CharacterDoc {
  const dmg = nonNeg(amount);
  if (dmg === 0) return doc;
  const { current, temp, nonlethal } = doc.live.hp;
  const fromTemp = Math.min(temp, dmg);
  return withHp(doc, {
    current: current - (dmg - fromTemp),
    temp: temp - fromTemp,
    nonlethal,
  });
}

/**
 * Heal `amount` of current HP, capped at `max`. Does not restore temp HP.
 * Also removes an equal amount of nonlethal damage (floored at 0).
 */
export function applyHealing(doc: CharacterDoc, amount: number, max: number): CharacterDoc {
  const heal = nonNeg(amount);
  if (heal === 0) return doc;
  const { current, temp, nonlethal } = doc.live.hp;
  return withHp(doc, {
    current: Math.min(max, current + heal),
    temp,
    nonlethal: nonNeg(nonlethal - heal),
  });
}

/** Set the temporary HP pool (temp HP does not stack; the highest applies). */
export function setTempHp(doc: CharacterDoc, value: number): CharacterDoc {
  return withHp(doc, { ...doc.live.hp, temp: nonNeg(value) });
}

/**
 * Sync `live.hp.temp` to a buff/feature's granted temp-HP contribution after a
 * doc transition that may have activated/deactivated a `tempHp`-granting buff
 * (e.g. toggling Unchained Rage — see `@pf1/engine` `buff-effects.ts`).
 * `before`/`after` are the doc states immediately before and after that
 * transition; both get run through `compute` here to read
 * `DerivedSheet.hp.grantedTemp.total`.
 *
 * PF1 RAW backs the two rules this applies:
 *   - Activation/level-up raises the ceiling: if the granted total is now
 *     HIGHER than the current temp-HP pool, raise the pool to match (Unchained
 *     Rage's own d20pfsrd wording: entering rage grants "2 temporary hit
 *     points per Hit Die," i.e. the pool becomes (at least) that amount).
 *   - Full deactivation clears it: if the granted total drops to exactly 0 and
 *     there WAS a nonzero granted total before (a real "the last
 *     tempHp-granting buff just turned off" transition, not merely "nothing
 *     was granting anyway"), clear the pool to 0 — matches Unchained Rage's
 *     own RAW ("these temporary hit points... disappear when rage ends").
 *
 * Deliberately punted edge cases (this tracker keeps ONE unified `live.hp.temp`
 * pool, not a per-source ledger, so these can't be resolved more precisely
 * without a larger data-model change):
 *   - A pool that mixes buff-granted and unrelated MANUALLY-entered temp HP
 *     (e.g. a potion) is treated as one blob: a full deactivation clears the
 *     manual portion too, since there's no way to tell them apart once merged.
 *   - Partial deactivation (one of several simultaneously-active tempHp
 *     sources drops out while at least one other remains, so the granted
 *     total stays > 0 but shrinks) does NOT reduce the pool — it's left at
 *     its old (now stale-high) ceiling rather than guessing which source
 *     contributed what. Rare in practice (this app has no rage power/spell
 *     combo that stacks two simultaneous tempHp buffs yet).
 *   - A granted total that scales DOWN while still active (e.g. a
 *     level-dependent formula that could shrink, not a case any current
 *     source exercises) never lowers an already-higher pool — matches "never
 *     lowers" from the activation rule above, applied uniformly.
 *   - The "not replenished within 1 minute of a prior rage ending" clause
 *     (Unchained Rage's own RAW) isn't modeled — no cooldown timer exists in
 *     this tracker.
 */
export function applyGrantedTempHp(
  before: CharacterDoc,
  after: CharacterDoc,
  refData: RefData,
): CharacterDoc {
  const prevTotal = compute(before, refData).hp.grantedTemp.total;
  const nextTotal = compute(after, refData).hp.grantedTemp.total;
  if (nextTotal > after.live.hp.temp) return setTempHp(after, nextTotal);
  if (nextTotal === 0 && prevTotal > 0) return setTempHp(after, 0);
  return after;
}

/**
 * True when the sheet carries the engine's `nonlethalDamage` effect immunity
 * (`Defenses.effectImmunities`, e.g. the Undead/Ghoul sorcerer bloodline
 * capstones, the matching bloodrager capstones, and alchemist Mummification —
 * see `@pf1/engine` `defenses.ts`'s `EFFECT_IMMUNITY_LABELS`). A character
 * already carrying accumulated nonlethal damage when they gain the immunity
 * can still have it healed/cleared normally — this only gates ADDING more.
 */
export function isImmuneToNonlethal(sheet: DerivedSheet): boolean {
  return sheet.defenses?.effectImmunities?.some((e) => e.qualifier === "nonlethalDamage") ?? false;
}

/** Add nonlethal damage. */
export function addNonlethal(doc: CharacterDoc, amount: number): CharacterDoc {
  const add = nonNeg(amount);
  if (add === 0) return doc;
  return withHp(doc, { ...doc.live.hp, nonlethal: doc.live.hp.nonlethal + add });
}

/** Heal `amount` of nonlethal damage (floored at 0). */
export function healNonlethal(doc: CharacterDoc, amount: number): CharacterDoc {
  const heal = nonNeg(amount);
  if (heal === 0) return doc;
  return withHp(doc, { ...doc.live.hp, nonlethal: nonNeg(doc.live.hp.nonlethal - heal) });
}

/**
 * Rest for one night. Always clears temp HP and nonlethal damage entirely:
 * temp HP is a spell-granted buffer, not something rest restores, and PF1 RAW
 * heals nonlethal at 1 HP/level per HOUR — over the 8+ hours a "new day"
 * action represents, that's far more than any accumulated nonlethal total, so
 * a full clear is the exact result under both modes below, not a shortcut.
 * Ongoing damage ends too: nobody sleeps through a night of bleeding.
 *
 * `opts.mode` controls current-HP healing:
 * - `"full"` (default): heal straight to `max` — the earlier behavior, and
 *   still the default for any document without a `restMode` setting.
 * - `"natural"`: PF1 RAW night's-rest rate — current HP heals by `opts.level`
 *   × 1, capped at `max`. Full bed rest (2×level, a full day of doing nothing
 *   else) is deliberately out of scope for v1 — this only models one night.
 *
 * `opts` is optional (and `mode`/`level` within it) so older two-arg call
 * sites keep compiling and keep their heal-to-max behavior unchanged.
 */
export function restHp(
  doc: CharacterDoc,
  max: number,
  opts?: { mode?: "full" | "natural"; level?: number },
): CharacterDoc {
  const mode = opts?.mode ?? "full";
  const current =
    mode === "natural" ? Math.min(max, doc.live.hp.current + Math.max(0, opts?.level ?? 0)) : max;
  const rested = withHp(doc, { current, temp: 0, nonlethal: 0 });
  return doc.live.ongoingDamage
    ? { ...rested, live: { ...rested.live, ongoingDamage: undefined } }
    : rested;
}

/**
 * Reconcile `current` HP against a max that just changed from `prevMax` to
 * `max` because of a BUILD-time edit (leveling, a Con bump, editing a rolled
 * HP value, picking a familiar with a "+N hit points" master bonus, ...).
 * Returns the new current HP, or `null` when it should be left alone.
 *
 * Two independent rules, both about build edits never leaving live HP in a
 * state the table can't reach by playing:
 *   - `current > max` → clamp to `max`. Current HP above max is never a legal
 *     PF1 state (an overheal caps at max; temp HP is a separate pool), so a
 *     max that drops below it — lowering a rolled HP entry, removing a class
 *     level, a Con-lowering rebuild — has to drag it down. Applies whether or
 *     not the character was at full health, and regardless of `prevMax`, so a
 *     document that somehow got saved over max is repaired on load.
 *   - max ROSE while at full health (`current === prevMax`) → pin to the new
 *     `max`, so raising it doesn't silently read as damage. Guarded on
 *     `prevMax` being known and `current === prevMax`: a character that has
 *     actually taken damage is never auto-healed here, only by an explicit
 *     Heal/Rest.
 */
export function reconcileCurrentHp(
  current: number,
  max: number,
  prevMax: number | undefined,
): number | null {
  if (current > max) return max;
  if (prevMax !== undefined && max > prevMax && current === prevMax) return max;
  return null;
}

/** Manually set the "stabilized" flag — see the schema doc comment on `live.stable`. */
export function setStable(doc: CharacterDoc, stable: boolean): CharacterDoc {
  return { ...doc, live: { ...doc.live, stable } };
}

/** Discriminated HP-total status. See `hpState`'s doc comment for the state machine. */
type HpStatus =
  | "ok"
  | "no-hp"
  | "disabled"
  | "dying"
  | "stable"
  | "dead"
  | "staggered-nonlethal"
  | "unconscious-nonlethal";

export interface HpState {
  status: HpStatus;
  /**
   * The (typically negative) HP value at which the character dies from blood
   * loss: PF1 RAW kills a character whose current HP is negative and whose
   * magnitude is equal to or greater than their Constitution score, i.e.
   * `current <= -conTotal`. Uses the derived Con TOTAL (base score plus every
   * buff/drain/damage/negative-level modifier already folded in by the
   * engine), not the raw build score, since that's the number that actually
   * governs the threshold at the table right now. Only meaningful for the
   * `dying`/`stable`/HP-driven `dead` states — when `status` is `dead` via
   * the Con-total-<=0 rule below, `diesAt` is whatever `-conTotal` computes
   * to (possibly >= 0) and shouldn't be read as an HP threshold.
   */
  diesAt: number;
}

/**
 * Derive the PF1 dying/disabled/staggered/dead status from live HP + the
 * computed sheet's Con total. Pure and display-only — nothing here mutates
 * HP; a real stabilization roll (Con check / Heal check / magical healing) is
 * made at the table and recorded via `setStable`.
 *
 * State machine (checked in this order; lethal-HP states take priority over
 * nonlethal ones since nonlethal damage never causes dying/death):
 *   - `derived.hp.max === 0`            → `no-hp` (a brand-new character with
 *                                         no class levels yet — 0 current HP
 *                                         out of 0 max is not the same thing
 *                                         as being reduced to 0 HP, so it
 *                                         shouldn't read as `disabled`;
 *                                         checked first so it isn't masked by
 *                                         the `current === 0` case below)
 *   - `conTotal <= 0`                   → `dead`, regardless of current HP
 *                                         (PF1 RAW: an ability score — here,
 *                                         Con — reduced to 0 or below by any
 *                                         combination of damage/drain/penalty
 *                                         kills a character outright; a
 *                                         separate rule from the HP dying
 *                                         track below, checked first so it
 *                                         isn't masked by that track — see
 *                                         also `abilityZeroWarnings` in
 *                                         `model/afflictions.ts` for the
 *                                         other five abilities' 0-score
 *                                         effects)
 *   - `current <= -conTotal`            → `dead`
 *   - `current < 0`                     → `stable` if `live.stable` else `dying`
 *   - `current === 0`                   → `disabled` (staggered: one move or
 *                                         standard action per round; a
 *                                         strenuous act deals 1 more damage)
 *   - `nonlethal > current` (current>0) → `unconscious-nonlethal`
 *   - `nonlethal === current`           → `staggered-nonlethal`
 *   - otherwise                         → `ok`
 */
export function hpState(doc: CharacterDoc, derived: DerivedSheet): HpState {
  const { current, nonlethal } = doc.live.hp;
  const conTotal = derived.abilities.con.total;
  const diesAt = -conTotal;

  if (derived.hp.max === 0) {
    return { status: "no-hp", diesAt };
  }
  if (conTotal <= 0) {
    return { status: "dead", diesAt };
  }
  if (current <= diesAt) {
    return { status: "dead", diesAt };
  }
  if (current < 0) {
    return { status: doc.live.stable ? "stable" : "dying", diesAt };
  }
  if (current === 0) {
    return { status: "disabled", diesAt };
  }
  if (nonlethal > current) {
    return { status: "unconscious-nonlethal", diesAt };
  }
  if (nonlethal === current) {
    return { status: "staggered-nonlethal", diesAt };
  }
  return { status: "ok", diesAt };
}

/** Effective HP: what's left after nonlethal damage eats into current HP. */
export function effectiveHp(hp: { current: number; nonlethal: number }): number {
  return hp.current - hp.nonlethal;
}

/**
 * The shared "in trouble" threshold: effective HP at or below a quarter of
 * max. Not a PF1 rule — it's this tracker's own alarm line, the one place the
 * sheet spends red — so every readout that paints it (the HP box, the stat
 * strip, the play-tab badge, and each companion panel) has to agree on it or
 * the sheet contradicts itself mid-fight.
 *
 * The `max > 0` guard keeps a character with no class levels yet from reading
 * as bloodied at 0/0.
 */
export function isHpLow(effective: number, max: number): boolean {
  return max > 0 && effective <= Math.floor(max / 4);
}

/** One character level's row in the rolled-HP list. */
export interface HpRollRow {
  charLevel: number;
  /** The Hit Die at character level 1, which is always maxed. Absent on later levels. */
  firstDie?: number;
  /** What `compute()` counts for this level until a roll is entered. */
  average: number;
  /** Hit Dice this level's roll could have used, largest first. */
  dice: number[];
}

/**
 * The document doesn't say which class was taken at which character level, so
 * every level after 1st offers every Hit Die the character has past 1st.
 * Averages follow class-list order to match `compute()`.
 */
export function hpRollRows(doc: CharacterDoc, refData: RefData): HpRollRow[] {
  const perLevel = doc.identity.classes.flatMap((cls) =>
    Array<number>(cls.level).fill(classByTag(refData, cls.tag)?.hd ?? 8),
  );
  const dice = [...new Set(perLevel.slice(1))].sort((a, b) => b - a);
  return perLevel.map((die, i) => ({
    charLevel: i + 1,
    ...(i === 0 && { firstDie: die }),
    average: Math.floor(die / 2) + 1,
    dice,
  }));
}
