import type { AbilityId, CharacterDoc } from "@pf1/schema";

import {
  activeCreatureAfflictions,
  creatureAfflictionWarnings,
  disabledByDamageLabel,
  setCreatureAbilityAffliction,
  type AbilityAfflictionKind,
} from "../../model/afflictions.js";
import type { CreatureBuildKey } from "../../model/creatureChanges.js";
import { ABILITY_NAMES } from "../../model/names.js";
import type { BuilderProps } from "../builder/types.js";
import { AddAbilityAffliction, AfflictionList } from "./AbilityAfflictionControls.js";

/**
 * A tracked creature's own ability damage, drain and penalty, edited in place
 * on its tracker panel. The engine applies them to the creature's stat block;
 * this section only edits `live.<creature>` and voices the RAW thresholds.
 */
export function CreatureAfflictions({
  doc,
  update,
  creatureKey,
  name,
  abilities,
}: {
  doc: CharacterDoc;
  update: BuilderProps["update"];
  creatureKey: CreatureBuildKey;
  name: string;
  abilities: Readonly<Record<AbilityId, { score: number }>>;
}) {
  const active = activeCreatureAfflictions(doc, creatureKey);
  const { disabled, zero } = creatureAfflictionWarnings(doc, creatureKey, abilities);
  const setAffliction = (kind: AbilityAfflictionKind, ability: AbilityId, n: number) =>
    update((d) => setCreatureAbilityAffliction(d, creatureKey, kind, ability, n));

  return (
    <div className="creature-afflictions">
      <h4 className="tracker-sub">Ability damage</h4>
      {active.length > 0 && <AfflictionList active={active} onChange={setAffliction} />}
      {(disabled.length > 0 || zero.length > 0) && (
        <ul className="cond-notes affliction-warnings">
          {disabled.map((id) => (
            <li key={id} className="affliction-warn">
              <b>{ABILITY_NAMES[id]} damage</b> has reached the current score:{" "}
              {disabledByDamageLabel(id)}.
            </li>
          ))}
          {zero.map(({ ability, effect }) => (
            <li key={`zero-${ability}`} className="affliction-warn">
              <b>{ABILITY_NAMES[ability]}</b> has dropped to 0 or below: {name} is {effect}.
            </li>
          ))}
        </ul>
      )}
      <AddAbilityAffliction active={active} onAdd={setAffliction} />
    </div>
  );
}
