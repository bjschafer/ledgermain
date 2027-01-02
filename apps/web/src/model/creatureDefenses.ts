/**
 * The damage-related defenses of a tracked creature in the shape
 * `resolveDamage` reads, for damage the round clock deals without the player
 * subtracting anything by hand. Familiars print theirs as text ("acid 10",
 * "construct traits") and eidolons carry structured lines; companions and
 * phantoms have none of their own. Any of them can be resisting through a
 * shared buff.
 */
import {
  buildRollData,
  EFFECT_IMMUNITY_LABELS,
  evaluateBuffChange,
  isBuffLive,
  isEnergyDamage,
  normalizeQualifier,
  type DamageTypeId,
} from "@pf1/engine";
import type { CharacterDoc, Defenses, DerivedSheet, RefData } from "@pf1/schema";

import type { CreatureBuildKey } from "./creatureChanges.js";
import { deriveEidolonSheet } from "./eidolon.js";
import { deriveFamiliarSheet } from "./familiar.js";

/**
 * Creature types whose traits include immunity to bleed (PF1 Bestiary,
 * Creature Types: construct, elemental, undead). Plant traits don't.
 */
const BLEED_IMMUNE_TRAITS = new Set([
  "bleed",
  "construct traits",
  "elemental traits",
  "undead traits",
]);

const IMMUNITY_SLUGS = new Map(
  Object.entries(EFFECT_IMMUNITY_LABELS).map(([slug, label]) => [label, slug]),
);

class DefenseLines {
  readonly dr = new Map<string, number>();
  readonly resist = new Map<string, number>();
  readonly immune = new Set<string>();
  readonly effects = new Set<string>();

  /** Same-qualifier lines don't stack: the highest applies. */
  raise(lines: Map<string, number>, qualifier: string, amount: number): void {
    lines.set(qualifier, Math.max(amount, lines.get(qualifier) ?? 0));
  }

  build(): Defenses {
    const entries = (lines: Map<string, number>) =>
      [...lines].map(([qualifier, total]) => ({ qualifier, total, components: [] }));
    const flags = (set: Set<string>) =>
      [...set].map((qualifier) => ({ qualifier, components: [] }));
    return {
      dr: entries(this.dr),
      resistances: entries(this.resist),
      immunities: flags(this.immune),
      effectImmunities: flags(this.effects),
    };
  }
}

function addFamiliar(
  lines: DefenseLines,
  doc: CharacterDoc,
  refData: RefData,
  sheet: DerivedSheet,
): void {
  const printed = deriveFamiliarSheet(doc, refData, sheet)?.defenses;
  for (const part of printed?.dr?.split(", ") ?? []) {
    const [, amount, bypass] = /^(\d+)\/(.+)$/.exec(part) ?? [];
    if (amount && bypass) lines.raise(lines.dr, normalizeQualifier(bypass), Number(amount));
  }
  // A printed choice ("cold or electricity 5") matches nothing: the sheet
  // doesn't record which one was picked.
  for (const part of printed?.resist ?? []) {
    const [, energy, amount] = /^(\w+) (\d+)$/.exec(part) ?? [];
    if (energy && amount) lines.raise(lines.resist, energy, Number(amount));
  }
  for (const immunity of printed?.immune ?? []) {
    if (isEnergyDamage(immunity as DamageTypeId)) lines.immune.add(immunity);
    else if (BLEED_IMMUNE_TRAITS.has(immunity)) lines.effects.add("bleed");
  }
}

function addEidolon(lines: DefenseLines, doc: CharacterDoc, refData: RefData): void {
  const own = deriveEidolonSheet(doc, refData)?.defenses;
  for (const { amount, bypass } of own?.dr ?? []) {
    lines.raise(lines.dr, normalizeQualifier(bypass), amount);
  }
  for (const { energy, amount } of own?.resistances ?? []) {
    lines.raise(lines.resist, energy, amount);
  }
  for (const type of own?.damageImmunities ?? []) lines.immune.add(type);
  // An eidolon's sheet carries the labels it prints, not the slugs behind them.
  for (const label of own?.effectImmunities ?? []) {
    lines.effects.add(IMMUNITY_SLUGS.get(label) ?? label);
  }
}

/** `sheet` is the master's: a familiar's stat block derives from it. */
export function creatureDefenses(
  doc: CharacterDoc,
  refData: RefData,
  sheet: DerivedSheet,
  key: CreatureBuildKey,
): Defenses {
  const lines = new DefenseLines();
  if (key === "familiar") addFamiliar(lines, doc, refData, sheet);
  if (key === "eidolon") addEidolon(lines, doc, refData);

  const shared = new Set(doc.live[key]?.sharedBuffIds ?? []);
  const buffs = doc.live.activeBuffs.filter((b) => shared.has(b.instanceId) && isBuffLive(b));
  if (buffs.length > 0) {
    const rollData = buildRollData(doc, refData, sheet.abilities, sheet.speeds);
    for (const buff of buffs) {
      for (const change of buff.changes) {
        if (!change.target.startsWith("eres.")) continue;
        const amount = evaluateBuffChange(change, buff, rollData) ?? 0;
        if (amount > 0) {
          lines.raise(lines.resist, normalizeQualifier(change.target.slice(5)), amount);
        }
      }
    }
  }
  return lines.build();
}
