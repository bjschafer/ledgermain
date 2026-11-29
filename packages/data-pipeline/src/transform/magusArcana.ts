import type { MagusArcana, SourceRef } from "@pf1/schema";

import type { RawDoc } from "../util/packs.js";
import {
  pfDataBodyLines,
  pfDataCatalogEntries,
  pfDataDescriptionToHtml,
  pfDataHeaderNameSuffix,
  pfDataSourceRefs,
  type PfDataDictionary,
  type PfDataEntry,
} from "../util/pfdata.js";
import { descriptionValue, type UuidResolver } from "./common.js";

/** See `pfDataCatalogEntries`'s doc comment — the dataset's "not found" sentinel, structurally indistinguishable from a real entry. The one `redirect` alias (`greater_arcane_redoubt` -> `arcane_redoubt_greater`) is already dropped generically. */
const SKIP_KEYS = new Set(["not_found"]);

/**
 * Maps one `json/class_ability_magus_arcana.json` dictionary entry to a
 * `MagusArcana`. This source has no top-level `nameSuffix` field (unlike rage
 * powers/hexes): every entry opens, past its citation, with its own
 * `::ab[Name (Su):]{...}` ability, whose label carries the suffix.
 */
function transformMagusArcanum(id: string, entry: PfDataEntry): MagusArcana {
  return {
    id,
    uuid: `pfdata:magus-arcana:${id}`,
    name: entry.name!,
    nameSuffix: pfDataHeaderNameSuffix(entry.description),
    description: pfDataDescriptionToHtml(pfDataBodyLines(entry.description!)),
    sources: pfDataSourceRefs(entry),
  };
}

/** Transform the full magus-arcana dictionary into the vendored `MagusArcana[]` catalog. */
export function transformMagusArcana(dict: PfDataDictionary): MagusArcana[] {
  return pfDataCatalogEntries(dict, { skipKeys: SKIP_KEYS }).map(([id, entry]) =>
    transformMagusArcanum(id, entry),
  );
}

/* -------------------------------------------- archetype-exclusive arcana -- */

/** One archetype-exclusive magus arcanum the archetype pack files as a freestanding `pf-arch-features` doc. */
interface ArchetypeArcanum {
  /** `pf-arch-features/` doc `_id`. */
  featureId: string;
  /** Catalog id, snake_case like the Pf Data 1e keys. */
  id: string;
  /** Display name; the doc's own name must start with it. */
  name: string;
  /** Printed ability-type suffix, from the archetype's own arcana list. */
  nameSuffix: string;
}

/**
 * Magus archetypes that publish their own exclusive arcana lists. The
 * archetype pack files each arcana as a freestanding `pf-arch-features` doc
 * tagged `Magus <Archetype> Arcana` with no archetype wrapper, so the orphan
 * pass used to mint a phantom `magus:magus-<archetype>-arcana` archetype out
 * of them. Keyed by the REAL archetype doc `_id`; `archetypeId` is verified
 * against the archetype actually emitted from that doc, and each feature
 * doc's name against `name`.
 *
 * Dark Shifter (Greensting Slayer) is deliberately absent: the Pf Data 1e
 * catalog already carries `dark_shifter` as a general magus arcanum (sources
 * Bastards of Golarion / Ranged Tactics Toolbox), so the archetype pack's
 * copy is a duplicate, not an exclusive entry.
 */
const ARCHETYPE_ARCANA: Record<
  string,
  { archetypeId: string; entries: readonly ArchetypeArcanum[] }
> = {
  // Magus (Hexbreaker), Blood of the Coven p. 27
  nyzQS6Xka5fcZd7K: {
    archetypeId: "magus:hexbreaker",
    entries: [
      {
        featureId: "DpAeGU5G7Dqh1SGb",
        id: "improved_remove_curse",
        name: "Improved Remove Curse",
        nameSuffix: "(Su)",
      },
      {
        featureId: "bHUG4GHOpnANv8is",
        id: "wracking_dispel",
        name: "Wracking Dispel",
        nameSuffix: "(Su)",
      },
    ],
  },
  // Magus (Hexcrafter), Ultimate Magic p. 48
  VlzLEBBMfj3nDCpe: {
    archetypeId: "magus:hexcrafter",
    entries: [
      {
        featureId: "IcP5CdJwjhuHuPPE",
        id: "accursed_strike",
        name: "Accursed Strike",
        nameSuffix: "(Sp)",
      },
    ],
  },
  // Magus (Jistkan Artificer), Arcane Anthology p. 15
  Ae6PNcyTx533FwbS: {
    archetypeId: "magus:jistkan-artificer",
    entries: [
      {
        featureId: "Fgg7MxaixbwNtHFL",
        id: "flurrying_arm",
        name: "Flurrying Arm",
        nameSuffix: "(Ex)",
      },
      {
        featureId: "aTJA0GkQXQ9WAOg7",
        id: "break_spell",
        name: "Break Spell",
        nameSuffix: "(Ex)",
      },
      {
        featureId: "zvCAPiO2mDe1tJCB",
        id: "sharpened_arm",
        name: "Sharpened Arm",
        nameSuffix: "(Ex)",
      },
      {
        featureId: "6Xypw0eD2Hr3HOvJ",
        id: "shielding_arm",
        name: "Shielding Arm",
        nameSuffix: "(Ex)",
      },
    ],
  },
  // Magus (Kapenia Dancer), Varisia, Birthplace of Legends p. 10
  Vw09GwubNyV71aYE: {
    archetypeId: "magus:kapenia-dancer",
    entries: [
      {
        featureId: "C6k330LYrJ3CnavB",
        id: "elasticity",
        name: "Elasticity",
        nameSuffix: "(Su)",
      },
      {
        featureId: "UjULUQfTe3fhXGiW",
        id: "kapenia_curse",
        name: "Kapenia Curse",
        nameSuffix: "(Su)",
      },
      {
        featureId: "PJxKhPWhPiL70OIK",
        id: "spirit_fingers",
        name: "Spirit Fingers",
        nameSuffix: "(Su)",
      },
      {
        featureId: "0u9l2uwKsA7SrzOm",
        id: "spirit_step",
        name: "Spirit Step",
        nameSuffix: "(Su)",
      },
    ],
  },
  // Magus (Spellblade), Ultimate Magic p. 49
  z28zaXIKYOiga1zv: {
    archetypeId: "magus:spellblade",
    entries: [
      {
        featureId: "ztcBdkV7CdhZdysV",
        id: "pool_sourced_athame",
        name: "Pool-Sourced Athame",
        nameSuffix: "(Su)",
      },
      {
        featureId: "7Rg60EialngCzcA8",
        id: "spellblade_parry",
        name: "Spellblade Parry",
        nameSuffix: "(Su)",
      },
      {
        featureId: "z9O2xHUHNYIy37Vm",
        id: "throw_athame",
        name: "Throw Athame",
        nameSuffix: "(Su)",
      },
    ],
  },
};

/**
 * Feature docs the archetype orphan pass must leave alone: every folded arcana
 * above, plus Greensting Slayer's duplicate Dark Shifter. Without this they
 * group under their `Magus <Archetype> Arcana` tag and mint phantom
 * archetypes.
 */
export const ARCHETYPE_ARCANA_FEATURE_IDS: ReadonlySet<string> = new Set([
  ...Object.values(ARCHETYPE_ARCANA).flatMap((g) => g.entries.map((e) => e.featureId)),
  "Qe7bqIlAOUAnp2Yo", // Dark Shifter (Greensting Slayer) — duplicate of `dark_shifter`
]);

/**
 * The folded arcana for one emitted archetype doc, or `[]` when it has no
 * exclusive list. Throws if the hand-authored table no longer matches the
 * pack: the archetype id moved, a feature doc vanished or was renamed, or its
 * prose is gone.
 */
export function archetypeMagusArcana(
  archetypeDocId: string,
  archetypeId: string,
  sources: SourceRef[] | undefined,
  featById: ReadonlyMap<string, RawDoc>,
  resolveUuid: UuidResolver,
): MagusArcana[] {
  const group = ARCHETYPE_ARCANA[archetypeDocId];
  if (!group) return [];
  if (group.archetypeId !== archetypeId) {
    throw new Error(
      `[magus-arcana] archetype doc ${archetypeDocId} emits as "${archetypeId}", ` +
        `not the table's "${group.archetypeId}" — re-map the arcana list`,
    );
  }
  return group.entries.map((entry) => {
    const doc = featById.get(entry.featureId);
    if (!doc) {
      throw new Error(
        `[magus-arcana] arcana "${entry.name}" (${entry.featureId}) not found in the archetype pack`,
      );
    }
    if (!doc.name.startsWith(`${entry.name} (`)) {
      throw new Error(
        `[magus-arcana] arcana doc ${entry.featureId} is named "${doc.name}", ` +
          `expected "${entry.name} (<archetype>)"`,
      );
    }
    const description = descriptionValue(
      (doc.system ?? {}) as Record<string, unknown>,
      resolveUuid,
    );
    if (description === undefined) {
      throw new Error(`[magus-arcana] arcana "${entry.name}" (${entry.featureId}) has no prose`);
    }
    return {
      id: entry.id,
      uuid: `archetype:magus-arcana:${entry.id}`,
      name: entry.name,
      nameSuffix: entry.nameSuffix,
      description,
      ...(sources !== undefined ? { sources } : {}),
      archetypes: [group.archetypeId],
    };
  });
}
