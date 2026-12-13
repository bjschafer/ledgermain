import type { FeatPrerequisites } from "./refdata.js";

/**
 * One resolved feat prerequisite. `required` is a member of the AND list
 * (`prerequisites.feats`); `anyOf` is one alternative inside an "any one of
 * these" group (`prerequisites.featsAnyOf`).
 */
export interface FeatPrereqEdge {
  id: string;
  name: string;
  kind: "required" | "anyOf";
}

/**
 * Flattens a feat's resolved feat references into edges, keeping AND
 * requirements and OR alternatives distinct so a consumer never reads an
 * alternative as a hard requirement. `prereqText` never becomes an edge: prose
 * is a manual check, not a resolved relationship.
 */
export function featPrereqEdges(prerequisites: FeatPrerequisites): FeatPrereqEdge[] {
  const edges: FeatPrereqEdge[] = prerequisites.feats.map((ref) => ({
    id: ref.id,
    name: ref.name,
    kind: "required",
  }));
  for (const group of prerequisites.featsAnyOf ?? []) {
    for (const ref of group) edges.push({ id: ref.id, name: ref.name, kind: "anyOf" });
  }
  return edges;
}
