import { useState } from "react";

import {
  FAMILIAR_FEATURE_LABELS,
  familiarArchetypeContext,
  type FamiliarArchetype,
} from "@pf1/engine";
import type { CharacterDoc, FamiliarArchetypePick, RefData } from "@pf1/schema";

import {
  addFamiliarArchetype,
  familiarArchetypeOptions,
  familiarHasOwnSkillRanks,
  familiarSkillRankBudget,
  removeFamiliarArchetype,
  setFamiliarArchetypeChoice,
  setFamiliarSkillRank,
} from "../../model/familiar.js";
import { SKILL_NAMES } from "../../model/names.js";
import { ChoiceBrowseHead } from "./ChoiceSummary.js";
import { NumberField } from "./NumberField.js";

type Updater = (fn: (doc: CharacterDoc) => CharacterDoc) => void;

interface FamiliarArchetypePickerProps {
  doc: CharacterDoc;
  refData: RefData;
  update: Updater;
}

function tradesLine(archetype: FamiliarArchetype): string {
  const parts: string[] = [];
  if (archetype.replaces.length > 0)
    parts.push(`Replaces ${archetype.replaces.map((k) => FAMILIAR_FEATURE_LABELS[k]).join(", ")}`);
  if (archetype.alters.length > 0)
    parts.push(`Alters ${archetype.alters.map((k) => FAMILIAR_FEATURE_LABELS[k]).join(", ")}`);
  return parts.join(". ");
}

/**
 * Familiar archetypes on the tracked familiar: the applied ones with their
 * sub-choices (and the sage's own skill ranks), plus a browsable catalog.
 * Overlapping archetypes, species restrictions, and a missing required feat
 * block the pick; prose requirements only warn.
 */
export function FamiliarArchetypePicker({ doc, refData, update }: FamiliarArchetypePickerProps) {
  const [browsing, setBrowsing] = useState(false);
  const familiar = doc.build.familiar;
  if (!familiar) return null;
  const options = familiarArchetypeOptions(doc, refData);
  const picks = familiar.archetypes ?? [];
  const ownRanks = familiarHasOwnSkillRanks(doc);
  const budget = familiarSkillRankBudget(doc);

  return (
    <div className="familiar-archetypes">
      <h4 className="tracker-sub">Familiar archetypes</h4>
      {picks.map((pick) => {
        const option = options.find((o) => o.archetype.id === pick.id);
        if (!option) return null;
        return (
          <AppliedArchetype
            key={pick.id}
            doc={doc}
            pick={pick}
            archetype={option.archetype}
            warnings={option.warnings}
            update={update}
          />
        );
      })}

      {ownRanks && (
        <div className="familiar-own-ranks">
          <span className={`hint${budget.spent > budget.total ? " warn-over" : ""}`}>
            Familiar's own skill ranks: {budget.spent} / {budget.total} (at most{" "}
            {budget.maxPerSkill} in one skill)
          </span>
          <div className="familiar-skill-grid">
            {Object.entries(SKILL_NAMES).map(([id, name]) => (
              <div key={id} className="companion-skill-rank-row">
                <span className="fs-name">{name}</span>
                <NumberField
                  size={3}
                  value={familiar.skillRanks?.[id] ?? 0}
                  min={0}
                  max={budget.maxPerSkill}
                  commitOnChange
                  onCommit={(n) => update((d) => setFamiliarSkillRank(d, id, n))}
                  aria-label={`Familiar ${name} ranks`}
                />
              </div>
            ))}
          </div>
        </div>
      )}

      {!browsing ? (
        <div className="class-add-row">
          <button type="button" className="btn-ghost" onClick={() => setBrowsing(true)}>
            {picks.length > 0 ? "Add another archetype" : "Add an archetype"}
          </button>
        </div>
      ) : (
        <>
          <ChoiceBrowseHead title="Add an archetype" onClose={() => setBrowsing(false)}>
            Two archetypes combine only when they don't change the same ability.
          </ChoiceBrowseHead>
          <div className="scroll">
            {options.map((o) => (
              <div
                key={o.archetype.id}
                className={`pick-row${o.selected ? " is-selected" : ""}${o.blocked ? " is-unqualified" : ""}`}
              >
                <div className="pmain">
                  <div className="pname">{o.archetype.name}</div>
                  <div className="preq">
                    <span className="desc-text">{o.archetype.summary}</span>
                  </div>
                  <div className="preq">
                    <span className="desc-text">{tradesLine(o.archetype)}</span>
                  </div>
                  {o.archetype.requirement && (
                    <div className="preq">
                      <span className="desc-text">{o.archetype.requirement}</span>
                    </div>
                  )}
                  {(o.blocked || o.warnings.length > 0) && (
                    <div className="preq">
                      <span className="desc-text familiar-prereq-warning">
                        {[o.blocked, ...o.warnings].filter(Boolean).join(". ")}
                      </span>
                    </div>
                  )}
                </div>
                <button
                  type="button"
                  className="pick-btn"
                  disabled={!o.selected && o.blocked !== undefined}
                  onClick={() =>
                    update((d) =>
                      o.selected
                        ? removeFamiliarArchetype(d, o.archetype.id)
                        : addFamiliarArchetype(d, refData, o.archetype.id),
                    )
                  }
                >
                  {o.selected ? "Remove" : "Add"}
                </button>
              </div>
            ))}
          </div>
        </>
      )}
    </div>
  );
}

function AppliedArchetype({
  doc,
  pick,
  archetype,
  warnings,
  update,
}: {
  doc: CharacterDoc;
  pick: FamiliarArchetypePick;
  archetype: FamiliarArchetype;
  warnings: string[];
  update: Updater;
}) {
  const ctx = familiarArchetypeContext(doc, pick);
  const choices = ctx ? (archetype.choices?.(ctx) ?? []) : [];
  return (
    <div className="familiar-archetype-applied">
      <div className="familiar-fields">
        <span className="pname">{archetype.name}</span>
        {choices.map((choice) => (
          <select
            key={choice.key}
            value={pick.choices?.[choice.key] ?? ""}
            onChange={(e) =>
              update((d) =>
                setFamiliarArchetypeChoice(
                  d,
                  archetype.id,
                  choice.key,
                  e.target.value || undefined,
                ),
              )
            }
            aria-label={`${archetype.name} ${choice.label}`}
          >
            <option value="">{choice.label}…</option>
            {choice.kind === "skill"
              ? Object.entries(SKILL_NAMES).map(([id, name]) => (
                  <option key={id} value={id}>
                    {name}
                  </option>
                ))
              : choice.options.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
          </select>
        ))}
        <button
          type="button"
          className="btn-ghost"
          onClick={() => update((d) => removeFamiliarArchetype(d, archetype.id))}
        >
          Remove
        </button>
      </div>
      <p className="hint familiar-effect">{tradesLine(archetype)}.</p>
      {warnings.length > 0 && <p className="hint familiar-prereq-warning">{warnings.join(". ")}</p>}
    </div>
  );
}
