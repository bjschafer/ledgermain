import type { PrecisionRider } from "@pf1/schema";

import {
  precisionChipLabel,
  precisionRollFormula,
  precisionSourceLines,
} from "../model/precisionDisplay.js";
import { CopyButton } from "./CopyButton.js";
import { InfoTip } from "./InfoTip.js";

/**
 * The "Precision" row under an attack line: one chip per rider kind, with the
 * trigger beside it and a copy button for the combined roll. Never part of the
 * damage seal: whether the trigger holds is the GM's call.
 */
export function PrecisionRiders({
  name,
  riders,
  damageDice,
  damageBonus,
}: {
  name: string;
  riders: readonly PrecisionRider[];
  damageDice: string | undefined;
  damageBonus: number;
}) {
  return (
    <div className="weapon-attack-bypass weapon-attack-precision">
      <span className="weapon-attack-bypass-label">Precision</span>
      {riders.map((rider) => (
        <span key={rider.kind} className="precision-rider">
          <InfoTip
            className="prof-chip precision-chip"
            content={
              <>
                {rider.notes.map((note) => (
                  <span key={note} className="precision-tip-line">
                    {note}
                  </span>
                ))}
                {precisionSourceLines(rider).map((line) => (
                  <span key={line} className="precision-tip-line precision-tip-source">
                    {line}
                  </span>
                ))}
              </>
            }
          >
            {precisionChipLabel(rider)}
          </InfoTip>
          <span className="precision-trigger">{rider.trigger}</span>
          <CopyButton
            text={precisionRollFormula(damageDice, damageBonus, rider)}
            label={`${name} damage with ${rider.label.toLowerCase()}`}
          />
        </span>
      ))}
    </div>
  );
}
