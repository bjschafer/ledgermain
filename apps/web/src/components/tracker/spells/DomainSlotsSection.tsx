/**
 * The cleric/druid domain slot track: one bonus slot per spell level, filled
 * from the chosen domains' own spell lists rather than the class list.
 */

import { useMemo } from "react";

import { domainSpellLevelMap, prepareDomainSpell } from "../../../model/preparedSpells.js";
import { domainSecretMetamagicFor } from "../../../model/freeMetamagic.js";
import type { SpellSlotLevel } from "../../../model/spellcasting.js";
import type { CastEnv } from "./CastRows.js";
import { BonusSlotSection } from "./BonusSlotSection.js";
import type { SpellFilter, SpellMode } from "./SpellFilterBar.js";
import type { SpellChoice } from "./usePreparedCaster.js";

/**
 * The bonus domain-slot grid for a cleric with chosen domains, or a druid with
 * a nature-bond domain (`variant`). PF1 grants ONE domain spell slot per
 * accessible spell level (1–9); the chosen domain(s) determine which spells the
 * prepare-from picker offers (union, deduped by id across the chosen domains at
 * each level). Each domain-prepare instance stores `kind: "domain"` on the doc,
 * keeping it out of the class-slot capacity check.
 */
export function DomainSlotsSection({
  mode,
  env,
  filter,
  onPrepare,
  openLevel,
  slots,
  classTag,
  sectionId,
  variant = "cleric",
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
  /** Which caster's domain mechanic: `"cleric"` (two domains) or `"druid"` (one nature-bond domain). */
  variant?: "cleric" | "druid";
}) {
  const { doc, refData } = env;
  const casterWord = variant === "druid" ? "druid" : "cleric";
  const domains = useMemo(
    () =>
      variant === "druid"
        ? doc.build.druidNatureBondDomain
          ? [doc.build.druidNatureBondDomain]
          : []
        : (doc.build.clericDomains ?? []),
    [doc, variant],
  );
  const domainMap = useMemo(
    () => domainSpellLevelMap(refData, domains, variant),
    [refData, domains, variant],
  );

  // Per accessible spell level (1–9), the union of domain spells the chosen
  // domains offer at that level (deduped by spell id).
  const pickableByLevel = useMemo(() => {
    const out = new Map<number, SpellChoice[]>();
    for (const slot of slots) {
      if (slot.level < 1 || slot.base === null) continue;
      const ids = new Set<string>();
      for (const tag of domains) {
        const list =
          variant === "druid"
            ? refData.druidDomainSpellLists[tag]
            : (refData.domainSpellLists[tag] ?? refData.subdomainSpellLists[tag]);
        if (!list) continue;
        for (const id of list[slot.level] ?? []) ids.add(id);
      }
      const entries: SpellChoice[] = [];
      for (const id of ids) {
        const sp = refData.spells[id];
        if (sp) entries.push({ id, name: sp.name });
      }
      entries.sort((a, b) => a.name.localeCompare(b.name));
      out.set(slot.level, entries);
    }
    return out;
  }, [slots, domains, refData, variant]);

  const levels = [...pickableByLevel.keys()].sort((a, b) => a - b);
  const names = domains.join(", ");

  return (
    <BonusSlotSection
      mode={mode}
      env={env}
      filter={filter}
      onPrepare={onPrepare}
      openLevel={openLevel}
      cfg={{
        kind: "domain",
        classTag,
        className: "domain-slots",
        titleClass: "domain-slots-title",
        levelClass: "is-domain",
        title: `Domain Slots (${names})`,
        hint: `One bonus prepare-slot per accessible ${casterWord} spell level. Fill it from the chosen domain${variant === "cleric" ? "s" : ""}' spell list (a domain-only spell not on the ${casterWord} list may only be prepared here).`,
        sectionId,
        levels,
        levelOf: (spellId) => domainMap.get(spellId),
        capacity: () => 1, // PF1: one domain slot per accessible level
        levelLabel: (level) => `Domain L${level}`,
        slotNoun: "domain slot",
        pickableByLevel,
        pickerLabel: (level) => `Prepare from ${names} level-${level} list…`,
        noPickable: (level) => `No level-${level} spells in the chosen domains.`,
        prepare: (d, spellId) =>
          prepareDomainSpell(d, spellId, classTag, domainSecretMetamagicFor(d, spellId)),
      }}
    />
  );
}
