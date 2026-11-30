import { useState } from "react";
import type { WitchPatronDrawback } from "@pf1/engine";
import { recordPatronDamage, setPatronBrightLight } from "../../model/witchPatronDrawbacks.js";
import { Panel } from "../builder/Panel.js";
import type { BuilderProps } from "../builder/types.js";
import { AlertTriangleIcon } from "../icons.js";

export function PatronDrawbackPanel({
  doc,
  refData,
  update,
  name,
  drawback,
}: BuilderProps & { name: string; drawback: WitchPatronDrawback }) {
  const [roll, setRoll] = useState("");
  const light = doc.live.witchPatronLight;
  const die = drawback.damageDie;
  const sacrifice = drawback.dailyReminder !== undefined;
  const paid = sacrifice && doc.live.witchPatronSacrificePaid;
  const amount = Number(roll);
  return (
    <Panel title="Patron Drawback" icon={<AlertTriangleIcon />} storageKey="panel:PatronDrawback">
      <p>
        <b>{name}</b>: {drawback.summary}
      </p>
      {drawback.dailyReroll && <p className="hint">Mark the GM's reroll under Resources.</p>}
      {drawback.lightBlindness && (
        <div className="chips">
          <button
            type="button"
            className="chip"
            aria-pressed={light?.bright ?? false}
            onClick={() =>
              update((d) => setPatronBrightLight(d, refData, !d.live.witchPatronLight?.bright))
            }
          >
            In bright light
          </button>
          {light?.blinded ? <span className="hint">Blinded for 1 round</span> : null}
          {light?.bright ? <span className="hint">Dazzled</span> : null}
        </div>
      )}
      {paid ? (
        <p className="hint">Today's sacrifice is recorded.</p>
      ) : (
        die && (
          <form
            onSubmit={(event) => {
              event.preventDefault();
              update((d) => recordPatronDamage(d, refData, amount));
              setRoll("");
            }}
          >
            <label className="field">
              <span>
                {sacrifice
                  ? "Sacrifice damage (1d6)"
                  : "Iron or steel contact damage (1d3 per round)"}
              </span>
              <input
                type="number"
                min={1}
                max={die}
                step={1}
                required
                value={roll}
                onChange={(e) => setRoll(e.target.value)}
              />
            </label>
            <button
              type="submit"
              className="btn-ghost"
              disabled={!Number.isInteger(amount) || amount < 1 || amount > die}
            >
              {sacrifice ? "Record sacrifice" : "Apply contact damage"}
            </button>
          </form>
        )
      )}
    </Panel>
  );
}
