import { useState } from "react";

import { detailHref } from "../hooks/useHashRoute.js";
import type { FeatDependent, FeatGraph } from "../shared/featGraph.js";

const BRANCH_PREVIEW = 10;

type Direction = "prerequisites" | "dependents";
type Node = string | FeatDependent;

interface TreeData {
  graph: FeatGraph;
  names: ReadonlyMap<string, string>;
}

interface BranchProps {
  tree: TreeData;
  direction: Direction;
  path: readonly string[];
}

export function FeatTree({ graph, names, id, name }: TreeData & { id: string; name: string }) {
  const [explored, setExplored] = useState(false);
  const tree = { graph, names };
  return (
    <details
      className="feat-tree"
      onToggle={(event) => {
        if (event.currentTarget.open) setExplored(true);
      }}
    >
      <summary>Explore feat tree</summary>
      {explored && (
        <div className="feat-tree-body">
          <div className="feat-tree-root">{name}</div>
          <p className="feat-tree-note">
            Only linked feats are shown. Open any feat for its full requirements.
          </p>
          <div className="feat-tree-branches">
            {graph.prerequisites.has(id) && (
              <section>
                <h2>Prerequisite feats</h2>
                <TreeBranch tree={tree} direction="prerequisites" path={[id]} />
              </section>
            )}
            {graph.dependents.has(id) && (
              <section>
                <h2>Leads to</h2>
                <TreeBranch tree={tree} direction="dependents" path={[id]} />
              </section>
            )}
          </div>
        </div>
      )}
    </details>
  );
}

function TreeBranch(props: BranchProps) {
  const { tree, direction, path } = props;
  const id = path[path.length - 1]!;
  const indent = path.length <= 5 ? "feat-tree-branch" : undefined;
  if (direction === "dependents") {
    const nodes = tree.graph.dependents.get(id)!;
    return (
      <div className={indent}>
        <TreeList {...props} nodes={nodes} />
      </div>
    );
  }

  const { required, anyOf } = tree.graph.prerequisites.get(id)!;
  return (
    <div className={indent}>
      {required && (
        <div className="feat-tree-group">
          <p>All required</p>
          <TreeList {...props} nodes={required} />
        </div>
      )}
      {anyOf?.map((group, index) => (
        <div className="feat-tree-group" key={index}>
          <p>Any one of these</p>
          <TreeList {...props} nodes={group} />
        </div>
      ))}
    </div>
  );
}

function TreeList({ nodes, ...props }: BranchProps & { nodes: readonly Node[] }) {
  const [showAll, setShowAll] = useState(false);
  const hasMore = nodes.length > BRANCH_PREVIEW;
  const rows = (from: number, to: number) => {
    const result = [];
    for (let i = from; i < to; i++) {
      const node = nodes[i]!;
      const id = typeof node === "string" ? node : node.id;
      result.push(
        <TreeNode
          key={id}
          {...props}
          id={id}
          optional={typeof node !== "string" && node.kind === "anyOf"}
        />,
      );
    }
    return result;
  };
  return (
    <ul className="feat-tree-list">
      {rows(0, Math.min(nodes.length, BRANCH_PREVIEW))}
      {hasMore && (
        <li>
          <button
            type="button"
            className="feat-tree-more"
            aria-expanded={showAll}
            onClick={() => setShowAll(!showAll)}
          >
            {showAll ? "Show fewer" : `Show ${nodes.length - BRANCH_PREVIEW} more`}
          </button>
          {showAll && <ul className="feat-tree-list">{rows(BRANCH_PREVIEW, nodes.length)}</ul>}
        </li>
      )}
    </ul>
  );
}

function TreeNode({ id, optional, ...props }: BranchProps & { id: string; optional: boolean }) {
  const { tree, direction, path } = props;
  const [expanded, setExpanded] = useState(false);
  const name = tree.names.get(id)!;
  const loops = path.includes(id);
  const expandable = !loops && tree.graph[direction].has(id);
  const branch = direction === "prerequisites" ? "prerequisites" : "follow-on feats";
  return (
    <li>
      <div className="feat-tree-node">
        <a href={detailHref("feats", id)}>{name}</a>
        {optional && <span className="feat-tree-tag">Uses parent as an option</span>}
        {loops && <span className="feat-tree-tag">Already on this branch</span>}
        {expandable && (
          <button
            type="button"
            className="feat-tree-toggle"
            aria-expanded={expanded}
            aria-label={`${expanded ? "Collapse" : "Expand"} ${branch} for ${name}`}
            onClick={() => setExpanded(!expanded)}
          >
            <span aria-hidden="true">›</span>
          </button>
        )}
      </div>
      {expanded && <TreeBranch {...props} path={[...path, id]} />}
    </li>
  );
}
