import { useState } from "react";

import type { CharacterDoc, DerivedSheet, OngoingDamage } from "@pf1/schema";

import { NumberField } from "../builder/NumberField.js";
import { InfoTip } from "../InfoTip.js";
import type { BuilderProps } from "../builder/types.js";
import {
  addOngoing,
  advanceClock,
  clockMessage,
  ongoingImmunity,
  ongoingLabel,
  ongoingViews,
  removeOngoing,
  setOngoingRounds,
  settleRoll,
} from "../../model/ongoingDamage.js";
import type { OngoingDamageInput } from "../../model/ongoingInput.js";
import { showToast } from "../../state/toast.js";

/**
 * Advance the round clock from any control that drives it, and say what the
 * ongoing damage did: hit points just moved without anyone pressing Damage.
 */
export function runClock(
  { doc, refData, update, undoLast }: BuilderProps,
  rounds: number,
  /** Take the player to the owed roll's entry field. */
  showRolls: () => void,
): void {
  const result = advanceClock(doc, refData, rounds);
  update(() => result.doc);
  const message = clockMessage(doc, result);
  if (!message) return;
  showToast({
    message: message.text,
    action: message.owed
      ? { label: "Enter roll", onAction: showRolls }
      : undoLast && { label: "Undo", onAction: undoLast },
  });
}

/** What starting `inputs` will do, for the toast after the button that did it. */
export function startOngoing(
  doc: CharacterDoc,
  sheet: DerivedSheet,
  inputs: readonly OngoingDamageInput[],
): { doc: CharacterDoc; message: string } {
  let next = doc;
  const notes: string[] = [];
  for (const input of inputs) {
    const immunity = ongoingImmunity(input, sheet.defenses);
    if (immunity) {
      notes.push(immunity);
      continue;
    }
    const added = addOngoing(next, input);
    notes.push(
      added === next
        ? "You already have a bleed at least that bad, and they don't stack"
        : `Taking ${ongoingLabel(input)} each round, starting next round`,
    );
    next = added;
  }
  return { doc: next, message: notes.join(" · ") };
}

/** One row per ongoing effect: what it does, how long it lasts, and the way out of it. */
export function OngoingDamageList({ doc, sheet, update }: BuilderProps) {
  const views = ongoingViews(doc, sheet.defenses);
  if (views.length === 0) return null;
  return (
    <ul className="ongoing-list" aria-label="Ongoing damage">
      {views.map(({ entry, immunity, coveredBy }) => {
        const label = ongoingLabel(entry);
        const idle = immunity ?? (coveredBy && `Covered by the ${ongoingLabel(coveredBy)}`);
        return (
          <li key={entry.id} className="ongoing-row">
            <div className="ongoing-main">
              <span className="ongoing-name" data-idle={idle !== undefined}>
                <span className="num">{entry.perRound}</span>{" "}
                {label.slice(String(entry.perRound).length + 1)}
              </span>
              <span className="ongoing-when">
                {idle ?? (entry.remainingRounds === 0 ? "ended" : "each round")}
              </span>
              {entry.bleed ? (
                <InfoTip
                  className="chip-info"
                  content="Lands when you advance the round, and ignores DR. A DC 15 Heal check or any magic that heals hit points stops every bleed. Bleeds of the same kind don't stack: only the worst applies."
                >
                  ⓘ
                </InfoTip>
              ) : null}
            </div>
            {entry.remainingRounds !== 0 ? (
              <label className="cond-rounds-edit">
                <span className="hint">Rounds left</span>
                <NumberField
                  className="num"
                  size={3}
                  stepper={false}
                  allowEmpty
                  placeholder="∞"
                  value={entry.remainingRounds}
                  onCommit={(n) => update((d) => setOngoingRounds(d, entry.id, n))}
                  aria-label={`${label} rounds left`}
                />
              </label>
            ) : null}
            <button
              type="button"
              className="btn-ghost"
              aria-label={`Stop ${label}`}
              onClick={() => update((d) => removeOngoing(d, entry.id))}
            >
              Stop
            </button>
            {entry.due ? <OwedRoll entry={entry} sheet={sheet} update={update} /> : null}
          </li>
        );
      })}
    </ul>
  );
}

/** Entry for a dice effect's roll. The app never rolls, so the round waits here for the number. */
function OwedRoll({
  entry,
  sheet,
  update,
}: { entry: OngoingDamage } & Pick<BuilderProps, "sheet" | "update">) {
  const [text, setText] = useState("");
  const amount = /^\d+$/.test(text.trim()) ? Number(text) : undefined;
  const owed = entry.due ?? 0;
  return (
    <form
      className="ongoing-roll"
      onSubmit={(e) => {
        e.preventDefault();
        if (amount === undefined) return;
        update((d) => settleRoll(d, sheet, entry.id, amount));
        setText("");
      }}
    >
      <label>
        Roll {entry.perRound}
        {owed > 1 ? ` (${owed} rolls to enter, one at a time)` : ""}
        <input
          type="text"
          inputMode="numeric"
          className="num"
          value={text}
          onChange={(e) => setText(e.target.value)}
          aria-label={`${ongoingLabel(entry)} roll`}
        />
      </label>
      <button type="submit" className="btn-act dmg" disabled={amount === undefined}>
        Take
      </button>
    </form>
  );
}
