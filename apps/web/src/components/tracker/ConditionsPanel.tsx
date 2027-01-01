import { useState } from "react";

import { Panel } from "../builder/Panel.js";
import {
  conditionImmunityFor,
  conditionRoundsLeft,
  hasCondition,
  setConditionRounds,
  supersedingCondition,
  toggleCondition,
} from "../../model/conditions.js";
import { isBleeding, ongoingLabel, ongoingOf, stopBleeding } from "../../model/ongoingDamage.js";
import { extractOngoing } from "../../model/ongoingInput.js";
import { showToast } from "../../state/toast.js";
import { AlertTriangleIcon } from "../icons.js";
import { TipButton } from "../InfoTip.js";
import { ConditionChips } from "./ConditionChips.js";
import { startOngoing } from "./OngoingDamage.js";
import type { BuilderProps } from "../builder/types.js";

const BLEED_SUMMARY =
  "Takes damage each time you advance the round, until a DC 15 Heal check or magical healing stops it.";

/** Toggle the core PF1 conditions; the sheet's numbers update live via compute(). */
export function ConditionsPanel({ doc, sheet, update }: BuilderProps) {
  const [askingBleed, setAskingBleed] = useState(false);
  const bleeding = isBleeding(doc);
  const active = doc.live.conditions.length + (bleeding ? 1 : 0);

  return (
    <Panel
      title="Conditions"
      icon={<AlertTriangleIcon />}
      storageKey="panel:Conditions"
      right={<span className="hint">{active} active</span>}
    >
      <ConditionChips
        isActive={(id) => hasCondition(doc, id)}
        supersededBy={(id) => supersedingCondition(doc, id)}
        onToggle={(id) => update((d) => toggleCondition(d, id))}
        immunityFor={(id) => conditionImmunityFor(sheet, id)}
        rounds={{
          get: (id) => conditionRoundsLeft(doc, id),
          set: (id, n) => update((d) => setConditionRounds(d, id, n)),
        }}
        emptyText="No conditions. Toggle one to see the sheet recompute."
        extraChip={
          <TipButton
            className="chip cond"
            aria-pressed={bleeding}
            aria-expanded={bleeding ? undefined : askingBleed}
            title={BLEED_SUMMARY}
            onClick={() => {
              if (bleeding) update(stopBleeding);
              else setAskingBleed((open) => !open);
            }}
          >
            Bleeding
          </TipButton>
        }
        extraNote={
          bleeding ? (
            <li>
              <div className="cond-note-text">
                <b>Bleeding.</b>{" "}
                {ongoingOf(doc)
                  .filter((entry) => entry.bleed)
                  .map(ongoingLabel)
                  .join(", ")}
                . {BLEED_SUMMARY}
              </div>
            </li>
          ) : askingBleed ? (
            <BleedForm
              onStart={(text) => {
                const { ongoing } = extractOngoing(`bleed ${text}`);
                if (ongoing.length === 0) return;
                const started = startOngoing(doc, sheet, ongoing);
                update(() => started.doc);
                showToast({ message: started.message });
                setAskingBleed(false);
              }}
            />
          ) : undefined
        }
      />
    </Panel>
  );
}

/** Bleed is the one condition that needs a number, so its chip asks for it. */
function BleedForm({ onStart }: { onStart: (text: string) => void }) {
  const [text, setText] = useState("");
  const valid = extractOngoing(`bleed ${text}`).ongoing.length > 0;
  return (
    <li>
      <form
        className="bleed-form"
        onSubmit={(e) => {
          e.preventDefault();
          onStart(text);
        }}
      >
        <label>
          Bleed each round
          <input
            type="text"
            // The chip just tapped asked for exactly this number.
            autoFocus
            value={text}
            placeholder="5, 1d6 or 1 Con"
            onChange={(e) => setText(e.target.value)}
          />
        </label>
        <button type="submit" className="btn-act" disabled={!valid}>
          Start
        </button>
      </form>
    </li>
  );
}
