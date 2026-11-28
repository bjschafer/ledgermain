import { useState } from "react";

import type { AbilityId } from "@pf1/schema";
import { ABILITY_IDS } from "@pf1/schema";

import { NumberField } from "../builder/NumberField.js";
import {
  afflictionEffectLabel,
  type AbilityAfflictionKind,
  type ActiveAbilityAffliction,
} from "../../model/afflictions.js";
import { ABILITY_ABBR, ABILITY_NAMES } from "../../model/names.js";

const KINDS: readonly AbilityAfflictionKind[] = ["damage", "drain", "penalty"];

const KIND_LABEL: Record<AbilityAfflictionKind, string> = {
  damage: "Damage",
  drain: "Drain",
  penalty: "Penalty",
};

// PF1 Core Rulebook, Glossary (Ability Score Damage, Penalty, and Drain).
const KIND_HINT: Record<AbilityAfflictionKind, string> = {
  damage: "−1 to the modifier per 2 points. Heals 1 point per day of rest.",
  drain: "Lowers the score itself. Only restoration magic brings it back.",
  penalty: "−1 to the modifier per 2 points. Ends when its source does.",
};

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
              {kind} · {afflictionEffectLabel(kind, points)}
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

/**
 * Kind, ability and points for one affliction. Adding to an ability that
 * already has that kind tracked stacks onto it, the way a second hit does.
 */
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
  const amount = Number.isNaN(points) ? 1 : points;
  const existing = active.find((a) => a.ability === ability && a.kind === kind)?.points ?? 0;

  return (
    <div className="affliction-picker">
      <div className="chips affliction-kinds" role="group" aria-label="Kind">
        {KINDS.map((k) => (
          <button
            key={k}
            type="button"
            className="chip"
            aria-pressed={kind === k}
            onClick={() => setKind(k)}
          >
            {KIND_LABEL[k]}
          </button>
        ))}
      </div>
      <div className="chips affliction-abilities" role="group" aria-label="Ability">
        {ABILITY_IDS.map((id) => (
          <button
            key={id}
            type="button"
            className="chip"
            aria-pressed={ability === id}
            aria-label={ABILITY_NAMES[id]}
            onClick={() => setAbility(id)}
          >
            {ABILITY_ABBR[id]}
          </button>
        ))}
      </div>
      <div className="res-add">
        <NumberField
          className="num"
          size={3}
          value={points}
          min={1}
          commitOnChange
          onCommit={(n) => setPoints(n)}
          aria-label="Points"
        />
        <button
          type="button"
          className="pick-btn add"
          onClick={() => {
            onAdd(kind, ability, existing + amount);
            setPoints(1);
          }}
        >
          Add {amount} {ABILITY_NAMES[ability]} {kind}
        </button>
      </div>
      <p className="hint">{KIND_HINT[kind]}</p>
    </div>
  );
}
