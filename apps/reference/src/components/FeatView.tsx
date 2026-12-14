import type { ClassLevelPrereqAlternative, Feat } from "@pf1/schema";
import { useEffect, useMemo, useState } from "react";

import { loadFeatGraph } from "../data/loader.js";
import { detailHref } from "../hooks/useHashRoute.js";
import type { FeatDependent, FeatGraph } from "../shared/featGraph.js";
import type { RefIndex } from "../shared/indexCodec.js";
import { FeatTree } from "./FeatTree.js";
import { Description, Row, Sources } from "./parts.js";

const ABILITY_LABEL: Record<string, string> = {
  str: "Str",
  dex: "Dex",
  con: "Con",
  int: "Int",
  wis: "Wis",
  cha: "Cha",
};

/** Dependents shown before the "Show all" button; Power Attack alone has 105. */
const DEPENDENTS_SHOWN = 10;

/** "Fighter level 4", "BAB +6 or Monk level 5": one class-level requirement group. */
function classLevelLabel(
  classNames: Record<string, string>,
  group: readonly ClassLevelPrereqAlternative[],
): string {
  return group
    .map((alt) =>
      "bab" in alt
        ? `BAB +${alt.bab}`
        : `${classNames[alt.classTag] ?? alt.classTag} level ${alt.level}`,
    )
    .join(" or ");
}

function FeatRelations({ feat, index }: { feat: Feat; index: RefIndex }) {
  const [graph, setGraph] = useState<FeatGraph | null>(null);

  useEffect(() => {
    let live = true;
    loadFeatGraph().then(
      (loaded) => {
        if (live) setGraph(loaded);
      },
      () => {},
    );
    return () => {
      live = false;
    };
  }, []);

  const names = useMemo(() => {
    const entries = new Map<string, string>();
    for (const entry of index.entries) {
      if (entry.collection === "feats") entries.set(entry.id, entry.name);
    }
    return entries;
  }, [index]);

  if (!graph) return null;
  const dependents = graph.dependents.get(feat.id);
  if (!dependents && !graph.prerequisites.has(feat.id)) return null;
  return (
    <>
      {dependents && <FeatDependents dependents={dependents} names={names} />}
      <FeatTree graph={graph} names={names} id={feat.id} name={feat.name} />
    </>
  );
}

function FeatDependents({
  dependents,
  names,
}: {
  dependents: readonly FeatDependent[];
  names: ReadonlyMap<string, string>;
}) {
  const [showAll, setShowAll] = useState(false);
  const sorted = useMemo(
    () =>
      dependents
        .map((dep) => ({ ...dep, name: names.get(dep.id)! }))
        .sort((a, b) =>
          a.kind === b.kind ? a.name.localeCompare(b.name) : a.kind === "required" ? -1 : 1,
        ),
    [dependents, names],
  );
  const shown = showAll ? sorted : sorted.slice(0, DEPENDENTS_SHOWN);

  return (
    <div className="rows">
      <div className="row">
        <span className="row-label">Leads to</span>
        <div className="row-value">
          <ul className="feat-dependents">
            {shown.map((dep) => (
              <li key={dep.id}>
                <a href={detailHref("feats", dep.id)}>{dep.name}</a>
              </li>
            ))}
          </ul>
          {!showAll && dependents.length > DEPENDENTS_SHOWN ? (
            <button type="button" className="feat-dependents-more" onClick={() => setShowAll(true)}>
              Show all {dependents.length}
            </button>
          ) : null}
          <p className="feat-dependents-note">Each has its own requirements; open one to check.</p>
        </div>
      </div>
    </div>
  );
}

function FeatPrerequisites({ feat, index }: { feat: Feat; index: RefIndex }) {
  const p = feat.prerequisites;
  const stats = [
    ["Race", p.races?.join(" or ")],
    [
      "Abilities",
      p.abilities.map((a) => `${ABILITY_LABEL[a.ability] ?? a.ability} ${a.min}`).join(", "),
    ],
    ["Base attack", p.bab !== undefined ? `+${p.bab}` : null],
    ["Caster level", p.casterLevel],
    ["Character level", p.characterLevel],
    ["Caster type", p.casterType ? `${p.casterType} spells` : null],
    [
      "Class level",
      p.classLevels?.map((group) => classLevelLabel(index.classNames, group)).join(" and "),
    ],
    ["Skills", p.skills.map((s) => s.raw).join(", ")],
  ] as const;
  if (
    !p.prereqText &&
    !p.feats.length &&
    !p.featsAnyOf?.length &&
    !stats.some(([, value]) => value != null && value !== "")
  ) {
    return null;
  }

  return (
    <section className="rows feat-prereqs">
      <h2 className="feat-prereq-title">Prerequisites</h2>
      {stats.map(([label, value]) => (
        <Row key={label} label={label}>
          {value}
        </Row>
      ))}
      <Row label="Required feats">
        {p.feats.length > 0
          ? p.feats.map((ref, i) => (
              <span key={ref.id}>
                {i > 0 && ", "}
                <a href={detailHref("feats", ref.id)}>{ref.name}</a>
              </span>
            ))
          : null}
      </Row>
      {(p.featsAnyOf ?? []).map((group, gi) => (
        <Row key={gi} label="Any one feat">
          {group.map((ref, i) => (
            <span key={ref.id}>
              {i > 0 && " or "}
              <a href={detailHref("feats", ref.id)}>{ref.name}</a>
            </span>
          ))}
        </Row>
      ))}

      {p.prereqText && (
        <p className="muted-note">
          <span className="muted-note-label">As printed:</span> {p.prereqText}
        </p>
      )}
    </section>
  );
}

export function FeatView({
  feat,
  index,
  dependents = true,
}: {
  feat: Feat;
  index: RefIndex;
  /** Off on a print card: linked feat relationships are only useful on screen. */
  dependents?: boolean;
}) {
  return (
    <>
      {feat.tags.length > 0 && <p className="detail-sub">{feat.tags.join(" · ")}</p>}

      <FeatPrerequisites feat={feat} index={index} />

      {dependents && <FeatRelations feat={feat} index={index} />}

      <Description html={feat.description} />
      <Sources sources={feat.sources} />
    </>
  );
}
