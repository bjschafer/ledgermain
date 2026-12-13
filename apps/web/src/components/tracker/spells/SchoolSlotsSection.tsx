/**
 * The wizard's arcane school slot track: one bonus slot per spell level,
 * restricted to the specialist's chosen school.
 */

import { useMemo } from "react";

import type { WizardSchoolTag } from "@pf1/schema";

import {
  isSchoolSlotEligible,
  prepareSchoolSpell,
  schoolSlotCapacity,
  spellLevelMap,
} from "../../../model/preparedSpells.js";
import {
  ELEMENTAL_SCHOOL_LABELS,
  isElementalSchoolTag,
  SCHOOL_LABELS,
  type SpellSlotLevel,
} from "../../../model/spellcasting.js";
import type { CastEnv } from "./CastRows.js";
import { BonusSlotSection } from "./BonusSlotSection.js";
import type { SpellFilter, SpellMode } from "./SpellFilterBar.js";
import type { SpellChoice } from "./usePreparedCaster.js";

/**
 * The bonus school-slot grid for a specialist wizard. PF1 grants ONE school
 * spell slot per accessible spell level 1–9 (never cantrips, never a
 * Universalist);
 * the picker is filtered to spells whose `Spell.school` matches the chosen
 * specialization. Each school-prepare instance stores `kind: "school"` on the
 * doc, keeping it out of the class-slot capacity check (mirrors
 * {@link DomainSlotsSection}).
 */
export function SchoolSlotsSection({
  mode,
  env,
  filter,
  onPrepare,
  openLevel,
  slots,
  classTag,
  sectionId,
}: {
  mode: SpellMode;
  env: CastEnv;
  filter: SpellFilter;
  onPrepare: (level: number) => void;
  openLevel?: number;
  slots: readonly SpellSlotLevel[];
  /** Stored class tag (see `model/spellcasting.ts` `storedClassTag`): scopes the bucketing to this caster class. */
  classTag?: string;
  sectionId: string;
}) {
  const { doc, refData } = env;
  const school = doc.build.wizardSchool;
  const levelMap = useMemo(() => spellLevelMap(refData, "wizard"), [refData]);

  // Per accessible spell level (1–9), the wizard's spellbook spells of the
  // chosen school (in-school AND already known — PF1 RAW requires the bonus
  // slot to be filled from the spellbook, not any spell of that school).
  const pickableByLevel = useMemo(() => {
    const out = new Map<number, SpellChoice[]>();
    if (!school || school === "uni") return out;
    for (const slot of slots) {
      if (slot.level < 1 || slot.base === null) continue;
      const ids = refData.spellLists["wizard"]?.[slot.level] ?? [];
      const entries: SpellChoice[] = [];
      for (const id of ids) {
        const sp = refData.spells[id];
        if (sp && isSchoolSlotEligible(sp, doc, refData)) entries.push({ id, name: sp.name });
      }
      entries.sort((a, b) => a.name.localeCompare(b.name));
      out.set(slot.level, entries);
    }
    return out;
  }, [slots, school, refData, doc]);

  const levels = [...pickableByLevel.keys()].sort((a, b) => a - b);
  if (!school || school === "uni") return null;

  const schoolLabel = isElementalSchoolTag(school)
    ? ELEMENTAL_SCHOOL_LABELS[school]
    : (SCHOOL_LABELS[school as WizardSchoolTag] ?? school);

  return (
    <BonusSlotSection
      mode={mode}
      env={env}
      filter={filter}
      onPrepare={onPrepare}
      openLevel={openLevel}
      cfg={{
        kind: "school",
        classTag,
        className: "school-slots",
        titleClass: "school-slots-title",
        levelClass: "is-school",
        title: `School Slots (${schoolLabel})`,
        hint: `One bonus prepare-slot per accessible spell level, exclusive to ${schoolLabel} spells (a Universalist gets none).`,
        sectionId,
        levels,
        levelOf: (spellId) => levelMap.get(spellId),
        capacity: schoolSlotCapacity,
        levelLabel: (level) => `School L${level}`,
        slotNoun: "school slot",
        pickableByLevel,
        pickerLabel: (level) => `Prepare from ${schoolLabel} level-${level} list…`,
        noPickable: (level) => `No level-${level} ${schoolLabel} spells on the wizard list.`,
        prepare: (d, spellId) => prepareSchoolSpell(d, spellId, classTag),
      }}
    />
  );
}
