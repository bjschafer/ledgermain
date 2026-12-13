/**
 * Everything the prepared-caster views derive from the document: slot tables,
 * the spells the caster may prepare, and one {@link PreparedRow} per prepared
 * instance. The Cast and Prepare views both read this, so they cannot disagree
 * about a slot's capacity or which copy sits at which level.
 */

import { useCallback, useMemo, useState } from "react";

import {
  casterLevelForClass,
  classFeatureLevel,
  deriveResourcePools,
  effectiveCasterClassLevel,
  type DerivedResourcePool,
  type MetamagicDef,
} from "@pf1/engine";
import type { CharacterDoc, DerivedSheet, RefData } from "@pf1/schema";

import {
  domainSecretDefsFor,
  domainSecretWaivers,
  freeMetamagicPlan,
  freeMetamagicSources,
  grantedMetamagicSlugs,
  paidMetamagicSlotIncrease,
  type FreeMetamagicSource,
} from "../../../model/freeMetamagic.js";
import {
  metamagicDiscountFor,
  metamagicDiscountSources,
  ownedMetamagic,
} from "../../../model/metamagic.js";
import {
  classSpellsByLevel,
  oppositionCost,
  preparedSpells,
  shamanSpiritMagicSlotStatus,
  spellLevelMap,
} from "../../../model/preparedSpells.js";
import {
  castingDeltasFor,
  grantedCantrips,
  knownSpellsFor,
  shamanSpiritSpellsKnown,
  spellSlotsByLevel,
  storedClassTag,
  type CasterModel,
  type SpellSlotLevel,
} from "../../../model/spellcasting.js";
import { spellKeyId, variantKeyOf } from "../../../model/spellRows.js";
import type { PreparedRow } from "./rowControls.js";

export interface SpellChoice {
  id: string;
  name: string;
}

export interface PreparedCaster {
  /** Stored class tag: undefined for the primary caster class, else the tag. */
  classTag: string | undefined;
  /** Class-feature level (aligned-class prestige levels advance it; casting advancement does not). */
  classLevel: number;
  /** Advancement-aware level, which the slot tables read. */
  effectiveClassLevel: number;
  casterLevel: number;
  abilityMod: number;
  abilityLabel: string;
  slots: SpellSlotLevel[];
  owned: MetamagicDef[];
  /** The highest slot level the caster can fill; metamagic cannot push a spell past it. */
  maxSlotLevel: number;
  grantedSlugs: ReadonlyMap<string, FreeMetamagicSource>;
  pools: DerivedResourcePool[];
  /** Whether a free-metamagic source is armed for a spell ({@link spellKeyId}), whatever metamagic its copies carry. */
  isArmed: (spellKey: string, sourceId: string) => boolean;
  toggleArmed: (spellKey: string, sourceId: string) => void;
  cantripList: SpellChoice[];
  /** What the caster may prepare, by spell level. */
  knownByLevel: Map<number, SpellChoice[]>;
  /** Normal-slot prepared instances by the slot level they occupy, sorted by name. */
  rowsByLevel: Map<number, PreparedRow[]>;
  preparedCountBySpell: Map<string, number>;
  /** Every prepared instance of this class, domain and school slots included. */
  totalPrepared: number;
  anyExpended: boolean;
  isShaman: boolean;
  anySpiritMagicUsed: boolean;
}

export function usePreparedCaster({
  doc,
  sheet,
  refData,
  casterTag,
  model,
}: {
  doc: CharacterDoc;
  sheet: DerivedSheet;
  refData: RefData;
  casterTag: string;
  model: CasterModel;
}): PreparedCaster {
  const classTag = storedClassTag(doc, refData, casterTag);

  const levelMap = useMemo(() => spellLevelMap(refData, casterTag), [refData, casterTag]);
  const classLevel = classFeatureLevel(doc, casterTag);
  const effectiveClassLevel = effectiveCasterClassLevel(doc, refData, casterTag);
  const casterLevel = casterLevelForClass(casterTag, effectiveClassLevel);
  const abilityMod = sheet.abilities[model.ability].mod;
  const abilityLabel = model.ability.toUpperCase();
  const earlyBonusSpells = doc.build.settings?.earlyBonusSpells;
  const slotDeltas = castingDeltasFor(sheet.castingAdjustments, casterTag, "slots");
  const slots = spellSlotsByLevel(
    model,
    effectiveClassLevel,
    abilityMod,
    earlyBonusSpells,
    slotDeltas,
  );

  const owned = useMemo(() => ownedMetamagic(doc, refData), [doc, refData]);
  const maxSlotLevel = slots.length > 0 ? slots[slots.length - 1]!.level : 0;
  const discountSources = useMemo(
    () => metamagicDiscountSources(doc, refData, casterTag),
    [doc, refData, casterTag],
  );
  // Resource-spend free metamagic (universalist Metamagic Mastery here). Arming
  // is transient, never part of the stored preparation: the ability applies at
  // CAST time, so an armed variant stays bucketed at its base level and the
  // pool is spent on the Cast click. Armed per variant, so identical copies
  // always share one slot level and stay one group.
  const pools = useMemo(
    () => deriveResourcePools(doc, refData, sheet.abilities, sheet.abilityDCs),
    [doc, refData, sheet.abilities, sheet.abilityDCs],
  );
  const freeSources = useMemo(
    () => freeMetamagicSources(doc, refData, casterTag, pools),
    [doc, refData, casterTag, pools],
  );
  const grantedSlugs = useMemo(() => grantedMetamagicSlugs(freeSources), [freeSources]);
  const permanentWaivers = useMemo(() => domainSecretWaivers(doc), [doc]);
  const [armed, setArmed] = useState<Record<string, boolean>>({});
  const isArmed = useCallback(
    (spellKey: string, sourceId: string) => armed[`${spellKey}:${sourceId}`] === true,
    [armed],
  );
  const toggleArmed = useCallback((spellKey: string, sourceId: string) => {
    const key = `${spellKey}:${sourceId}`;
    setArmed((prev) => ({ ...prev, [key]: prev[key] !== true }));
  }, []);

  const cantripList = useMemo(
    () => (model.grantsAllCantrips ? grantedCantrips(refData, casterTag) : []),
    [model, refData, casterTag],
  );

  const known = useMemo(() => knownSpellsFor(doc, refData, casterTag), [doc, refData, casterTag]);

  // Casters with no curated "known" list (cleric) prepare directly from the
  // full class spell list; everyone else prepares from their known list.
  const knownByLevel = useMemo(() => {
    // Archetype fixed bonus spells known: preparable like the shaman spirit
    // magic merge below, appended to whichever base list this caster prepares
    // from, deduped by spell id.
    const bonusKnown = (sheet.bonusKnownSpells?.spells ?? []).filter(
      (sp) => sp.classTag === casterTag && sp.spellId !== undefined,
    );
    const appendBonus = (map: Map<number, SpellChoice[]>): typeof map => {
      if (bonusKnown.length === 0) return map;
      const present = new Set([...map.values()].flat().map((e) => e.id));
      for (const sp of bonusKnown) {
        if (present.has(sp.spellId!)) continue;
        (map.get(sp.level) ?? map.set(sp.level, []).get(sp.level)!).push({
          id: sp.spellId!,
          name: sp.name,
        });
      }
      for (const arr of map.values()) arr.sort((a, b) => a.name.localeCompare(b.name));
      return map;
    };
    if (model.preparesFromClassList) {
      const base = classSpellsByLevel(refData, casterTag, {
        excludeCantrips: model.grantsAllCantrips,
      });
      const merged = new Map<number, SpellChoice[]>();
      for (const [lvl, arr] of base) merged.set(lvl, [...arr]);
      // Shaman spirit magic bonus spells: merge in any that aren't already on
      // the base shaman list, so the chosen spirit's list is preparable here.
      if (casterTag === "shaman") {
        const present = new Set([...merged.values()].flat().map((e) => e.id));
        for (const sp of shamanSpiritSpellsKnown(refData, doc.build.shamanSpirit, classLevel)) {
          if (present.has(sp.id)) continue;
          (merged.get(sp.level) ?? merged.set(sp.level, []).get(sp.level)!).push({
            id: sp.id,
            name: sp.name,
          });
        }
        for (const arr of merged.values()) arr.sort((a, b) => a.name.localeCompare(b.name));
      }
      return appendBonus(merged);
    }
    const map = new Map<number, SpellChoice[]>();
    for (const id of known) {
      const lvl = levelMap.get(id);
      const sp = refData.spells[id];
      if (lvl === undefined || !sp) continue;
      (map.get(lvl) ?? map.set(lvl, []).get(lvl)!).push({ id, name: sp.name });
    }
    for (const arr of map.values()) arr.sort((a, b) => a.name.localeCompare(b.name));
    return appendBonus(map);
  }, [
    model,
    refData,
    casterTag,
    known,
    levelMap,
    doc.build.shamanSpirit,
    classLevel,
    sheet.bonusKnownSpells,
  ]);

  // Only this class's prepared instances (another caster class of a multiclass
  // character is bucketed by its own view), kept with their ORIGINAL array
  // index: `removePreparedAt`/`setExpendedAt` index into the full
  // `live.spells.prepared`, not this filtered view.
  const allPrepared = preparedSpells(doc);
  const rowsByLevel = new Map<number, PreparedRow[]>();
  const preparedCountBySpell = new Map<string, number>();
  let totalPrepared = 0;
  let anyExpended = false;
  allPrepared.forEach((p, index) => {
    if ((p.classTag ?? undefined) !== classTag) return;
    totalPrepared++;
    if (p.expended) anyExpended = true;
    // Domain and school slots are bucketed and rendered by their own sections,
    // which keeps the class slots' capacity check honest.
    const kind = p.kind ?? "normal";
    if (kind === "domain" || kind === "school") return;
    const baseLevel = levelMap.get(p.spellId);
    if (baseLevel === undefined) return;
    preparedCountBySpell.set(p.spellId, (preparedCountBySpell.get(p.spellId) ?? 0) + 1);
    const spellData = refData.spells[p.spellId];
    // Metamagic: a modified spell occupies, and is bucketed under, a higher
    // slot (base + sum of slot increases, less any always-on discount for this
    // spell): an Empowered Fireball (base 3rd) lands in the level-5 bucket and
    // counts against its capacity, level 4 with Magical Lineage. An engaged
    // free application keeps the row at its base level: the spell is prepared
    // plain and modified as it is cast.
    const discount = metamagicDiscountFor(discountSources, p.spellId);
    const spellKey = spellKeyId(
      variantKeyOf({
        spellId: p.spellId,
        kind,
        classTag: p.classTag,
        metamagic: p.metamagic ?? [],
      }),
    );
    const freePlan = freeMetamagicPlan({
      doc,
      sources: freeSources,
      baseLevel,
      applied: p.metamagic ?? [],
      maxSlotLevel,
      armedIds: new Set(freeSources.filter((s) => isArmed(spellKey, s.id)).map((s) => s.id)),
      permanentlyWaived: permanentWaivers.get(p.spellId),
    });
    const slotLevel = baseLevel + paidMetamagicSlotIncrease(p.metamagic, discount.amount, freePlan);
    const row: PreparedRow = {
      index,
      spellId: p.spellId,
      name: spellData?.name ?? p.spellId,
      expended: p.expended,
      cost: spellData ? oppositionCost(spellData, doc, refData) : 1,
      slotLevel,
      kind,
      ...(p.classTag ? { classTag: p.classTag } : {}),
      baseLevel,
      metamagic: p.metamagic ?? [],
      discount,
      freePlan,
      permanentDefs: domainSecretDefsFor(doc, p.spellId),
    };
    (rowsByLevel.get(slotLevel) ?? rowsByLevel.set(slotLevel, []).get(slotLevel)!).push(row);
  });
  for (const arr of rowsByLevel.values()) arr.sort((a, b) => a.name.localeCompare(b.name));

  // Shaman Spirit Magic (ACG): a separate bonus spontaneous-slot pool, so its
  // own usage also enables this class's "Refresh slots" and is reset with the
  // ordinary prepared loadout.
  const isShaman = casterTag === "shaman";
  const anySpiritMagicUsed =
    isShaman && shamanSpiritMagicSlotStatus(doc, effectiveClassLevel).some((s) => s.used > 0);

  return {
    classTag,
    classLevel,
    effectiveClassLevel,
    casterLevel,
    abilityMod,
    abilityLabel,
    slots,
    owned,
    maxSlotLevel,
    grantedSlugs,
    pools,
    isArmed,
    toggleArmed,
    cantripList,
    knownByLevel,
    rowsByLevel,
    preparedCountBySpell,
    totalPrepared,
    anyExpended,
    isShaman,
    anySpiritMagicUsed,
  };
}
