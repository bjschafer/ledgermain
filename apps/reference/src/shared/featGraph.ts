/**
 * The wire shape of `ref/feat-graph.json`: the inverse of the feats' resolved
 * prerequisite refs, fetched only by feat pages (and #263's requires filter),
 * never baked into the startup index. Keyed by prerequisite URL id; each list
 * holds the direct dependents' URL ids.
 */
export interface FeatGraph {
  v: 1;
  /** Feats that require the key feat outright (AND). */
  required: Record<string, string[]>;
  /** Feats that name the key feat inside an "any one of" group (OR). */
  anyOf: Record<string, string[]>;
}

/** One direct dependent, with the kind of relationship it has to the prerequisite. */
export interface FeatDependent {
  id: string;
  kind: "required" | "anyOf";
}

/**
 * Direct dependents of a feat: the AND requirements first, then the OR
 * alternatives. One hop only; a dependent's own dependents live on its page,
 * so a cycle in the data can never make this recurse.
 */
export function dependentsOf(graph: FeatGraph, id: string): FeatDependent[] {
  return [
    ...(graph.required[id] ?? []).map((dep) => ({ id: dep, kind: "required" as const })),
    ...(graph.anyOf[id] ?? []).map((dep) => ({ id: dep, kind: "anyOf" as const })),
  ];
}
