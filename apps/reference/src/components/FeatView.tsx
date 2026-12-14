import type { ClassLevelPrereqAlternative, Feat } from "@pf1/schema";
import { useEffect, useMemo, useState } from "react";

import { loadFeatGraph } from "../data/loader.js";
import { detailHref } from "../hooks/useHashRoute.js";
import { dependentsOf, type FeatGraph } from "../shared/featGraph.js";
import type { RefIndex } from "../shared/indexCodec.js";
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

/**
 * Direct dependents of this feat, as links into their own pages. The graph is
 * fetched here rather than with the index, so only feat readers pay for it.
 * One hop only: the next hop lives on the dependent's own page, which keeps a
 * cycle in the data from ever recursing.
 */
function FeatDependents({ feat, index }: { feat: Feat; index: RefIndex }) {
  const [graph, setGraph] = useState<FeatGraph | null>(null);
  const [showAll, setShowAll] = useState(false);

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

  // The graph carries ids only; the index already holds every feat's name.
  const featNames = useMemo(() => {
    const names = new Map<string, string>();
    for (const entry of index.entries) {
      if (entry.collection === "feats" && entry.anchor === undefined) {
        names.set(entry.id, entry.name);
      }
    }
    return names;
  }, [index]);

  if (!graph) return null;
  const dependents = dependentsOf(graph, feat.id)
    .map((dep) => ({ ...dep, name: featNames.get(dep.id) ?? dep.id }))
    .sort((a, b) =>
      a.kind === b.kind ? a.name.localeCompare(b.name) : a.kind === "required" ? -1 : 1,
    );
  if (dependents.length === 0) return null;
  const shown = showAll ? dependents : dependents.slice(0, DEPENDENTS_SHOWN);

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

export function FeatView({
  feat,
  index,
  dependents = true,
}: {
  feat: Feat;
  index: RefIndex;
  /** Off on a print card: a link list and its Show all button mean nothing on paper. */
  dependents?: boolean;
}) {
  const p = feat.prerequisites;
  const abilities = p.abilities.map((a) => `${ABILITY_LABEL[a.ability] ?? a.ability} ${a.min}`);
  const skills = p.skills.map((s) => s.raw);
  const classLevels = (p.classLevels ?? []).map((group) =>
    classLevelLabel(index.classNames, group),
  );

  return (
    <>
      {feat.tags.length > 0 && <p className="detail-sub">{feat.tags.join(" · ")}</p>}

      <div className="rows">
        <Row label="Race">{p.races?.length ? p.races.join(" or ") : null}</Row>
        <Row label="Abilities">{abilities.length > 0 ? abilities.join(", ") : null}</Row>
        <Row label="Base attack">{p.bab !== undefined ? `+${p.bab}` : null}</Row>
        <Row label="Caster level">{p.casterLevel !== undefined ? `${p.casterLevel}` : null}</Row>
        <Row label="Character level">
          {p.characterLevel !== undefined ? `${p.characterLevel}` : null}
        </Row>
        <Row label="Caster type">{p.casterType ? `${p.casterType} spells` : null}</Row>
        <Row label="Class level">{classLevels.length > 0 ? classLevels.join(" and ") : null}</Row>
        <Row label="Skills">{skills.length > 0 ? skills.join(", ") : null}</Row>
        <Row label="Feats">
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
          <Row key={gi} label="Feats (any one)">
            {group.map((ref, i) => (
              <span key={ref.id}>
                {i > 0 && " or "}
                <a href={detailHref("feats", ref.id)}>{ref.name}</a>
              </span>
            ))}
          </Row>
        ))}
      </div>

      {p.prereqText && (
        <p className="muted-note">
          <span className="muted-note-label">As printed:</span> {p.prereqText}
        </p>
      )}

      {dependents && <FeatDependents feat={feat} index={index} />}

      <Description html={feat.description} />
      <Sources sources={feat.sources} />
    </>
  );
}
