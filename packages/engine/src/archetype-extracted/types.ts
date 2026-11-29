/**
 * Shared types + a tiny `Change`-building helper for the per-class
 * extracted-effects / classification files in this directory (pipeline).
 * Kept separate from any single class's file so adding a new
 * class never has to touch this file — only `index.ts` (the aggregator) needs
 * a line per new class. See `index.ts`'s doc comment for the full per-class
 * file convention.
 */

import type { Change } from "@pf1/schema";

import type { ArchetypeFeatureEffect } from "../archetype-effects.js";
import { WEAPON_TRAINING_BONUS_TYPE } from "../weapon-groups.js";

export type ExtractionConfidence = "high" | "medium" | "low";

export interface ExtractedArchetypeFeatureEffect extends ArchetypeFeatureEffect {
  /** How confident the extraction is in this entry — see each class file's rubric. */
  confidence: ExtractionConfidence;
  /** The exact source sentence(s) the number(s) were extracted from. */
  provenance: string;
}

export type ArchetypeFeatureClassificationBucket =
  | "numeric"
  | "situational"
  | "subsystem"
  | "blocked";

export interface ArchetypeFeatureClassificationEntry {
  archetypeId: string;
  name: string;
  level: number;
  bucket: ArchetypeFeatureClassificationBucket;
  /** Why this feature landed in this bucket — see each class file's rubric. */
  note: string;
}

/** Small helper for building an inline `Change` literal in a per-class extracted table. */
export const c = (formula: string, target: string, type = "untyped"): Change => ({
  formula,
  target,
  type,
});

/**
 * A weapon training bonus on one weapon group: attack and damage with it,
 * combat maneuvers made with it, and CMD against disarm or sunder of it (CRB
 * p. 56). `damageFormula` is for an archetype whose damage figure grows
 * faster than its attack one; maneuvers follow the attack figure.
 */
export const weaponTraining = (
  formula: string,
  group: string,
  damageFormula = formula,
): Change[] => [
  c(formula, `attack.weapon.${group}`, WEAPON_TRAINING_BONUS_TYPE),
  c(damageFormula, `damage.weapon.${group}`, WEAPON_TRAINING_BONUS_TYPE),
  c(formula, `cmb.weapon.${group}`, WEAPON_TRAINING_BONUS_TYPE),
  c(formula, `cmd.weapon.${group}`, WEAPON_TRAINING_BONUS_TYPE),
];
