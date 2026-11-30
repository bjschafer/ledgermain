/**
 * Precision damage riders: extra dice a source adds to a hit only against a
 * target in a particular state (flanked, unaware, adjacent). Sources are
 * ordinary `Change`s on `precision.<kind>[.<scope>]` targets whose value is a
 * dice count, so class features and archetype grants feed them through the
 * normal collection pipeline. They are never summed into a damage bonus:
 * whether the trigger holds is the GM's call.
 *
 * Scope suffix: absent = every weapon, `melee`, `ranged`, or `firearm`.
 */
import type {
  CharacterDoc,
  DerivedNaturalAttack,
  PrecisionRider,
  PrecisionRiderSource,
  ResolvedWeaponAttack,
} from "@pf1/schema";

import { classFeatureLevel } from "./class-feature-level.js";
import type { CollectedModifier } from "./collect/shared.js";
import { hiddenStrikeDice } from "./tables.js";

export const PRECISION_TARGET_PREFIX = "precision.";

type PrecisionScope = "any" | "melee" | "ranged" | "firearm";

const SCOPE_LABELS: Record<Exclude<PrecisionScope, "any">, string> = {
  melee: "melee only",
  ranged: "ranged only",
  firearm: "firearms only",
};

interface PrecisionKindDef {
  label: string;
  /** Faces per die. */
  die: number;
  trigger: string;
  /** The trigger on a ranged line, when it differs (a ranged attack never flanks). */
  rangedTrigger?: string;
  /** A ranged attack qualifies only within this many feet. */
  rangedWithinFt?: number;
  notes: readonly string[];
}

const PRECISION_NOT_MULTIPLIED = "Precision damage: not multiplied on a critical hit.";

/** Display order is the key order. */
export const PRECISION_KINDS: Readonly<Record<string, PrecisionKindDef>> = {
  sneakAttack: {
    label: "Sneak attack",
    die: 6,
    trigger: "flanking or denied Dex",
    rangedTrigger: "denied Dex",
    rangedWithinFt: 30,
    notes: [
      PRECISION_NOT_MULTIPLIED,
      "No effect against concealment, or creatures immune to critical hits or precision damage.",
      "A weapon that deals nonlethal damage can deal the extra damage as nonlethal.",
    ],
  },
  studiedStrike: {
    label: "Studied strike",
    die: 6,
    trigger: "studied target, free action on a hit",
    notes: [
      PRECISION_NOT_MULTIPLIED,
      "Creatures immune to sneak attacks are immune. No effect against concealment.",
      "A weapon that deals nonlethal damage can deal the extra damage as nonlethal.",
    ],
  },
  hiddenStrike: {
    label: "Hidden strike",
    die: 8,
    trigger: "unaware, thinks you an ally, or startled",
    rangedWithinFt: 30,
    notes: [PRECISION_NOT_MULTIPLIED, "Creatures immune to precision damage take none."],
  },
  bellyShot: {
    label: "Belly shot",
    die: 6,
    trigger: "adjacent target, on a hit",
    notes: ["Creatures immune to precision damage, critical hits, or sneak attacks take none."],
  },
  backstabber: {
    label: "Backstabber",
    die: 6,
    trigger: "target threatened by your scapegoat",
    notes: [PRECISION_NOT_MULTIPLIED, "Stacks with sneak attack and similar effects."],
  },
};

/**
 * What a precision grant's provenance reads: "Rogue 5", or "Inquisitor 7
 * (Sanctified Slayer)" for an archetype's own grant. Any other target keeps
 * `fallback`.
 */
export function precisionSourceLabel(
  target: string,
  fallback: string,
  className: string,
  level: number,
  archetypeName?: string,
): string {
  if (!target.startsWith(PRECISION_TARGET_PREFIX)) return fallback;
  return archetypeName ? `${className} ${level} (${archetypeName})` : `${className} ${level}`;
}

interface PrecisionSource {
  kind: string;
  scope: PrecisionScope;
  /** "Rogue 5". */
  source: string;
  dice: number;
}

function parseTarget(target: string): { kind: string; scope: PrecisionScope } | undefined {
  if (!target.startsWith(PRECISION_TARGET_PREFIX)) return undefined;
  const [kind, scope = "any"] = target.slice(PRECISION_TARGET_PREFIX.length).split(".");
  if (!kind || !(kind in PRECISION_KINDS)) return undefined;
  if (scope !== "any" && scope !== "melee" && scope !== "ranged" && scope !== "firearm") {
    return undefined;
  }
  return { kind, scope };
}

/** Every precision dice grant on the character, one entry per contributing source. */
export function collectPrecisionSources(
  doc: CharacterDoc,
  collected: readonly CollectedModifier[],
): PrecisionSource[] {
  const out: PrecisionSource[] = [];
  for (const m of collected) {
    const parsed = parseTarget(m.target);
    if (!parsed || !(m.value > 0)) continue;
    out.push({ ...parsed, source: m.source, dice: m.value });
  }
  // A stalker's hidden strike is a vigilante specialization choice, which
  // formulas cannot read.
  const vigilanteLevel = classFeatureLevel(doc, "vigilante");
  if (vigilanteLevel > 0 && doc.build.vigilanteSpecialization === "stalker") {
    out.push({
      kind: "hiddenStrike",
      scope: "any",
      source: `Vigilante ${vigilanteLevel}`,
      dice: hiddenStrikeDice(vigilanteLevel).dice,
    });
  }
  return out;
}

/** Sneak attack dice that reach every attack line, for the class feature summary. */
export function stackedSneakAttackDice(sources: readonly PrecisionSource[]): number {
  return sources
    .filter((s) => s.kind === "sneakAttack" && s.scope === "any")
    .reduce((n, s) => n + s.dice, 0);
}

interface LineShape {
  ranged: boolean;
  firearm: boolean;
}

function reaches(scope: PrecisionScope, line: LineShape): boolean {
  switch (scope) {
    case "any":
      return true;
    case "melee":
      return !line.ranged;
    case "ranged":
      return line.ranged;
    case "firearm":
      return line.firearm;
  }
}

/** The riders that can apply to one attack line, in `PRECISION_KINDS` order. */
export function precisionRidersFor(
  sources: readonly PrecisionSource[],
  line: LineShape,
): PrecisionRider[] | undefined {
  const riders: PrecisionRider[] = [];
  for (const [kind, def] of Object.entries(PRECISION_KINDS)) {
    const bySource = new Map<string, PrecisionRiderSource>();
    for (const s of sources) {
      if (s.kind !== kind || !reaches(s.scope, line)) continue;
      const existing = bySource.get(s.source);
      if (existing) existing.dice += s.dice;
      else {
        bySource.set(s.source, {
          source: s.source,
          dice: s.dice,
          ...(s.scope !== "any" ? { scope: SCOPE_LABELS[s.scope] } : {}),
        });
      }
    }
    const contributing = [...bySource.values()];
    const dice = contributing.reduce((n, s) => n + s.dice, 0);
    if (dice <= 0) continue;
    const withinFt = line.ranged ? def.rangedWithinFt : undefined;
    const trigger = (line.ranged && def.rangedTrigger) || def.trigger;
    riders.push({
      kind,
      label: def.label,
      dice,
      die: def.die,
      diceLabel: `${dice}d${def.die}`,
      trigger: withinFt ? `${trigger}, within ${withinFt} ft` : trigger,
      notes:
        withinFt !== undefined
          ? [...def.notes, `Ranged attacks count only within ${withinFt} feet.`]
          : [...def.notes],
      sources: contributing,
    });
  }
  return riders.length > 0 ? riders : undefined;
}

/** Attach `precision` to every weapon and natural attack line the sources reach. */
export function attachPrecisionRiders(
  doc: CharacterDoc,
  collected: readonly CollectedModifier[],
  attacks: ResolvedWeaponAttack[],
  naturalAttacks: DerivedNaturalAttack[] | undefined,
): void {
  const sources = collectPrecisionSources(doc, collected);
  if (sources.length === 0) return;
  for (const attack of attacks) {
    const precision = precisionRidersFor(sources, {
      ranged: attack.category === "ranged",
      firearm: attack.firearm !== undefined,
    });
    if (precision) attack.precision = precision;
  }
  for (const line of naturalAttacks ?? []) {
    const precision = precisionRidersFor(sources, { ranged: false, firearm: false });
    if (precision) line.precision = precision;
  }
}
