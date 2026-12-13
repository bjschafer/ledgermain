/**
 * Inverted feat prerequisites for the builder: for each feat, the feats that
 * name it directly. Built from `refData.feats` at render time — the catalog is
 * already in memory, so this costs no fetch and no stored document field.
 */
import { featPrereqEdges, type FeatPrereqEdge, type RefData } from "@pf1/schema";

import { prereqVerdicts, type PrereqResult } from "./prereqs.js";

/** One feat that names another directly, with the kind of requirement it is. */
export type FeatDependent = FeatPrereqEdge;

/** Direct dependents per feat id, sorted by name. */
export type FeatDependents = ReadonlyMap<string, readonly FeatDependent[]>;

export function featDependents(refData: RefData): FeatDependents {
  const map = new Map<string, FeatDependent[]>();
  for (const feat of Object.values(refData.feats)) {
    for (const edge of featPrereqEdges(feat.prerequisites)) {
      const dependent: FeatDependent = { id: feat.id, name: feat.name, kind: edge.kind };
      const list = map.get(edge.id);
      if (list) list.push(dependent);
      else map.set(edge.id, [dependent]);
    }
  }
  for (const list of map.values()) list.sort((a, b) => a.name.localeCompare(b.name));
  return map;
}

export type DependentStatusKind = "owned" | "granted" | "met" | "unmet" | "manual";

export interface DependentStatus {
  kind: DependentStatusKind;
  /** The full status line, mark included, so it never depends on color. */
  text: string;
}

/**
 * The one-line status a "Leads to" row shows for a dependent: already taken,
 * granted by a class feature, or the existing evaluator's first failing check
 * (a manual `Check:` when the only leftover requirement is prose).
 */
export function dependentStatus(
  res: Pick<PrereqResult, "checks" | "softText"> | undefined,
  owned: boolean,
  granted: boolean,
): DependentStatus {
  if (owned) return { kind: "owned", text: "owned" };
  if (granted) return { kind: "granted", text: "granted" };
  const verdicts = res ? prereqVerdicts(res) : [];
  const unmet = verdicts.find((v) => v.kind === "unmet");
  if (unmet) return { kind: "unmet", text: `${unmet.mark} ${unmet.text}` };
  const manual = verdicts.find((v) => v.kind === "manual");
  if (manual) return { kind: "manual", text: `${manual.mark} ${manual.text}` };
  return { kind: "met", text: "✓" };
}
