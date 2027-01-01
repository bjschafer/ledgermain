import type { PsychicDiscipline } from "@pf1/schema";

import {
  pfDataCatalogEntries,
  pfDataDescriptionToHtml,
  pfDataSourceRefs,
  type PfDataDictionary,
  type PfDataEntry,
} from "../util/pfdata.js";

/** See `ragePowers.ts`'s `SKIP_KEYS` doc comment — the dataset's own "not found" sentinel, per file. */
const SKIP_KEYS = new Set(["not_found"]);

const DARK_HALF_CAP = 'useLMod="&frac12& your Psychic~Charisma3"';

/**
 * Dark Half's cap names no unit, which the format reads as uses. It is "a
 * number of rounds per day" in print (Occult Adventures 64).
 */
function countDarkHalfInRounds(entry: PfDataEntry): string[] {
  const line = entry.description!.find((l) => l.includes(DARK_HALF_CAP));
  if (line === undefined || line.includes("useUnit")) {
    throw new Error("[psychicDisciplines] Dark Half's cap changed upstream -- recheck its unit");
  }
  return entry.description!.map((l) => l.replace(DARK_HALF_CAP, `${DARK_HALF_CAP} useUnit=r`));
}

/** Maps one `json/class_ability_disciplines.json` dictionary entry to a `PsychicDiscipline` — a straight name+description+sources copy (see `PsychicDiscipline` doc comment for why this is prose-only row data, never a mechanics source). */
function transformPsychicDiscipline(id: string, entry: PfDataEntry): PsychicDiscipline {
  return {
    id,
    uuid: `pfdata:psychic-discipline:${id}`,
    name: entry.name!,
    description: pfDataDescriptionToHtml(
      id === "abomination" ? countDarkHalfInRounds(entry) : entry.description!,
    ),
    sources: pfDataSourceRefs(entry),
  };
}

/** Transform the full psychic-discipline dictionary into the vendored `PsychicDiscipline[]` catalog. */
export function transformPsychicDisciplines(dict: PfDataDictionary): PsychicDiscipline[] {
  return pfDataCatalogEntries(dict, { skipKeys: SKIP_KEYS }).map(([id, entry]) =>
    transformPsychicDiscipline(id, entry),
  );
}
