import type { AbilityId } from "@pf1/schema";
import { ABILITY_IDS } from "@pf1/schema";

import { NumberField } from "../builder/NumberField.js";
import { Panel } from "../builder/Panel.js";
import { Explainer } from "../Explainer.js";
import { DropletIcon } from "../icons.js";
import {
  abilityZeroWarnings,
  activeAbilityAfflictions,
  disabledByDamageLabel,
  getNegativeLevels,
  isDisabledByDamage,
  negLevelDeathWarning,
  setAbilityAffliction,
  setNegativeLevels,
  totalNegativeLevels,
  type AbilityAfflictionKind,
} from "../../model/afflictions.js";
import { ABILITY_NAMES, signed } from "../../model/names.js";
import type { BuilderProps } from "../builder/types.js";
import { AddAbilityAffliction, AfflictionList } from "./AbilityAfflictionControls.js";

/**
 * Ability damage/drain/penalty + negative levels. Numbers themselves are
 * computed by the engine (`@pf1/engine` collect.ts); this panel only edits
 * `doc.live.*` and surfaces the RAW thresholds the engine deliberately doesn't
 * model as warnings: ability damage reaching the current score
 * (unconsciousness), negative levels reaching Hit Dice (death), and — any
 * derived ability total dropping to 0 or below (its own per-ability RAW
 * effect; Con's is death, enforced separately by `hpState` in `model/hp.ts`).
 *
 * Ability damage heals 1 point per ability per day of rest, applied by the
 * New Day action (`model/rest.ts` `restNewDay` → `restAbilityDamage`); drain
 * and penalties are left alone. Anything New Day doesn't cover (multiple
 * recoveries at once, a corrected value) is adjusted by hand through the
 * per-ability stepper, the same − control that clears it entirely.
 */
export function AfflictionsPanel({ doc, sheet, update }: BuilderProps) {
  const active = activeAbilityAfflictions(doc);
  const negLevels = getNegativeLevels(doc);
  const totalNeg = totalNegativeLevels(doc);
  const anyActive = active.length > 0 || totalNeg > 0;

  const disabledAbilities = ABILITY_IDS.filter((id) => isDisabledByDamage(doc, sheet, id));
  const dying = negLevelDeathWarning(doc, sheet);
  const zeroAbilities = abilityZeroWarnings(sheet);

  const setAffliction = (kind: AbilityAfflictionKind, ability: AbilityId, n: number) =>
    update((d) => setAbilityAffliction(d, kind, ability, n));

  return (
    <Panel
      title="Afflictions"

      icon={<DropletIcon />}
      storageKey="panel:Afflictions"
      defaultCollapsed
      right={
        anyActive ? (
          <span className="hint">{active.length + (totalNeg > 0 ? 1 : 0)} active</span>
        ) : undefined
      }
    >
      {!anyActive ? (
        <div className="empty">
          No ability damage/drain/penalty or negative levels. Add one below.
        </div>
      ) : (
        <AfflictionList active={active} onChange={setAffliction} />
      )}

      {(disabledAbilities.length > 0 || zeroAbilities.length > 0 || dying) && (
        <ul className="cond-notes affliction-warnings">
          {disabledAbilities.map((id) => (
            <li key={id} className="affliction-warn">
              <b>{ABILITY_NAMES[id]} damage</b> has reached the current score:{" "}
              {disabledByDamageLabel(id)}.
            </li>
          ))}
          {zeroAbilities.map(({ ability, effect }) => (
            <li key={`zero-${ability}`} className="affliction-warn">
              <b>{ABILITY_NAMES[ability]}</b> has dropped to 0 or below: the character is {effect}{" "}
              (PF1 RAW).
            </li>
          ))}
          {dying ? (
            <li className="affliction-warn">
              <b>Negative levels</b> ({totalNeg}) have reached the character's Hit Dice: the
              character dies (PF1 RAW).
            </li>
          ) : null}
        </ul>
      )}

      <h4 className="tracker-sub">Negative levels</h4>
      <div className="res-row affliction-neglevels">
        <label className="hp-inline">
          <span>Temporary</span>
          <NumberField
            className="num"
            size={3}
            value={negLevels.temporary}
            min={0}
            onCommit={(n) => update((d) => setNegativeLevels(d, "temporary", n))}
            aria-label="Temporary negative levels"
          />
        </label>
        <label className="hp-inline">
          <span>Permanent</span>
          <NumberField
            className="num"
            size={3}
            value={negLevels.permanent}
            min={0}
            onCommit={(n) => update((d) => setNegativeLevels(d, "permanent", n))}
            aria-label="Permanent negative levels"
          />
        </label>
        {totalNeg > 0 ? (
          <span className="hint">
            {signed(-totalNeg)} attack/saves/skills, {signed(-5 * totalNeg)} max HP
          </span>
        ) : null}
      </div>
      <Explainer title="How temporary negative levels clear">
        <p className="hint">
          Temporary negative levels allow a Fortitude save to remove each one 24h after being gained
          (no timer is tracked here, remove them yourself once saved off).
        </p>
      </Explainer>

      <h4 className="tracker-sub">Add an ability affliction</h4>
      <AddAbilityAffliction active={active} onAdd={setAffliction} />
    </Panel>
  );
}
