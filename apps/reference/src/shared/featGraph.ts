/** Resolved feat-only requirements, keyed by the feat's Reference URL id. */
export interface EncodedFeatGraph {
  v: 2;
  prerequisites: Record<string, FeatRequirements>;
}

interface FeatRequirements {
  required?: string[];
  anyOf?: string[][];
}

/** One direct dependent, with the kind of relationship it has to the prerequisite. */
export interface FeatDependent {
  id: string;
  kind: "required" | "anyOf";
}

export interface FeatGraph {
  prerequisites: ReadonlyMap<string, FeatRequirements>;
  dependents: ReadonlyMap<string, readonly FeatDependent[]>;
}

export function decodeFeatGraph(encoded: EncodedFeatGraph): FeatGraph {
  const prerequisites = new Map(Object.entries(encoded.prerequisites));
  const dependents = new Map<string, FeatDependent[]>();
  const add = (prerequisite: string, id: string, kind: FeatDependent["kind"]) => {
    const edges = dependents.get(prerequisite);
    if (edges) edges.push({ id, kind });
    else dependents.set(prerequisite, [{ id, kind }]);
  };

  for (const [id, { required, anyOf }] of prerequisites) {
    const linked = new Set(required);
    for (const ref of linked) add(ref, id, "required");
    // A feat can occur in more than one group. Its reverse link is only listed once.
    for (const group of anyOf ?? []) {
      for (const ref of group) {
        if (linked.has(ref)) continue;
        linked.add(ref);
        add(ref, id, "anyOf");
      }
    }
  }
  return { prerequisites, dependents };
}
