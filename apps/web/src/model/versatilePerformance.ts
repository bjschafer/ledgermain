/**
 * Versatile Performance picks (`build.versatilePerformance`), the builder side
 * of `@pf1/engine`'s `versatile-performance.ts`.
 */
import type { CharacterDoc } from "@pf1/schema";
import { performTypeOf, type VersatilePerformanceGrant } from "@pf1/engine";

import { skillName } from "./names.js";

/**
 * The character's own Perform instances this class may pick: ones whose
 * label names a type the grant allows. A Perform labeled with no recognizable
 * type ("Perform (lute)") can't be picked; relabeling it "string" fixes that.
 */
export function versatilePerformanceOptions(
  doc: CharacterDoc,
  grant: VersatilePerformanceGrant,
): { id: string; name: string }[] {
  return Object.keys(doc.build.skillRanks ?? {})
    .filter((id) => {
      const type = performTypeOf(id);
      return type !== undefined && grant.types.includes(type);
    })
    .map((id) => ({ id, name: skillName(id) }))
    .sort((a, b) => a.name.localeCompare(b.name));
}

/** Set (or clear, with `null`) the pick at `index` for `classTag`. */
export function setVersatilePerformancePick(
  doc: CharacterDoc,
  classTag: string,
  index: number,
  instanceId: string | null,
): CharacterDoc {
  if (index < 0) return doc;
  const byClass = { ...doc.build.versatilePerformance };
  const current = [...(byClass[classTag] ?? [])];
  while (current.length <= index) current.push("");
  current[index] = instanceId ?? "";
  while (current.length > 0 && !current[current.length - 1]) current.pop();
  if (current.length > 0) byClass[classTag] = current;
  else delete byClass[classTag];
  return {
    ...doc,
    build: {
      ...doc.build,
      versatilePerformance: Object.keys(byClass).length > 0 ? byClass : undefined,
    },
  };
}
