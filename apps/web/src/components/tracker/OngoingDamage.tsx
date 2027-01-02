import { useState } from "react";

import type { OngoingDamage } from "@pf1/schema";

import { NumberField } from "../builder/NumberField.js";
import { InfoTip, TipButton } from "../InfoTip.js";
import type { BuilderProps } from "../builder/types.js";
import {
  addOngoing,
  advanceClock,
  clockMessage,
  defensesOf,
  isBleeding,
  ongoingImmunity,
  ongoingLabel,
  ongoingOf,
  ongoingViews,
  removeOngoing,
  setOngoingRounds,
  settleRoll,
  stopBleeding,
  type OngoingTarget,
} from "../../model/ongoingDamage.js";
import { extractOngoing, type OngoingDamageInput } from "../../model/ongoingInput.js";
import { requestJump } from "../../state/navigation.js";
import { showToast } from "../../state/toast.js";
import { ConditionChips, type ConditionChipsProps } from "./ConditionChips.js";

const CREATURE_SECTION: Record<Exclude<OngoingTarget, "self">, string> = {
  familiar: "play-familiar",
  animalCompanion: "play-companion",
  phantom: "play-phantom",
  eidolon: "play-eidolon",
};

/** Whose ongoing damage a control edits. `name` is set for a creature, absent for the character. */
export interface OngoingProps extends Pick<BuilderProps, "doc" | "refData" | "sheet" | "update"> {
  target: OngoingTarget;
  name?: string;
}

/**
 * Advance the round clock from any control that drives it, and say what the
 * ongoing damage did: hit points just moved without anyone pressing Damage.
 */
export function runClock(
  { doc, refData, update, undoLast }: BuilderProps,
  rounds: number,
  /** Take the player to the character's own owed roll. */
  showRolls: () => void,
): void {
  const result = advanceClock(doc, refData, rounds);
  update(() => result.doc);
  const message = clockMessage(doc, result);
  if (!message) return;
  const { text, owedBy } = message;
  showToast({
    message: text,
    action: owedBy
      ? {
          label: "Enter roll",
          onAction: () => {
            if (owedBy === "self") showRolls();
            else requestJump({ mode: "play", section: CREATURE_SECTION[owedBy] });
          },
        }
      : undoLast && { label: "Undo", onAction: undoLast },
  });
}

/** Start `inputs` on the target, with what to tell the player about it. */
export function startOngoing(
  { doc, refData, sheet, target, name }: Omit<OngoingProps, "update">,
  inputs: readonly OngoingDamageInput[],
): { doc: BuilderProps["doc"]; message: string } {
  if (inputs.length === 0) return { doc, message: "" };
  const defenses = defensesOf(doc, refData, sheet, target);
  let next = doc;
  const notes: string[] = [];
  for (const input of inputs) {
    const immunity = ongoingImmunity(input, defenses);
    if (immunity) {
      notes.push(name ? `${name}: ${immunity}` : immunity);
      continue;
    }
    const added = addOngoing(next, input, target);
    notes.push(
      added === next
        ? `${name ? `${name} already has` : "You already have"} a bleed at least that bad, and they don't stack`
        : `${name ? `${name} is taking` : "Taking"} ${ongoingLabel(input)} each round, starting next round`,
    );
    next = added;
  }
  return { doc: next, message: notes.join(" · ") };
}

/** One row per ongoing effect: what it does, how long it lasts, and the way out of it. */
export function OngoingDamageList(props: OngoingProps) {
  const { doc, refData, sheet, update, target, name } = props;
  if (ongoingOf(doc, target).length === 0) return null;
  const views = ongoingViews(doc, defensesOf(doc, refData, sheet, target), target);
  return (
    <ul className="ongoing-list" aria-label={name ? `Ongoing damage: ${name}` : "Ongoing damage"}>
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
                  onCommit={(n) => update((d) => setOngoingRounds(d, entry.id, n, target))}
                  aria-label={`${label} rounds left`}
                />
              </label>
            ) : null}
            <button
              type="button"
              className="btn-ghost"
              aria-label={`Stop ${label}`}
              onClick={() => update((d) => removeOngoing(d, entry.id, target))}
            >
              Stop
            </button>
            {entry.due ? <OwedRoll entry={entry} {...props} /> : null}
          </li>
        );
      })}
    </ul>
  );
}

/** Entry for a dice effect's roll. The app never rolls, so the round waits here for the number. */
function OwedRoll({
  entry,
  refData,
  sheet,
  update,
  target,
}: { entry: OngoingDamage } & OngoingProps) {
  const [text, setText] = useState("");
  const amount = /^\d+$/.test(text.trim()) ? Number(text) : undefined;
  const owed = entry.due ?? 0;
  return (
    <form
      className="ongoing-roll"
      onSubmit={(e) => {
        e.preventDefault();
        if (amount === undefined) return;
        update((d) => settleRoll(d, refData, sheet, entry.id, amount, target));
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

const BLEED_SUMMARY =
  "Takes damage each time you advance the round, until a DC 15 Heal check or magical healing stops it.";

/** One amount field and a button, for an effect that needs a number before it can start. */
function PerRoundForm({
  label,
  placeholder,
  parse,
  onDone,
  ...props
}: OngoingProps & {
  label: string;
  placeholder: string;
  parse: (text: string) => OngoingDamageInput[];
  onDone: () => void;
}) {
  const [text, setText] = useState("");
  const inputs = parse(text);
  return (
    <form
      className="per-round-form"
      onSubmit={(e) => {
        e.preventDefault();
        if (inputs.length === 0) return;
        const started = startOngoing(props, inputs);
        props.update(() => started.doc);
        showToast({ message: started.message });
        onDone();
      }}
    >
      <label>
        {label}
        <input
          type="text"
          // The control just tapped asked for exactly this number.
          autoFocus
          value={text}
          placeholder={placeholder}
          onChange={(e) => setText(e.target.value)}
        />
      </label>
      <button type="submit" className="btn-act" disabled={inputs.length === 0}>
        Start
      </button>
    </form>
  );
}

const parseBleed = (text: string) => extractOngoing(`bleed ${text}`).ongoing;

/** "5 bleed" as typed; a bare "1d6 fire" is per round because this field only takes that. */
function parsePerRound(text: string): OngoingDamageInput[] {
  const { ongoing } = extractOngoing(text);
  return ongoing.length > 0 ? ongoing : extractOngoing(`${text} per round`).ongoing;
}

/**
 * The condition chips plus Bleeding, which isn't in the engine's condition
 * table because it carries an amount: its chip asks for one.
 */
export function ConditionChipsWithBleed({
  ongoing,
  ...chips
}: Omit<ConditionChipsProps, "extraChip" | "extraNote"> & { ongoing: OngoingProps }) {
  const [asking, setAsking] = useState(false);
  const { doc, update, target } = ongoing;
  const bleeding = isBleeding(doc, target);
  return (
    <ConditionChips
      {...chips}
      extraChip={
        <TipButton
          className="chip cond"
          aria-pressed={bleeding}
          aria-expanded={bleeding ? undefined : asking}
          title={BLEED_SUMMARY}
          onClick={() => {
            if (bleeding) update((d) => stopBleeding(d, target));
            else setAsking((open) => !open);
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
              {ongoingOf(doc, target)
                .filter((entry) => entry.bleed)
                .map(ongoingLabel)
                .join(", ")}
              . {BLEED_SUMMARY}
            </div>
          </li>
        ) : asking ? (
          <li>
            <PerRoundForm
              {...ongoing}
              label="Bleed each round"
              placeholder="5, 1d6 or 1 Con"
              parse={parseBleed}
              onDone={() => setAsking(false)}
            />
          </li>
        ) : undefined
      }
    />
  );
}

/**
 * A creature's ongoing damage, under its hit points. Its amount field takes
 * plain numbers only, so this is where burning and the like get started.
 */
export function CreatureOngoing(props: OngoingProps) {
  const [asking, setAsking] = useState(false);
  return (
    <div className="creature-ongoing">
      <OngoingDamageList {...props} />
      <button
        type="button"
        className="btn-ghost"
        aria-expanded={asking}
        onClick={() => setAsking((open) => !open)}
      >
        Damage each round
      </button>
      {asking ? (
        <PerRoundForm
          {...props}
          label="Each round"
          placeholder="5 bleed or 1d6 fire"
          parse={parsePerRound}
          onDone={() => setAsking(false)}
        />
      ) : null}
    </div>
  );
}

/** After healing someone who's bleeding: only the table knows if it was magical. */
export function offerStopBleeding(
  { doc, update, target, name }: Pick<OngoingProps, "doc" | "update" | "target" | "name">,
  healed: string,
): void {
  if (!isBleeding(doc, target)) return;
  showToast({
    message: `${healed}. Magical healing also stops ${name ? `${name}'s ` : ""}bleeding.`,
    action: { label: "Stop bleeding", onAction: () => update((d) => stopBleeding(d, target)) },
  });
}
