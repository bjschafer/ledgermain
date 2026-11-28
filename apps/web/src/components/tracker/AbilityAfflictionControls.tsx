import { useState } from "react";

import type { AbilityId } from "@pf1/schema";
import { ABILITY_IDS } from "@pf1/schema";

import { NumberField } from "../builder/NumberField.js";
import { TipButton } from "../InfoTip.js";
import type { AbilityAfflictionKind, ActiveAbilityAffliction } from "../../model/afflictions.js";
import { ABILITY_NAMES, signed } from "../../model/names.js";

const KINDS: readonly AbilityAfflictionKind[] = ["damage", "drain", "penalty"];

/** The tracked afflictions, each with a stepper and a remove button. */
export function AfflictionList({
  active,
  onChange,
}: {
  active: readonly ActiveAbilityAffliction[];
  onChange: (kind: AbilityAfflictionKind, ability: AbilityId, points: number) => void;
}) {
  return (
    <div className="res-list">
      {active.map(({ ability, kind, points }) => (
        <div key={`${kind}-${ability}`} className="res-row">
          <div className="res-main">
            <div className="res-name">{ABILITY_NAMES[ability]}</div>
            <div className="res-sub">
              {kind === "drain"
                ? `drain · score ${signed(-points)}`
                : `${kind} · ${signed(-Math.floor(points / 2))} mod`}
            </div>
          </div>
          <NumberField
            className="num"
            size={3}
            value={points}
            min={0}
            onCommit={(n) => onChange(kind, ability, n)}
            aria-label={`${ABILITY_NAMES[ability]} ${kind}`}
          />
          <button
            type="button"
            className="btn-ghost"
            onClick={() => onChange(kind, ability, 0)}
            aria-label={`remove ${ABILITY_NAMES[ability]} ${kind}`}
          >
            ✕
          </button>
        </div>
      ))}
    </div>
  );
}

/** Ability + kind + points picker that adds one new affliction. */
export function AddAbilityAffliction({
  active,
  onAdd,
}: {
  active: readonly ActiveAbilityAffliction[];
  onAdd: (kind: AbilityAfflictionKind, ability: AbilityId, points: number) => void;
}) {
  const [ability, setAbility] = useState<AbilityId>("str");
  const [kind, setKind] = useState<AbilityAfflictionKind>("damage");
  const [points, setPoints] = useState(1);
  const alreadyAdded = active.some((a) => a.ability === ability && a.kind === kind);

  return (
    <div className="res-add">
      <select
        value={ability}
        onChange={(e) => setAbility(e.target.value as AbilityId)}
        aria-label="Ability"
      >
        {ABILITY_IDS.map((id) => (
          <option key={id} value={id}>
            {ABILITY_NAMES[id]}
          </option>
        ))}
      </select>
      <select
        value={kind}
        onChange={(e) => setKind(e.target.value as AbilityAfflictionKind)}
        aria-label="Kind"
      >
        {KINDS.map((k) => (
          <option key={k} value={k}>
            {k}
          </option>
        ))}
      </select>
      <NumberField
        className="num"
        size={3}
        value={points}
        min={1}
        commitOnChange
        onCommit={(n) => setPoints(n)}
        aria-label="Points"
      />
      <TipButton
        className="pick-btn add"
        disabled={alreadyAdded}
        disabledReason="Already tracked: adjust it in the list above"
        onClick={() => {
          onAdd(kind, ability, Number.isNaN(points) ? 1 : points);
          setPoints(1);
        }}
      >
        Add
      </TipButton>
    </div>
  );
}
