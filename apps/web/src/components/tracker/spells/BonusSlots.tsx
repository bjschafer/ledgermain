/**
 * The bonus slot tracks a prepared caster can carry beside its class slots
 * (domain, school, shaman spirit magic): which of them this character has, and
 * how each renders in the Cast and Prepare views.
 */

import type { CharacterDoc } from "@pf1/schema";

import type { CastEnv } from "./CastRows.js";
import { DomainSlotsSection } from "./DomainSlotsSection.js";
import { SchoolSlotsSection } from "./SchoolSlotsSection.js";
import {
  spellSectionId,
  type PrepareTarget,
  type SpellFilter,
  type SpellJump,
  type SpellMode,
} from "./SpellFilterBar.js";
import { SpiritMagicSlotsSection } from "./SpiritMagicSlotsSection.js";
import type { PreparedCaster } from "./usePreparedCaster.js";

const hasDomainSlots = (doc: CharacterDoc, casterTag: string) =>
  (casterTag === "cleric" && (doc.build.clericDomains ?? []).length > 0) ||
  (casterTag === "druid" && Boolean(doc.build.druidNatureBondDomain));

const hasSchoolSlots = (doc: CharacterDoc, casterTag: string) =>
  casterTag === "wizard" && Boolean(doc.build.wizardSchool) && doc.build.wizardSchool !== "uni";

/** Jump chips for the bonus sections this character has, to follow the level chips. */
export function bonusJumps(doc: CharacterDoc, casterTag: string): SpellJump[] {
  const id = (key: string) => spellSectionId("cast", casterTag, key);
  return [
    ...(hasDomainSlots(doc, casterTag) ? [{ id: id("domain"), label: "Domain" }] : []),
    ...(hasSchoolSlots(doc, casterTag) ? [{ id: id("school"), label: "School" }] : []),
    ...(casterTag === "shaman" ? [{ id: id("spirit"), label: "Spirit" }] : []),
  ];
}

export function BonusSlotsPart({
  mode,
  env,
  caster,
  filter,
  casterTag,
  target,
  onPrepare,
}: {
  mode: SpellMode;
  env: CastEnv;
  caster: PreparedCaster;
  filter: SpellFilter;
  casterTag: string;
  target: PrepareTarget | null;
  onPrepare: (to: PrepareTarget) => void;
}) {
  const { doc, refData, update } = env;
  const id = (key: string) => spellSectionId(mode, casterTag, key);
  const openAt = (part: PrepareTarget["part"]) =>
    target?.part === part ? target.level : undefined;

  return (
    <>
      {hasDomainSlots(doc, casterTag) && (
        <DomainSlotsSection
          mode={mode}
          env={env}
          filter={filter}
          slots={caster.slots}
          classTag={caster.classTag}
          sectionId={id("domain")}
          openLevel={openAt("domain")}
          onPrepare={(level) => onPrepare({ part: "domain", level })}
          variant={casterTag === "druid" ? "druid" : "cleric"}
        />
      )}
      {hasSchoolSlots(doc, casterTag) && (
        <SchoolSlotsSection
          mode={mode}
          env={env}
          filter={filter}
          slots={caster.slots}
          classTag={caster.classTag}
          sectionId={id("school")}
          openLevel={openAt("school")}
          onPrepare={(level) => onPrepare({ part: "school", level })}
        />
      )}
      {caster.isShaman && mode === "cast" && !filter.active && (
        <SpiritMagicSlotsSection
          doc={doc}
          refData={refData}
          update={update}
          shamanLevel={caster.classLevel}
          effectiveClassLevel={caster.effectiveClassLevel}
          sectionId={id("spirit")}
        />
      )}
    </>
  );
}
