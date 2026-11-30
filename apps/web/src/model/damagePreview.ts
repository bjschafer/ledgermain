/**
 * Composes the free-text damage parser with the engine's DR/resistance
 * resolver into the single view object `HpPanel` renders — parse what was
 * typed, resolve it against the character's defenses, and say plainly what
 * will be applied and why.
 *
 * The whole point of surfacing this rather than silently applying a reduced
 * number is that two of its inputs are assumptions the app is not entitled to
 * make on its own: an untyped amount is *assumed* to be weapon damage (see
 * `DEFAULT_DAMAGE_TYPE`), and whether the attack bypassed a DR line is
 * something only the GM knows. Both are visible and both are overridable —
 * type an explicit damage type to fix the first, toggle a bypass chip for the
 * second.
 *
 * A bypass has two ways in, and they compose: naming the material in the
 * damage text ("12 adamantine") turns the matching chip on, and a chip click
 * overrides whatever the text said in either direction. The text is the
 * default because it's what the GM actually announced; the click stays
 * authoritative because it's the later, more deliberate act.
 */
import {
  isPhysicalDamage,
  resolveDamage,
  type AblativePool,
  type DamageResolution,
} from "@pf1/engine";
import type { Defenses } from "@pf1/schema";

import { parseDamageInput, type DamageParse } from "./damageInput.js";

export interface DamagePreview {
  /** False when nothing parseable was typed; the panel shows no preview. */
  ok: boolean;
  parse: DamageParse;
  resolution: DamageResolution;
  /**
   * What the Damage button applies: the post-immunity/DR/resistance total,
   * `nonlethal` included.
   */
  amount: number;
  /** The part of `amount` that goes on the nonlethal tally rather than HP. */
  nonlethal: number;
  /** Raw total, which is what Heal and Nonlethal use (neither is reduced). */
  raw: number;
  /** True when defenses actually changed the number. */
  reduced: boolean;
  /**
   * True when the amount that will be applied rests on the weapon-damage
   * assumption rather than a stated type, so the panel can say so.
   */
  assumed: boolean;
  /** Distinct bypass atoms the character's DR cares about, for the chip row. */
  bypassOptions: string[];
  /** Bypasses actually in force — chip overrides layered over what was typed. */
  bypasses: string[];
  /** Of those, the ones that came from the damage text rather than a chip. */
  typedBypasses: string[];
  /**
   * True when the input is a single amount with no type named — the case the
   * field has always handled, and the only one worth showing a syntax tip for.
   */
  bare: boolean;
  /**
   * Whether to echo the parsed terms back. Anything other than a plain bare
   * number gets an echo, even when no defense touched it: naming a type is a
   * deliberate act, and it should be visibly understood rather than silently
   * accepted.
   */
  showTerms: boolean;
  /**
   * True when this hit contains physical damage, i.e. when DR could apply at
   * all. Gates the bypass chips — they are meaningless against pure energy.
   */
  hasPhysical: boolean;
  /** One-line explanation, e.g. `"18 → 3 · DR 10/—, Resist cold 5"`. */
  summary: string;
}

/**
 * Every distinct qualifier atom across the character's DR lines, minus the
 * unbypassable `—`. Compound qualifiers are split into their parts so "DR
 * 10/silver and magic" offers a `silver` chip and a `magic` chip rather than
 * one unusable combined chip.
 */
export function bypassOptionsFor(defenses: Defenses | undefined): string[] {
  const atoms = new Set<string>();
  for (const entry of defenses?.dr ?? []) {
    if (entry.qualifier === "—") continue;
    for (const part of entry.qualifier.split(/-and-|-or-/)) {
      if (part) atoms.add(part);
    }
  }
  return [...atoms].sort();
}

/**
 * Builds the panel's view of what typing `raw` would do.
 *
 * `bypassOverrides` is the chip row's state, and holds only the qualifiers
 * the player actually clicked — `true` forces a bypass on, `false` forces off
 * one the damage text named. Everything unmentioned follows the text.
 */
export function damagePreview(
  raw: string,
  defenses: Defenses | undefined,
  bypassOverrides: Readonly<Record<string, boolean>> = {},
  pools: readonly AblativePool[] = [],
): DamagePreview {
  const bypassOptions = bypassOptionsFor(defenses);
  const parse = parseDamageInput(raw, bypassOptions);

  const active = new Set(parse.bypasses);
  for (const [qualifier, on] of Object.entries(bypassOverrides)) {
    if (on) active.add(qualifier);
    else active.delete(qualifier);
  }
  const bypasses = [...active].sort();

  const resolution = resolveDamage(parse.terms, defenses, { bypasses, pools });
  const reduced = resolution.final !== resolution.raw;
  // Only an assumption that DR actually acted on is worth flagging; an
  // inferred type on a character with no DR changed nothing.
  const assumed = reduced && parse.terms.some((t) => t.inferred);

  const detail = resolution.reductions.map((r) => r.label).join(", ");
  const summary = !parse.ok
    ? ""
    : reduced
      ? `${resolution.raw} → ${resolution.final}${detail ? ` · ${detail}` : ""}`
      : `${resolution.final}`;

  const lone = parse.terms[0];
  const bare =
    parse.terms.length === 1 && lone?.inferred === true && !lone.precision && !lone.nonlethal;

  return {
    ok: parse.ok,
    parse,
    resolution,
    amount: resolution.final,
    nonlethal: resolution.nonlethal,
    raw: resolution.raw,
    reduced,
    assumed,
    bypassOptions,
    bypasses,
    typedBypasses: parse.bypasses,
    bare,
    showTerms: parse.ok && (!bare || reduced),
    hasPhysical: parse.terms.some((t) => isPhysicalDamage(t.type)),
    summary,
  };
}
