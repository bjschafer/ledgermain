/**
 * The summon helper's worksheet: the row's forced template, the picked one,
 * summon feats, alignment-list riders, and marked conditions, composed in the
 * order they must apply. Shared by the helper's creature panel and the printed
 * card so both show the same statblock from the same URL parameters.
 */

import type { Monster } from "@pf1/schema";

import { attackEvolutionsAllowed, evolutionBySlug, type Evolution } from "../evolutions.js";
import {
  SUMMON_ALT_LISTS,
  SUMMON_LISTS,
  type SummonAltList,
  type SummonListEntry,
  type SummonSpell,
} from "../summonLists.js";
import { applyAdjustments } from "./apply.js";
import { conditionAdjustments } from "./conditions.js";
import {
  AUGMENT_SUMMONING,
  COUNTERPOISED_KEY,
  MOONLIGHT_SUMMONS,
  STARLIGHT_SUMMONS,
  statblockTemplate,
  SUMMON_GOOD_DIEHARD,
  SUMMON_NEUTRAL_WILL,
  SUMMON_TEMPLATE_KEYS,
  templateIneligibility,
  VERSATILE_SM_TEMPLATE_KEYS,
  VERSATILE_SNA_TEMPLATE_KEYS,
} from "./templates.js";
import type { AdjustNote, AdjustResult, StatblockAdjustment } from "./types.js";

export const AUGMENT_SUMMONING_SLUG = AUGMENT_SUMMONING.key;

/**
 * Versatile Summon Monster (Monster Summoner's Handbook pg. 18): swap the
 * alignment template for an elemental-plane one.
 */
export const VERSATILE_SM_SLUG = "versatile-summon-monster";

/**
 * Versatile Summon Nature's Ally (Monster Summoner's Handbook pg. 18):
 * "When you summon one or more animals, humanoids, or vermin using a summon
 * nature's ally spell ..., instead of granting them the benefit from Augment
 * Summoning, you can instead apply one of the following templates to them:
 * aerial, aqueous, chthonic, fiery, or primordial." Slug matches the sheet's
 * featNameSlug of the feat name (the apostrophe becomes "-s-").
 */
export const VERSATILE_SNA_SLUG = "versatile-summon-nature-s-ally";
const VERSATILE_SNA_TYPES = new Set(["animal", "humanoid", "vermin"]);

/**
 * Evolved Summoned Monster (Advanced Class Guide pg. 146): "Each time you
 * cast a summon monster spell, you can select a 1-point evolution other than
 * pounce or reach from those available to a summoner's eidolon. ... If you
 * summon more than one creature with a single spell, only one creature gains
 * this evolution." Taken more than once, more picks. Note-tier: see
 * model/evolutions.ts.
 */
export const EVOLVED_SLUG = "evolved-summoned-monster";

export interface SummonEntryMatch {
  entry: SummonListEntry;
  /** Which table the row came from: the standard one, or an unlocked alignment list. */
  list: "standard" | SummonAltList;
}

/**
 * Search every list from level 1 up to the chosen level for the row (or
 * variant) matching this id. Unlocked alignment lists are searched first: a
 * creature printed on both (lantern archon, say) is taken from the feat's
 * list, since that is what earns it the feat's rider.
 */
export function findSummonEntry(
  spell: SummonSpell,
  uptoLevel: number,
  creatureId: string,
  altLists: readonly SummonAltList[],
): SummonEntryMatch | undefined {
  for (const key of altLists) {
    for (let lvl = 1; lvl <= uptoLevel; lvl++) {
      for (const entry of SUMMON_ALT_LISTS[key].levels[lvl] ?? []) {
        if (entry.monsterId === creatureId) return { entry, list: key };
      }
    }
  }
  for (let lvl = 1; lvl <= uptoLevel; lvl++) {
    for (const entry of SUMMON_LISTS[spell][lvl] ?? []) {
      if (entry.monsterId === creatureId) return { entry, list: "standard" };
      if (entry.variants?.some((v) => v.monsterId === creatureId)) {
        return { entry, list: "standard" };
      }
    }
  }
  return undefined;
}

export interface SummonWorksheetInput {
  spell: SummonSpell;
  /** The level of the spell being cast; the row may come from a lower list. */
  uptoLevel: number;
  creatureId: string;
  monster: Monster;
  feats: ReadonlySet<string>;
  altLists: readonly SummonAltList[];
  templateKey: string | undefined;
  evo: readonly string[];
  conditions: readonly string[];
}

export interface SummonWorksheet {
  found: SummonEntryMatch | undefined;
  /** The row's own template ("Celestial dog"), applied, not picked. */
  forcedTemplate: StatblockAdjustment | undefined;
  templateOptions: StatblockAdjustment[];
  disabledTemplates: Map<string, string>;
  pickedTemplate: StatblockAdjustment | undefined;
  /** Versatile Summon Nature's Ally's template replaced the Augment Summoning benefit. */
  versatileSnaSwap: boolean;
  adjustments: StatblockAdjustment[];
  evolutions: Evolution[];
  attacksAllowed: boolean;
  /** Evolution and list caveats, alongside the applied adjustments' own notes. */
  notes: AdjustNote[];
  appliedLabels: string[];
  result: AdjustResult;
}

export function summonWorksheet(input: SummonWorksheetInput): SummonWorksheet {
  const { spell, uptoLevel, creatureId, monster, feats, altLists, templateKey, evo, conditions } =
    input;

  const augmentOn = feats.has(AUGMENT_SUMMONING_SLUG);
  const neutralOn = altLists.includes("neutral");
  const versatileSmOn = spell === "sm" && feats.has(VERSATILE_SM_SLUG);
  const versatileSnaOn = spell === "sna" && feats.has(VERSATILE_SNA_SLUG);
  const evolvedOn = spell === "sm" && feats.has(EVOLVED_SLUG);

  const found = findSummonEntry(spell, uptoLevel, creatureId, altLists);
  const entry = found?.entry;
  const forcedTemplate = entry?.template ? statblockTemplate(entry.template) : undefined;

  // Which templates this row may pick from, gated by each template's own rules.
  const keys: string[] = [];
  if (entry?.templated) {
    keys.push(...SUMMON_TEMPLATE_KEYS);
    if (spell === "sm" && neutralOn) keys.push(COUNTERPOISED_KEY);
    if (versatileSmOn) keys.push(...VERSATILE_SM_TEMPLATE_KEYS);
  }
  if (versatileSnaOn && VERSATILE_SNA_TYPES.has((monster.creatureType ?? "").toLowerCase())) {
    keys.push(...VERSATILE_SNA_TEMPLATE_KEYS);
  }
  const templateOptions = keys
    .map((key) => statblockTemplate(key))
    .filter((option): option is StatblockAdjustment => option !== undefined);

  const disabledTemplates = new Map<string, string>();
  for (const option of templateOptions) {
    const why = templateIneligibility(option.key, monster);
    if (why) disabledTemplates.set(option.key, why);
  }

  const pickedTemplate =
    templateKey && !disabledTemplates.has(templateKey)
      ? templateOptions.find((option) => option.key === templateKey)
      : undefined;

  const versatileSnaSwap = versatileSnaOn && pickedTemplate !== undefined;

  const adjustments: StatblockAdjustment[] = [];
  if (forcedTemplate) adjustments.push(forcedTemplate);
  if (pickedTemplate) adjustments.push(pickedTemplate);
  if (augmentOn && !versatileSnaSwap) adjustments.push(AUGMENT_SUMMONING);
  if (found?.list === "good") adjustments.push(SUMMON_GOOD_DIEHARD);
  if (found?.list === "neutral" || pickedTemplate?.key === COUNTERPOISED_KEY) {
    adjustments.push(SUMMON_NEUTRAL_WILL);
  }
  if (spell === "sna") {
    if (feats.has(MOONLIGHT_SUMMONS.key)) adjustments.push(MOONLIGHT_SUMMONS);
    if (feats.has(STARLIGHT_SUMMONS.key)) adjustments.push(STARLIGHT_SUMMONS);
  }
  adjustments.push(...conditionAdjustments(conditions));

  const evolutions = evolvedOn
    ? evo.map((slug) => evolutionBySlug(slug)).filter((e): e is Evolution => e !== undefined)
    : [];
  const attacksAllowed = attackEvolutionsAllowed(monster.size);

  const notes: AdjustNote[] = [];
  if (versatileSnaSwap) {
    notes.push({
      severity: "info",
      text: "Versatile Summon Nature's Ally: the template replaces the Augment Summoning benefit, so the +4 Str/Con is not applied.",
    });
  }
  if (found?.list === "evil") {
    notes.push({
      severity: "info",
      text: "Summon Evil Monster: cast as a standard action; the creature cannot act until your next turn but is not flat-footed and may make attacks of opportunity.",
    });
  }
  for (const evolution of evolutions) {
    const parts = [evolution.text];
    if (evolution.requires) parts.push(`Requires ${evolution.requires}.`);
    notes.push({
      severity: evolution.attack && !attacksAllowed ? "manual" : "info",
      text:
        `Evolution (${evolution.name}): ${parts.join(" ")}` +
        (evolution.attack && !attacksAllowed
          ? " Attack evolutions need a Medium or larger creature; this one is smaller."
          : ""),
    });
  }
  if (evolutions.length > 0) {
    notes.push({
      severity: "info",
      text: "When one casting summons several creatures, only one of them gains the evolutions (or they are split between creatures).",
    });
  }

  return {
    found,
    forcedTemplate,
    templateOptions,
    disabledTemplates,
    pickedTemplate,
    versatileSnaSwap,
    adjustments,
    evolutions,
    attacksAllowed,
    notes,
    appliedLabels: [
      ...adjustments.map((adjustment) => adjustment.label),
      ...evolutions.map((evolution) => `Evolution: ${evolution.name}`),
    ],
    result: applyAdjustments(monster, adjustments),
  };
}
