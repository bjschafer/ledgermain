import type { CharacterDoc, RefData } from "@pf1/schema";

import type { ImportReport } from "./externalImport.js";
import { importCharacterFile } from "./importExternalFile.js";

export interface PickedImport {
  doc: CharacterDoc;
  /** Undefined for a native Ledgermain export: there is nothing to map. */
  report?: ImportReport;
  /** Toast text for the player. */
  message: string;
}

/**
 * "Fighter 8 / Rogue 2"-style compact class summary for the import toast.
 * `refData.classes` is keyed by compendium id, not by the slug stored in
 * `identity.classes[].tag`, so it has to be searched by each class's own `.tag`.
 */
function classSummary(parsed: CharacterDoc, refData: RefData): string {
  const classesByTag = Object.values(refData.classes);
  return parsed.identity.classes
    .map((c) => `${classesByTag.find((def) => def.tag === c.tag)?.name ?? c.tag} ${c.level}`)
    .join(" / ");
}

/**
 * Parse a picked file (format auto-detected, see `importExternalFile.ts`) and
 * word the result. Throws with a player-readable message when the file can't
 * be used; the caller owns applying the document.
 *
 * A native export keeps its original `id`, so re-importing the active
 * character's own export overwrites it in place and reads "Updated". Only the
 * active id is compared, so a collision with some other saved character still
 * reads "Imported" though it also updates in place.
 */
export async function importPickedFile(
  file: File,
  refData: RefData,
  activeId: string,
): Promise<PickedImport> {
  const { doc, report } = await importCharacterFile(
    new Uint8Array(await file.arrayBuffer()),
    refData,
  );
  const isUpdateInPlace = !report && doc.id === activeId;
  return {
    doc,
    report,
    message: isUpdateInPlace
      ? `Updated ${doc.identity.name}`
      : `Imported ${doc.identity.name} (${classSummary(doc, refData)})`,
  };
}
