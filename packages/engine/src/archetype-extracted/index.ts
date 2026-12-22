/**
 * Aggregator for the batch-extraction pipeline: composes every per-class
 * effects table in this directory into the single flat one
 * `archetype-effects-resolve.ts` reads. `classification.ts` does the same for
 * the audit verdicts, apart so that they stay out of the app bundles.
 *
 * Per-class file convention (read this before adding a class): each class gets
 * its own `./<class-tag>.ts` file exporting two `Readonly<Record<string,...>>`
 * consts, both keyed by the archetype feature's own `RefEntity.id`
 * (`"<classTag>:<archetypeSlug>:<featureSlug>:<level>"`):
 *
 *   - `<CLASS>_ARCHETYPE_EFFECTS_EXTRACTED` — machine-extracted `Change`-shaped
 *     effects (`ExtractedArchetypeFeatureEffect`, from `./types.js`).
 *   - `<CLASS>_ARCHETYPE_FEATURE_CLASSIFICATION` — the full per-feature
 *     classification (`ArchetypeFeatureClassificationEntry`, from
 *     `./types.js`), covering
 *     EVERY feature of EVERY vendored archetype for that class, not just the
 *     ones that got an entry in the effects table.
 *
 * A class file never imports another class's file, and never needs to touch
 * `./types.js` (shared types + the `c` Change-builder helper already live
 * there). Adding a class means: one new `./<class-tag>.ts` file, plus one new
 * import + one new object-spread line here and in `classification.ts` — no
 * other file in the pipeline changes. Key collisions across classes can't
 * happen because every key is prefixed with its own class tag.
 */

import { BARD_ARCHETYPE_EFFECTS_EXTRACTED } from "./bard.js";
import { ARCANIST_ARCHETYPE_EFFECTS_EXTRACTED } from "./arcanist.js";
import { DRUID_ARCHETYPE_EFFECTS_EXTRACTED } from "./druid.js";
import { BARBARIAN_ARCHETYPE_EFFECTS_EXTRACTED } from "./barbarian.js";
import { FIGHTER_ARCHETYPE_EFFECTS_EXTRACTED } from "./fighter.js";
import { MAGUS_ARCHETYPE_EFFECTS_EXTRACTED } from "./magus.js";
import { MONK_ARCHETYPE_EFFECTS_EXTRACTED } from "./monk.js";
import { ORACLE_ARCHETYPE_EFFECTS_EXTRACTED } from "./oracle.js";
import { PALADIN_ARCHETYPE_EFFECTS_EXTRACTED } from "./paladin.js";
import { RANGER_ARCHETYPE_EFFECTS_EXTRACTED } from "./ranger.js";
import { ROGUE_ARCHETYPE_EFFECTS_EXTRACTED } from "./rogue.js";
import { SORCERER_ARCHETYPE_EFFECTS_EXTRACTED } from "./sorcerer.js";
import { WIZARD_ARCHETYPE_EFFECTS_EXTRACTED } from "./wizard.js";
import { WITCH_ARCHETYPE_EFFECTS_EXTRACTED } from "./witch.js";
import { ALCHEMIST_ARCHETYPE_EFFECTS_EXTRACTED } from "./alchemist.js";
import { BARBARIAN_UNCHAINED_ARCHETYPE_EFFECTS_EXTRACTED } from "./barbarianUnchained.js";
import { CAVALIER_ARCHETYPE_EFFECTS_EXTRACTED } from "./cavalier.js";
import { CLERIC_ARCHETYPE_EFFECTS_EXTRACTED } from "./cleric.js";
import { INQUISITOR_ARCHETYPE_EFFECTS_EXTRACTED } from "./inquisitor.js";
import { INVESTIGATOR_ARCHETYPE_EFFECTS_EXTRACTED } from "./investigator.js";
import { ROGUE_UNCHAINED_ARCHETYPE_EFFECTS_EXTRACTED } from "./rogueUnchained.js";
import { SLAYER_ARCHETYPE_EFFECTS_EXTRACTED } from "./slayer.js";
import { SPIRITUALIST_ARCHETYPE_EFFECTS_EXTRACTED } from "./spiritualist.js";
import { VIGILANTE_ARCHETYPE_EFFECTS_EXTRACTED } from "./vigilante.js";
import { GUNSLINGER_ARCHETYPE_EFFECTS_EXTRACTED } from "./gunslinger.js";
import { HUNTER_ARCHETYPE_EFFECTS_EXTRACTED } from "./hunter.js";
import { KINETICIST_ARCHETYPE_EFFECTS_EXTRACTED } from "./kineticist.js";
import { MEDIUM_ARCHETYPE_EFFECTS_EXTRACTED } from "./medium.js";
import { MESMERIST_ARCHETYPE_EFFECTS_EXTRACTED } from "./mesmerist.js";
import { MONK_UNCHAINED_ARCHETYPE_EFFECTS_EXTRACTED } from "./monkUnchained.js";
import { OCCULTIST_ARCHETYPE_EFFECTS_EXTRACTED } from "./occultist.js";
import { SKALD_ARCHETYPE_EFFECTS_EXTRACTED } from "./skald.js";
import { SUMMONER_ARCHETYPE_EFFECTS_EXTRACTED } from "./summoner.js";
import { WARPRIEST_ARCHETYPE_EFFECTS_EXTRACTED } from "./warpriest.js";
import { ANTIPALADIN_ARCHETYPE_EFFECTS_EXTRACTED } from "./antipaladin.js";
import { BLOODRAGER_ARCHETYPE_EFFECTS_EXTRACTED } from "./bloodrager.js";
import { BRAWLER_ARCHETYPE_EFFECTS_EXTRACTED } from "./brawler.js";
import { NINJA_ARCHETYPE_EFFECTS_EXTRACTED } from "./ninja.js";
import { PSYCHIC_ARCHETYPE_EFFECTS_EXTRACTED } from "./psychic.js";
import { SAMURAI_ARCHETYPE_EFFECTS_EXTRACTED } from "./samurai.js";
import { SHAMAN_ARCHETYPE_EFFECTS_EXTRACTED } from "./shaman.js";
import { SHIFTER_ARCHETYPE_EFFECTS_EXTRACTED } from "./shifter.js";
import { SUMMONER_UNCHAINED_ARCHETYPE_EFFECTS_EXTRACTED } from "./summonerUnchained.js";
import { SWASHBUCKLER_ARCHETYPE_EFFECTS_EXTRACTED } from "./swashbuckler.js";
import type { ExtractedArchetypeFeatureEffect } from "./types.js";

export const ARCHETYPE_FEATURE_EFFECTS_EXTRACTED: Readonly<
  Record<string, ExtractedArchetypeFeatureEffect>
> = {
  ...ARCANIST_ARCHETYPE_EFFECTS_EXTRACTED,
  ...BARBARIAN_ARCHETYPE_EFFECTS_EXTRACTED,
  ...BARD_ARCHETYPE_EFFECTS_EXTRACTED,
  ...DRUID_ARCHETYPE_EFFECTS_EXTRACTED,
  ...FIGHTER_ARCHETYPE_EFFECTS_EXTRACTED,
  ...MAGUS_ARCHETYPE_EFFECTS_EXTRACTED,
  ...MONK_ARCHETYPE_EFFECTS_EXTRACTED,
  ...ORACLE_ARCHETYPE_EFFECTS_EXTRACTED,
  ...PALADIN_ARCHETYPE_EFFECTS_EXTRACTED,
  ...RANGER_ARCHETYPE_EFFECTS_EXTRACTED,
  ...ROGUE_ARCHETYPE_EFFECTS_EXTRACTED,
  ...SORCERER_ARCHETYPE_EFFECTS_EXTRACTED,
  ...WITCH_ARCHETYPE_EFFECTS_EXTRACTED,
  ...WIZARD_ARCHETYPE_EFFECTS_EXTRACTED,
  ...ALCHEMIST_ARCHETYPE_EFFECTS_EXTRACTED,
  ...BARBARIAN_UNCHAINED_ARCHETYPE_EFFECTS_EXTRACTED,
  ...CAVALIER_ARCHETYPE_EFFECTS_EXTRACTED,
  ...CLERIC_ARCHETYPE_EFFECTS_EXTRACTED,
  ...INQUISITOR_ARCHETYPE_EFFECTS_EXTRACTED,
  ...INVESTIGATOR_ARCHETYPE_EFFECTS_EXTRACTED,
  ...ROGUE_UNCHAINED_ARCHETYPE_EFFECTS_EXTRACTED,
  ...SLAYER_ARCHETYPE_EFFECTS_EXTRACTED,
  ...SPIRITUALIST_ARCHETYPE_EFFECTS_EXTRACTED,
  ...VIGILANTE_ARCHETYPE_EFFECTS_EXTRACTED,
  ...GUNSLINGER_ARCHETYPE_EFFECTS_EXTRACTED,
  ...HUNTER_ARCHETYPE_EFFECTS_EXTRACTED,
  ...KINETICIST_ARCHETYPE_EFFECTS_EXTRACTED,
  ...MEDIUM_ARCHETYPE_EFFECTS_EXTRACTED,
  ...MESMERIST_ARCHETYPE_EFFECTS_EXTRACTED,
  ...MONK_UNCHAINED_ARCHETYPE_EFFECTS_EXTRACTED,
  ...OCCULTIST_ARCHETYPE_EFFECTS_EXTRACTED,
  ...SKALD_ARCHETYPE_EFFECTS_EXTRACTED,
  ...SUMMONER_ARCHETYPE_EFFECTS_EXTRACTED,
  ...WARPRIEST_ARCHETYPE_EFFECTS_EXTRACTED,
  ...ANTIPALADIN_ARCHETYPE_EFFECTS_EXTRACTED,
  ...BLOODRAGER_ARCHETYPE_EFFECTS_EXTRACTED,
  ...BRAWLER_ARCHETYPE_EFFECTS_EXTRACTED,
  ...NINJA_ARCHETYPE_EFFECTS_EXTRACTED,
  ...PSYCHIC_ARCHETYPE_EFFECTS_EXTRACTED,
  ...SAMURAI_ARCHETYPE_EFFECTS_EXTRACTED,
  ...SHAMAN_ARCHETYPE_EFFECTS_EXTRACTED,
  ...SHIFTER_ARCHETYPE_EFFECTS_EXTRACTED,
  ...SUMMONER_UNCHAINED_ARCHETYPE_EFFECTS_EXTRACTED,
  ...SWASHBUCKLER_ARCHETYPE_EFFECTS_EXTRACTED,
};

export {
  type ExtractionConfidence,
  type ExtractedArchetypeFeatureEffect,
  type ArchetypeFeatureClassificationBucket,
  type ArchetypeFeatureClassificationEntry,
} from "./types.js";
// Re-exported for callers that want a specific class's slice directly (e.g.
// fixture tests spot-checking one class) without importing the aggregator's
// merged table.
export { BARD_ARCHETYPE_EFFECTS_EXTRACTED, BARD_ARCHETYPE_FEATURE_CLASSIFICATION } from "./bard.js";
export {
  ARCANIST_ARCHETYPE_EFFECTS_EXTRACTED,
  ARCANIST_ARCHETYPE_FEATURE_CLASSIFICATION,
} from "./arcanist.js";
export {
  DRUID_ARCHETYPE_EFFECTS_EXTRACTED,
  DRUID_ARCHETYPE_FEATURE_CLASSIFICATION,
} from "./druid.js";
export {
  FIGHTER_ARCHETYPE_EFFECTS_EXTRACTED,
  FIGHTER_ARCHETYPE_FEATURE_CLASSIFICATION,
} from "./fighter.js";
export { MONK_ARCHETYPE_EFFECTS_EXTRACTED, MONK_ARCHETYPE_FEATURE_CLASSIFICATION } from "./monk.js";
export {
  ORACLE_ARCHETYPE_EFFECTS_EXTRACTED,
  ORACLE_ARCHETYPE_FEATURE_CLASSIFICATION,
} from "./oracle.js";
export {
  PALADIN_ARCHETYPE_EFFECTS_EXTRACTED,
  PALADIN_ARCHETYPE_FEATURE_CLASSIFICATION,
} from "./paladin.js";
export {
  RANGER_ARCHETYPE_EFFECTS_EXTRACTED,
  RANGER_ARCHETYPE_FEATURE_CLASSIFICATION,
} from "./ranger.js";
export {
  ROGUE_ARCHETYPE_EFFECTS_EXTRACTED,
  ROGUE_ARCHETYPE_FEATURE_CLASSIFICATION,
} from "./rogue.js";
export {
  SORCERER_ARCHETYPE_EFFECTS_EXTRACTED,
  SORCERER_ARCHETYPE_FEATURE_CLASSIFICATION,
} from "./sorcerer.js";
export {
  BARBARIAN_ARCHETYPE_EFFECTS_EXTRACTED,
  BARBARIAN_ARCHETYPE_FEATURE_CLASSIFICATION,
} from "./barbarian.js";
export {
  MAGUS_ARCHETYPE_EFFECTS_EXTRACTED,
  MAGUS_ARCHETYPE_FEATURE_CLASSIFICATION,
} from "./magus.js";
export {
  WIZARD_ARCHETYPE_EFFECTS_EXTRACTED,
  WIZARD_ARCHETYPE_FEATURE_CLASSIFICATION,
} from "./wizard.js";
