/**
 * Pure data massaging for the printable character sheet. Flattens
 * `DerivedSheet` + the pieces of `CharacterDoc` the live tracker already knows
 * how to read (feats, class features, spell slots/known, resource pools) into
 * a single plain-data shape the print view renders. No React here — kept
 * testable the same way every other `model/` module is.
 */
import {
  classByTag,
  deriveResourcePools,
  DAMAGE_CONVERSION_LABELS,
  EFFECT_IMMUNITY_LABELS,
  casterLevelForClass,
  isItemActivationPoolId,
  effectiveCasterClassLevel,
  ALIGNMENT_LABELS,
} from "@pf1/engine";
import type { AbilityId, CharacterDoc, DerivedAbilityDC, DerivedSheet, RefData } from "@pf1/schema";

import { afflictedAbilityDisplay } from "./afflictions.js";
import { abilityTypeSuffix } from "./abilityTypes.js";
import { ABILITY_IDS } from "./doc.js";
import { bypassLine } from "./drBypassDisplay.js";
import { precisionLine } from "./precisionDisplay.js";
import { featInstanceDisplayName, featInstances, grantedFeats } from "./feats.js";
import { blastBurnLabel } from "./kineticistBlastDisplay.js";
import { combinedLanguages } from "./languages.js";
import { ABILITY_ABBR, SAVE_NAMES, signed, signedSequence, skillName } from "./names.js";
import {
  naturalAttackDamageLabel,
  naturalAttackName,
  naturalAttackNoteLine,
  naturalAttackTypeSuffix,
} from "./naturalAttackDisplay.js";
import { preparedSpells, spellLevelMap } from "./preparedSpells.js";
import { remaining as remainingUses } from "./resources.js";
import { senseChipLabel } from "./sensesDisplay.js";
import { spellDCSchoolDeltas, srCheckBonus } from "./spellDCs.js";
import {
  casterClassesOf,
  casterModelFor,
  castingDeltasFor,
  grantedCantrips,
  knownSpellsFor,
  spellSaveDC,
  spellSlotsByLevel,
  storedClassTag,
} from "./spellcasting.js";
import { weaponAttackSubLine, weaponManeuverLine } from "./weaponAttackDisplay.js";

export interface PrintHeader {
  name: string;
  raceName?: string;
  size?: string;
  classLine: string;
  level: number;
  alignment?: string;
  deity?: string;
  gender?: string;
  age?: string;
  heightWeight?: string;
  languages: string[];
}

export interface PrintAbility {
  id: AbilityId;
  abbr: string;
  total: number;
  mod: string;
}

export interface PrintSave {
  label: string;
  total: string;
  /**
   * Situational totals ("+7 vs. spells/SLAs"), already formatted. These are
   * exactly the numbers a printed sheet is worst at carrying in a player's
   * head, so they print under the save rather than being dropped.
   */
  conditionals: string[];
}

export interface PrintAttack {
  name: string;
  attack: string;
  damage: string;
  /** Absent for a natural attack, which the schema doesn't carry a crit multiplier for. */
  crit?: string;
  /**
   * DR qualifiers this weapon overcomes, comma-joined ("cold iron, silver,
   * magic"). Absent when it overcomes none. Printed under the weapon name,
   * where the screen sheet has hoverable chips and paper does not.
   */
  bypass?: string;
  /** Precision riders ("Sneak attack +3d6 (flanking or denied Dex)"); absent when none applies. */
  precision?: string;
  /**
   * Range increment / firearm misfire / capacity / touch-AC band, from
   * `weaponAttackSubLine` — the same string the on-screen sheet's grey
   * sub-line shows, so the two never drift for a weapon. A natural attack
   * reuses this slot for its own granting-def reminders instead.
   */
  sub?: string;
  /**
   * This weapon's flurry-of-blows sequence, for a monk swinging something a
   * flurry may be made with. Its own column value rather than a note: on
   * paper a monk reads the flurry line every round, and it is a different
   * sequence, not an annotation on the normal one.
   */
  flurry?: string;
  /** This weapon's own maneuver totals, from `weaponManeuverLine`. */
  maneuvers?: string;
}

export interface PrintSkill {
  name: string;
  total: string;
  classSkill: boolean;
}

export interface PrintFeat {
  key: string;
  name: string;
  tags: string[];
}

export interface PrintClassFeature {
  /**
   * 0 for an unleveled class-table alteration an archetype grants (a hex
   * chassis row, a patron, a proficiency swap) rather than something gained
   * at a specific level; the print view omits the level suffix for those
   * rather than printing a meaningless "(L0)".
   */
  level: number;
  name: string;
  detail?: string;
  /**
   * Statblock suffix ("(Ex)", "(Su)", "(Sp)") already formatted for printing;
   * absent when the vendored entry carries no `abilityType` (never guessed).
   */
  abilityType?: string;
}

export interface PrintSpellLevel {
  level: number;
  isCantrip: boolean;
  slots: number;
  dc: number;
  spells: { name: string; ready: boolean }[];
}

export interface PrintCaster {
  classTag: string;
  className: string;
  casterLevel: number;
  ability: string;
  preparation: "prepared" | "spontaneous" | "hybrid";
  levels: PrintSpellLevel[];
  /** Bonus on CL checks to overcome SR (Spell Penetration family); absent when zero. */
  srCheckBonus?: number;
  /** Concentration check bonus; absent for extract casters. */
  concentration?: number;
  /**
   * Per-school DC deltas over the printed DC column (which already folds an
   * all-schools bonus in), e.g. `["Evocation +1"]` — Spell Focus family.
   */
  dcNotes?: string[];
}

export interface PrintResource {
  id: string;
  name: string;
  used: number;
  max: number;
  remaining: number;
  detail?: string;
}

export interface PrintDefenseEntry {
  qualifier: string;
  total: number;
  /** DR only: reduces nonlethal damage and nothing else. */
  nonlethalOnly?: boolean;
}

export interface PrintSheetData {
  header: PrintHeader;
  abilities: PrintAbility[];
  saves: PrintSave[];
  ac: {
    normal: number;
    touch: number;
    flatFooted: number;
    cmd: number;
    cmdFlatFooted: number;
    /** Same shape/reasoning as {@link PrintSave.conditionals}, for normal AC. */
    conditionals: string[];
    /** Same, for touch AC (rays, incorporeal touch). */
    touchConditionals: string[];
    /** Same shape/reasoning as {@link PrintSave.conditionals}, for CMD. */
    cmdConditionals: string[];
  };
  hp: { current: number; max: number; temp: number; nonlethal: number };
  speeds: { label: string; value: number }[];
  initiative: string;
  bab: string;
  cmb: string;
  /** Same shape/reasoning as {@link PrintSave.conditionals}, for CMB. */
  cmbConditionals: string[];
  melee: string;
  ranged: string;
  attacks: PrintAttack[];
  /** Same shape as `DerivedSheet.abilityDCs`; empty when the character has none of the seven families. */
  abilityDCs: DerivedAbilityDC[];
  skills: PrintSkill[];
  feats: PrintFeat[];
  classFeatures: PrintClassFeature[];
  casters: PrintCaster[];
  resources: PrintResource[];
  dr: PrintDefenseEntry[];
  resistances: PrintDefenseEntry[];
  /** Damage types taken no damage from at all — a flag, so no magnitude. */
  immunities: string[];
  /** Already-worded non-damage immunities ("magic sleep effects", "critical hits"). */
  effectImmunities: string[];
  /** Already-worded damage conversions ("precision damage taken becomes nonlethal"). */
  conversions: string[];
  sr?: number;
  /** Formatted sense chips, e.g. ["Darkvision 60 ft.", "Low-light vision"]. */
  senses: string[];
  arcaneSpellFailure?: number;
}

const SPEED_LABELS: Record<string, string> = {
  land: "Land",
  fly: "Fly",
  swim: "Swim",
  climb: "Climb",
  burrow: "Burrow",
};

function buildHeader(doc: CharacterDoc, sheet: DerivedSheet, refData: RefData): PrintHeader {
  const race = refData.races[doc.identity.race];
  const classLine = doc.identity.classes
    .map((c) => {
      const def = classByTag(refData, c.tag);
      return `${def?.name ?? c.tag} ${c.level}`;
    })
    .join(" / ");
  const id = doc.identity;
  return {
    name: id.name || "Unnamed",
    raceName: race?.name,
    size: race?.size,
    classLine,
    level: sheet.level,
    alignment: id.alignment ? (ALIGNMENT_LABELS[id.alignment] ?? id.alignment) : undefined,
    deity: id.deity || undefined,
    gender: id.gender || undefined,
    age: id.age ? String(id.age) : undefined,
    heightWeight: [id.height, id.weight].filter(Boolean).join(", ") || undefined,
    languages: combinedLanguages(doc, refData),
  };
}

/** One spell-slot/known section per caster class the character has. */
function buildCasters(doc: CharacterDoc, sheet: DerivedSheet, refData: RefData): PrintCaster[] {
  const out: PrintCaster[] = [];
  for (const { tag } of casterClassesOf(doc, refData)) {
    const model = casterModelFor(tag);
    if (!model) continue;
    // Advancement-aware (2): a prestige class's casting- advancement slot
    // bumps this class's effective level for slots/known- limits/CL display,
    // same as everywhere else this seam is threaded.
    const classLevel = effectiveCasterClassLevel(doc, refData, tag);
    const classDef = classByTag(refData, tag);
    const abilityMod = sheet.abilities[model.ability].mod;
    const classTag = storedClassTag(doc, refData, tag);
    const levelMap = spellLevelMap(refData, tag);
    const slots = spellSlotsByLevel(
      model,
      classLevel,
      abilityMod,
      doc.build.settings?.earlyBonusSpells,
      castingDeltasFor(sheet.castingAdjustments, tag, "slots"),
    );

    // Prepared/hybrid casters: what's actually loaded for the day. Spells
    // prepared into a domain/school bonus slot that don't resolve against the
    // class's own spell list (a domain-only spell) have no `levelMap` entry
    // and are skipped here — an accepted gap for this first cut.
    const spellsByLevel = new Map<number, { name: string; ready: boolean }[]>();
    if (model.preparation === "prepared" || model.preparation === "hybrid") {
      for (const p of preparedSpells(doc)) {
        if ((p.classTag ?? undefined) !== classTag) continue;
        const lvl = levelMap.get(p.spellId);
        if (lvl === undefined) continue;
        const name = refData.spells[p.spellId]?.name ?? p.spellId;
        const ready = model.preparation === "hybrid" ? true : !p.expended;
        (spellsByLevel.get(lvl) ?? spellsByLevel.set(lvl, []).get(lvl)!).push({ name, ready });
      }
      if (model.grantsAllCantrips) {
        spellsByLevel.set(
          0,
          grantedCantrips(refData, tag).map((c) => ({ name: c.name, ready: true })),
        );
      }
      // preparesFromClassList casters (cleric/druid/paladin/ranger) have no
      // "known" list — nothing further to merge in beyond what's prepared.
    } else {
      // Spontaneous: every known spell is always "ready" (a slot, not the
      // specific spell, is what gets spent).
      const known = knownSpellsFor(doc, refData, tag);
      for (const id of known) {
        const lvl = levelMap.get(id);
        const sp = refData.spells[id];
        if (lvl === undefined || !sp) continue;
        (spellsByLevel.get(lvl) ?? spellsByLevel.set(lvl, []).get(lvl)!).push({
          name: sp.name,
          ready: true,
        });
      }
      if (model.grantsAllCantrips) {
        spellsByLevel.set(
          0,
          grantedCantrips(refData, tag).map((c) => ({ name: c.name, ready: true })),
        );
      }
    }
    // A preparesFromClassList caster's cleric/druid list is huge and not
    // meaningfully "known" — only show levels that have slots (from `slots`)
    // or an actual prepared entry, never the whole class list.
    for (const arr of spellsByLevel.values()) arr.sort((a, b) => a.name.localeCompare(b.name));

    const levelSet = new Set<number>([...slots.map((s) => s.level), ...spellsByLevel.keys()]);
    // An all-schools DC bonus applies to every printed DC, so it folds into
    // the column; school-scoped extras become dcNotes (a per-LEVEL column
    // can't vary by a spell's school).
    const allSchoolsBonus = sheet.spellDCs?.all ?? 0;
    const levels: PrintSpellLevel[] = [...levelSet]
      .sort((a, b) => a - b)
      .map((level) => ({
        level,
        isCantrip: level === 0,
        slots: slots.find((s) => s.level === level)?.total ?? 0,
        dc: spellSaveDC(level, abilityMod) + allSchoolsBonus,
        spells: spellsByLevel.get(level) ?? [],
      }));

    const srBonus = srCheckBonus(sheet.clChecks);
    const concentration = sheet.concentration?.find((c) => c.classTag === tag)?.total;
    const dcNotes = spellDCSchoolDeltas(sheet.spellDCs);
    out.push({
      classTag: tag,
      className: classDef?.name ?? tag,
      casterLevel: casterLevelForClass(tag, classLevel),
      ability: ABILITY_ABBR[model.ability],
      preparation: model.preparation,
      levels,
      ...(srBonus !== 0 ? { srCheckBonus: srBonus } : {}),
      ...(concentration !== undefined ? { concentration } : {}),
      ...(dcNotes.length > 0 ? { dcNotes } : {}),
    });
  }
  return out;
}

function buildFeats(doc: CharacterDoc, refData: RefData): PrintFeat[] {
  const out: PrintFeat[] = [];
  for (const inst of featInstances(doc)) {
    const feat = refData.feats[inst.featId];
    if (!feat) continue;
    out.push({
      key: inst.instanceId,
      name: featInstanceDisplayName(feat, inst.choiceId, doc, refData),
      tags: feat.tags,
    });
  }
  for (const g of grantedFeats(doc, refData)) {
    if (out.some((r) => r.key === g.featId)) continue;
    const feat = refData.feats[g.featId];
    if (!feat) continue;
    out.push({ key: `granted:${g.featId}`, name: feat.name, tags: feat.tags });
  }
  return out.sort((a, b) => a.name.localeCompare(b.name) || a.key.localeCompare(b.key));
}

function buildClassFeatures(sheet: DerivedSheet, refData: RefData): PrintClassFeature[] {
  const out: PrintClassFeature[] = [];
  for (const f of sheet.classFeatures) {
    if (!f.applied) continue;
    const abilityType = abilityTypeSuffix(refData.classFeatures[f.featureId]?.abilityType);
    out.push({
      level: f.level,
      name: f.name,
      detail: f.detail,
      ...(abilityType ? { abilityType } : {}),
    });
  }
  for (const arch of sheet.activeArchetypes) {
    for (const f of arch.features) {
      const archAbilityType = abilityTypeSuffix(f.abilityType);
      out.push({
        level: f.level,
        name: f.name,
        detail: f.detail,
        ...(archAbilityType ? { abilityType: archAbilityType } : {}),
      });
    }
  }
  return out.sort((a, b) => a.level - b.level || a.name.localeCompare(b.name));
}

function buildResources(doc: CharacterDoc, sheet: DerivedSheet, refData: RefData): PrintResource[] {
  const derived = deriveResourcePools(doc, refData, sheet.abilities, sheet.abilityDCs);
  const derivedIds = new Set(derived.map((p) => p.id));
  const out: PrintResource[] = derived.map((pool) => {
    const stored = doc.live.resources[pool.id];
    const used = stored?.used ?? 0;
    const max = stored?.max ?? pool.max;
    return {
      id: pool.id,
      name: pool.name,
      used,
      max,
      remaining: remainingUses({ used, max }),
      detail: pool.detail,
    };
  });
  for (const [id, pool] of Object.entries(doc.live.resources)) {
    // An unequipped item's pool is kept for when it's worn again, not printed.
    if (derivedIds.has(id) || isItemActivationPoolId(id)) continue;
    out.push({ id, name: id, used: pool.used, max: pool.max, remaining: remainingUses(pool) });
  }
  return out;
}

/** Build the flattened, print-ready view of a computed character. */
export function buildPrintSheet(
  doc: CharacterDoc,
  sheet: DerivedSheet,
  refData: RefData,
): PrintSheetData {
  const rollableSkills = Object.values(sheet.skills)
    .filter((s) => s.usable)
    .sort((a, b) => skillName(a.id).localeCompare(skillName(b.id)));

  return {
    header: buildHeader(doc, sheet, refData),
    abilities: ABILITY_IDS.map((id) => {
      const a = sheet.abilities[id];
      const total = afflictedAbilityDisplay(doc.live, id, a.total)?.score ?? a.total;
      return { id, abbr: ABILITY_ABBR[id], total, mod: signed(a.mod) };
    }),
    saves: (["fort", "ref", "will"] as const).map((k) => ({
      label: SAVE_NAMES[k],
      total: signed(sheet.saves[k].total),
      conditionals: (sheet.saves[k].conditionals ?? []).map(
        (c) => `${signed(c.total)} vs. ${c.labels.join("/")}`,
      ),
    })),
    ac: {
      normal: sheet.ac.normal,
      touch: sheet.ac.touch,
      flatFooted: sheet.ac.flatFooted,
      cmd: sheet.cmd,
      cmdFlatFooted: sheet.cmdFlatFooted,
      // AC is not a signed modifier, so its conditional line prints the bare
      // total ("19 vs. traps"), unlike the save/CMB/CMD lines.
      conditionals: (sheet.ac.conditionals ?? []).map(
        (c) => `${c.total} vs. ${c.labels.join("/")}`,
      ),
      touchConditionals: (sheet.ac.touchConditionals ?? []).map(
        (c) => `${c.total} vs. ${c.labels.join("/")}`,
      ),
      cmdConditionals: (sheet.cmdConditionals ?? []).map(
        (c) => `${signed(c.total)} vs. ${c.labels.join("/")}`,
      ),
    },
    hp: {
      current: doc.live.hp.current,
      max: sheet.hp.max,
      temp: doc.live.hp.temp,
      nonlethal: doc.live.hp.nonlethal,
    },
    speeds: Object.entries(sheet.speeds)
      .filter(([, v]) => v > 0)
      .map(([mode, value]) => ({ label: SPEED_LABELS[mode] ?? mode, value })),
    initiative: signed(sheet.initiative.total),
    bab: signed(sheet.bab),
    cmb: signed(sheet.cmb),
    cmbConditionals: (sheet.cmbConditionals ?? []).map(
      (c) => `${signed(c.total)} vs. ${c.labels.join("/")}`,
    ),
    melee: signedSequence(sheet.attack.melee.total, sheet.attack.melee.iteratives),
    ranged: signedSequence(sheet.attack.ranged.total, sheet.attack.ranged.iteratives),
    abilityDCs: sheet.abilityDCs ?? [],
    attacks: [
      ...sheet.attacks
        .filter((atk) => !atk.stowed)
        .map((atk) => {
          const bonusStr = atk.damageBonus.total !== 0 ? signed(atk.damageBonus.total) : null;
          const dmgStr =
            [atk.damageDice, bonusStr].filter(Boolean).join("") || signed(atk.damageBonus.total);
          const sub = weaponAttackSubLine(atk);
          const maneuvers = weaponManeuverLine(atk);
          return {
            name: atk.name,
            attack: signedSequence(atk.attack.total, atk.attack.iteratives),
            damage: dmgStr,
            crit: atk.crit,
            ...(atk.flurry ? { flurry: signedSequence(atk.flurry[0]!, atk.flurry) } : {}),
            ...(atk.drBypass?.length ? { bypass: bypassLine(atk.drBypass) } : {}),
            ...(atk.precision?.length ? { precision: precisionLine(atk.precision) } : {}),
            ...(sub ? { sub } : {}),
            ...(maneuvers ? { maneuvers } : {}),
          };
        }),
      // Blasts share the weapon table rather than getting a section of their
      // own — the printed sheet has one combat block, and a blast's own
      // qualifiers (touch, burn cost) fit in the name column.
      ...sheet.kineticBlasts.map((blast) => {
        const bonusStr = blast.damageBonus.total !== 0 ? signed(blast.damageBonus.total) : null;
        const qualifiers = [
          blast.touch ? "touch" : null,
          blast.area ?? null,
          blastBurnLabel(blast.burnCost),
          ...blast.infusions.map((inf) =>
            inf.save ? `${inf.name} ${inf.save.type.toUpperCase()} DC ${inf.save.dc}` : inf.name,
          ),
        ]
          .filter(Boolean)
          .join(", ");
        return {
          name: qualifiers ? `${blast.name} (${qualifiers})` : blast.name,
          attack: signed(blast.attack.total),
          damage: [blast.damageDice, bonusStr].filter(Boolean).join(""),
          crit: blast.crit,
        };
      }),
      // The PC's own natural attacks (claws, a bite from a rage power, ...) —
      // sharing this table rather than a section of their own, same posture
      // as the blasts above.
      ...(sheet.naturalAttacks ?? []).map((atk) => {
        const suffix = naturalAttackTypeSuffix(atk);
        const noteLine = naturalAttackNoteLine(atk);
        return {
          name: suffix ? `${naturalAttackName(atk)} ${suffix}` : naturalAttackName(atk),
          attack: signed(atk.attackBonus),
          damage: naturalAttackDamageLabel(atk),
          ...(atk.flurry ? { flurry: signedSequence(atk.flurry[0]!, atk.flurry) } : {}),
          ...(noteLine ? { sub: noteLine } : {}),
          ...(atk.precision?.length ? { precision: precisionLine(atk.precision) } : {}),
        };
      }),
    ],
    skills: rollableSkills.map((s) => ({
      name: skillName(s.id),
      total: signed(s.total),
      classSkill: s.classSkill,
    })),
    feats: buildFeats(doc, refData),
    classFeatures: buildClassFeatures(sheet, refData),
    casters: buildCasters(doc, sheet, refData),
    resources: buildResources(doc, sheet, refData),
    dr:
      sheet.defenses?.dr.map((d) => ({
        qualifier: d.qualifier,
        total: d.total,
        ...(d.nonlethalOnly ? { nonlethalOnly: true } : {}),
      })) ?? [],
    resistances:
      sheet.defenses?.resistances.map((d) => ({ qualifier: d.qualifier, total: d.total })) ?? [],
    immunities: sheet.defenses?.immunities?.map((d) => d.qualifier) ?? [],
    effectImmunities:
      sheet.defenses?.effectImmunities
        ?.map((d) => EFFECT_IMMUNITY_LABELS[d.qualifier])
        .filter((label): label is string => label !== undefined) ?? [],
    conversions:
      sheet.defenses?.conversions
        ?.map((d) => DAMAGE_CONVERSION_LABELS[d.qualifier])
        .filter((label): label is string => label !== undefined) ?? [],
    sr: sheet.defenses?.sr?.total,
    senses: sheet.senses.map(senseChipLabel),
    arcaneSpellFailure: sheet.arcaneSpellFailure?.total,
  };
}
