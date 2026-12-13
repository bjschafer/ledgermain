/**
 * Spell-preparation signals for the Build review (`model/buildReview.ts`):
 * how many slots a prepared or hybrid caster has left to fill today, and how
 * much of the current loadout is spent.
 *
 * Mirrors the tracker's Prepared/Hybrid views' own arithmetic (per-level slot
 * capacity from `spellSlotsByLevel`/`preparedCapacityByLevel`, opposition cost
 * 2 for opposition-school spells, metamagic bucketing by slot level with
 * always-on discounts applied) but evaluated against the BASELINE sheet, so a
 * combat buff never moves what the review says about tomorrow's loadout.
 *
 * Cantrips are excluded: at-will spells never consume a per-day slot, and the
 * tracker offers preparing one only as a convenience, never as debt.
 */
import { effectiveCasterClassLevel } from "@pf1/engine";
import type { CharacterDoc, DerivedSheet, RefData } from "@pf1/schema";

import { domainSecretWaivers } from "./freeMetamagic.js";
import {
  metamagicDiscountFor,
  metamagicDiscountSources,
  metamagicSlotIncrease,
} from "./metamagic.js";
import { oppositionCost, preparedSpells, spellLevelMap } from "./preparedSpells.js";
import {
  casterModelFor,
  castingDeltasFor,
  preparedCapacityByLevel,
  primaryCasterClassTag,
  spellSlotsByLevel,
} from "./spellcasting.js";

export interface PrepareStatus {
  /** Display tag of the caster class this status belongs to. */
  classTag: string;
  /** Open capacity across all spell levels (1+; never cantrips). */
  unfilled: number;
  /** Expended prepared instances. */
  spent: number;
  /** Prepared instances never yet expended. */
  never: number;
}

/**
 * Preparation status per prepared or hybrid caster class, in `identity.classes`
 * order. Classes with nothing to prepare (spontaneous, no slots) yield nothing.
 */
export function prepareSlotStatuses(
  doc: CharacterDoc,
  refData: RefData,
  sheet: DerivedSheet,
): PrepareStatus[] {
  const out: PrepareStatus[] = [];
  const primary = primaryCasterClassTag(doc, refData);
  for (const cls of doc.identity.classes) {
    const model = casterModelFor(cls.tag);
    if (!model || (model.preparation !== "prepared" && model.preparation !== "hybrid")) continue;

    const effectiveClassLevel = effectiveCasterClassLevel(doc, refData, cls.tag);
    const abilityMod = sheet.abilities[model.ability].mod;
    const earlyBonusSpells = doc.build.settings?.earlyBonusSpells;
    const slotDeltas = castingDeltasFor(sheet.castingAdjustments, cls.tag, "slots");
    const preparedDeltas = castingDeltasFor(sheet.castingAdjustments, cls.tag, "prepared");

    const capacity = new Map<number, number>();
    if (model.preparation === "prepared") {
      for (const s of spellSlotsByLevel(
        model,
        effectiveClassLevel,
        abilityMod,
        earlyBonusSpells,
        slotDeltas,
      )) {
        if (s.level > 0) capacity.set(s.level, s.total);
      }
    } else {
      for (const c of preparedCapacityByLevel(
        model,
        effectiveClassLevel,
        abilityMod,
        earlyBonusSpells,
        preparedDeltas,
      )) {
        if (c.level > 0) capacity.set(c.level, c.limit);
      }
    }

    // `live.spells.prepared` entries for this class; an absent classTag means
    // the primary caster class (see `storedClassTag`), same filter the views use.
    const stored = cls.tag === primary ? undefined : cls.tag;
    const levelMap = spellLevelMap(refData, cls.tag);
    const discountSources = metamagicDiscountSources(doc, refData, cls.tag);
    const waivers = domainSecretWaivers(doc);

    const used = new Map<number, number>();
    let spent = 0;
    let never = 0;
    for (const p of preparedSpells(doc)) {
      if ((p.classTag ?? undefined) !== stored) continue;
      const kind = p.kind ?? "normal";
      if (kind === "domain" || kind === "school") continue; // own bonus slots, own capacity
      const spell = refData.spells[p.spellId];
      const baseLevel = levelMap.get(p.spellId);
      if (!spell || baseLevel === undefined) continue;
      const cost = oppositionCost(spell, doc, refData);
      const discount = metamagicDiscountFor(discountSources, p.spellId);
      const freeWaived = waivers.get(p.spellId);
      const increase = metamagicSlotIncrease(
        (p.metamagic ?? []).filter((a) => !freeWaived?.has(a.slug)),
        discount.amount,
      );
      if (baseLevel > 0) {
        const slotLevel = baseLevel + increase;
        used.set(slotLevel, (used.get(slotLevel) ?? 0) + cost);
      }
      if (p.expended) spent += 1;
      else never += 1;
    }

    let unfilled = 0;
    for (const [level, total] of capacity) {
      unfilled += Math.max(0, total - (used.get(level) ?? 0));
    }
    if (unfilled > 0 || spent > 0) {
      out.push({ classTag: cls.tag, unfilled, spent, never });
    }
  }
  return out;
}
