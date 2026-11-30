/**
 * Which {@link Change} targets the engine actually consumes.
 *
 * `compute.ts` only reads a subset of the targets that appear in vendored
 * buff/item/race/feat data (via Foundry's authoring vocabulary). Anything
 * outside that subset is silently collected-and-ignored by
 * {@link collectModifiers}/`forTarget` — the number never reaches the sheet,
 * with no signal to the player that a buff or item only half-applies.
 *
 * This module is the single source of truth for "does the engine apply this
 * target," used to render an honest "partial" badge on buff/gear rows in the
 * UI. It does not change engine behavior.
 *
 * IMPORTANT — keep this in sync with compute.ts: whenever compute.ts starts
 * consuming a new `forTarget(...)` target (or a new target prefix), add it to
 * {@link APPLIED_TARGETS} / {@link APPLIED_TARGET_PREFIXES} in the same
 * change. Check every `forTarget(` call site in compute.ts (plus the `skill.`
 * prefix grouping in computeSkills and the `attack.weapon.*`/
 * `damage.weapon.*` per-group targets in computeWeaponAttacks) — verify
 * against the real call sites, don't guess.
 */

import type { Change } from "@pf1/schema";
import { ABILITY_IDS } from "@pf1/schema";

import { SENSE_TARGET_IDS } from "./senses.js";

/**
 * Exact-match targets consumed by compute.ts.
 *
 * Includes `bonusFeats` and `bonusSkillRanks`, which are NOT read by the
 * engine at all — they're consumed directly by apps/web's model layer
 * (src/model/feats.ts and src/model/skills.ts budgets) outside of
 * `compute()`. They're still "applied" from the player's point of view, so
 * they belong in this set even though grep won't find them in compute.ts.
 */
const APPLIED_TARGETS = new Set<string>([
  // six abilities
  ...ABILITY_IDS,
  // saves
  "fort",
  "ref",
  "will",
  "allSavingThrows",
  // AC (computeAc)
  "ac",
  "aac",
  "sac",
  "nac",
  // combat maneuver
  "cmb",
  "cmd",
  // initiative
  "init",
  // hit points
  "hp",
  // temporary hit points a source GRANTS (computeGrantedTempHp)
  "tempHp",
  // whole-skills bonus (computeSkills globalSkillMods)
  "skills",
  // skills keyed to one ability (computeSkills abilitySkillMods)
  ...ABILITY_IDS.map((ab) => `${ab}Skills`),
  // general/melee/ranged attack + damage
  "attack",
  "mattack",
  "rattack",
  // thrown weapon attack rolls (NOT touch attacks — PF1 has no separate
  // touch-attack change target; an ordinary melee/ranged attack roll
  // compared against touch AC already uses "mattack"/"rattack"). Applied
  // only to a weapon instance that's both category "ranged" and tagged
  // "thrown" — see computeWeaponAttacks in compute.ts.
  "tattack",
  "damage",
  "wdamage",
  "mwdamage",
  "rwdamage",
  "twdamage",
  // natural attack rolls/damage (derivePcNaturalAttacks for the PC's own
  // body, plus computePolymorphAttacks for an active polymorph form)
  "nattack",
  "ndamage",
  // movement speeds
  "landSpeed",
  "flySpeed",
  "swimSpeed",
  "climbSpeed",
  "burrowSpeed",
  // size step shifts
  "size",
  // armor-training max-dex-bonus increase
  "mDexA",
  // armor-check-penalty reduction
  "acpA",
  // consumed outside compute() by apps/web/src/model/feats.ts + skills.ts
  "bonusFeats",
  "bonusSkillRanks",
  // spell resistance / damage reduction (computeDefenses)
  "spellResist",
  "dr",
  "drNonlethal",
  // special senses (computeSenses) — the whole `sense*` family
  ...SENSE_TARGET_IDS,
  // carrying capacity (computeEncumbrance's carryAdjustments, only visible
  // on the sheet when `settings.encumbranceEnabled` is on — same posture as
  // `mDexA`/`acpA` above, which are also encumbrance/armor-training-gated)
  "carryStr",
  "carryMult",
  // spell save DCs / caster level checks, all-scopes forms (computeSpellDCs /
  // computeClChecks in spell-dcs.ts; the scoped forms are prefix-matched below)
  "spellDC",
  "clCheck",
  // concentration checks, general and defensive-only (concentration.ts)
  "concentration",
  "concentration.defensive",
  // an item's raise to a weapon training bonus (compute.ts weaponGroupModifiers)
  "weaponTraining",
]);

/**
 * Prefix-matched targets: anything with the target string starting with one
 * of these (before a `.` separator) is consumed by compute.ts.
 *
 * - `skill.<id>` — per-skill bonuses, grouped by base skill id in computeSkills.
 * - `attack.weapon.<group>` / `damage.weapon.<group>` — per-weapon-group feat
 *   bonuses (e.g. Weapon Focus / Weapon Specialization, keyed by a weapon's
 *   free-text `.group` tag) AND semantic weapon-group bonuses (Weapon Training
 *   and its archetype reflavors, keyed by the weapon's vendored, normalized
 *   `.weaponGroups` — see `weapon-groups.ts`'s
 *   `normalizeWeaponGroup`/`WEAPON_GROUPS`) in computeWeaponAttacks.
 * - `cmb.weapon.<group>` / `cmd.weapon.<group>` — a maneuver made with a
 *   weapon of that group, and CMD against an attempt to disarm or sunder one
 *   (Weapon Training), keyed like `attack.weapon.<group>`. This engine's own
 *   convention.
 * - `dr.<bypass>` / `drNonlethal.<bypass>` / `eres.<energy>` /
 *   `imm.<damageType>` / `immEffect.<effect>` / `convert.<rule>` — qualified
 *   DR (and DR against nonlethal damage only), energy resistance, damage-type
 *   immunity, immunity to something that isn't damage, and rules that change
 *   the kind of damage taken (computeDefenses).
 *   Not a vendored Foundry vocabulary (no such target occurs upstream today) —
 *   this engine's own convention so a user-authored buff can grant them.
 * - `abilityDC.<family>` — a modifier scoped to one enemy-facing ability-DC
 *   family (hex, channel energy, bomb, cruelty, mesmerist trick, Stunning
 *   Fist, Quivering Palm — `ability-dcs.ts`'s `ABILITY_DC_FAMILIES`), applied
 *   to every instance of that family the character has. Also this engine's
 *   own convention, not a vendored Foundry target.
 * - `spellDC.<school>` — a spell-save-DC bonus scoped to one school of magic
 *   (`spell-dcs.ts`'s `SPELL_SCHOOLS` keys — Spell Focus). Also this engine's
 *   own convention.
 * - `precision.<kind>[.<scope>]` — precision dice a source adds to qualifying
 *   attack lines as a rider, never to damage totals (`precision-damage.ts`).
 *   This engine's own convention.
 * - `clCheck.<kind>` — a caster-level-check bonus scoped to one kind of check
 *   (`sr` to overcome spell resistance, `dispel` — Spell Penetration, Dispel
 *   Focus). Distinct from the still-unapplied `cl` target (caster level
 *   itself). Also this engine's own convention.
 */
const APPLIED_TARGET_PREFIXES = [
  "skill.",
  "attack.weapon.",
  "damage.weapon.",
  "cmb.weapon.",
  "cmd.weapon.",
  "dr.",
  "drNonlethal.",
  "eres.",
  "imm.",
  "immEffect.",
  "convert.",
  "abilityDC.",
  "spellDC.",
  "clCheck.",
  "precision.",
];

/** True if `compute()` (or the model-layer budgets it feeds) applies `target`. */
export function isTargetApplied(target: string): boolean {
  if (APPLIED_TARGETS.has(target)) return true;
  return APPLIED_TARGET_PREFIXES.some((prefix) => target.startsWith(prefix));
}

/** The subset of `changes` whose target the sheet does NOT apply anywhere. */
export function unappliedChanges(changes: readonly Change[]): Change[] {
  return changes.filter((c) => !isTargetApplied(c.target));
}

/**
 * Short human phrases for the common unapplied targets, for the UI's "not
 * auto-applied: …" tooltip. Falls back to the raw target string for anything
 * not listed here — the badge should still show up even if we haven't
 * bothered to give a target a friendly name yet.
 */
export const UNAPPLIED_TARGET_LABELS: Record<string, string> = {
  cl: "caster level",
  critConfirm: "crit confirmation rolls",
  reach: "reach",
  allChecks: "all ability checks",
  strChecks: "Str-based ability checks",
  dexChecks: "Dex-based ability checks",
  conChecks: "Con-based ability checks",
  intChecks: "Int-based ability checks",
  wisChecks: "Wis-based ability checks",
  chaChecks: "Cha-based ability checks",
  strPen: "Strength penalties",
  dexPen: "Dexterity penalties",
  conPen: "Constitution penalties",
  intPen: "Intelligence penalties",
  wisPen: "Wisdom penalties",
  chaPen: "Charisma penalties",
};

/** Human label for an unapplied target, falling back to the raw string. */
export function unappliedTargetLabel(target: string): string {
  return UNAPPLIED_TARGET_LABELS[target] ?? target;
}
