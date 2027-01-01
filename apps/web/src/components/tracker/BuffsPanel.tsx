import { Fragment, useMemo, useState } from "react";

import type { ActiveBuff, Buff, CharacterDoc, Change, ContextNote } from "@pf1/schema";
import {
  SELECTABLE_ELEMENTS,
  buildRollData,
  evaluateBuffChange,
  needsElementChoice,
  noteCoverage,
  unappliedChanges,
} from "@pf1/engine";
import type { RollData } from "@pf1/engine";

import { Panel } from "../builder/Panel.js";
import { NumberField } from "../builder/NumberField.js";
import { ChangeTargetSelect, ChangeTypeSelect } from "../builder/ChangeListEditor.js";
import { SearchMiss } from "../builder/SearchMiss.js";
import { RulesNote } from "../RulesNote.js";
import { BuffRollDataScope } from "../../state/rollData.js";
import { requestJump } from "../../state/navigation.js";
import {
  addBuff,
  canPauseBuff,
  currentRound,
  expiryPreview,
  formatRoundsLeft,
  hasNoModeledEffect,
  isBuffOnMaster,
  makeActiveBuff,
  makeCustomBuff,
  removeBuff,
  resetRound,
  setBuffRounds,
  suggestRounds,
  toggleBuffMaster,
  toggleBuffPaused,
  type DurationUnit,
  roundsToDisplay,
  toRounds,
} from "../../model/buffs.js";
import { isPanelOwnedBuff } from "../../model/panelOwnedBuffs.js";
import { isSharedWithCompanion, toggleSharedBuffCompanion } from "../../model/companion.js";
import { isSharedWithEidolon, toggleSharedBuffEidolon } from "../../model/eidolon.js";
import { isSharedWithFamiliar, toggleSharedBuff } from "../../model/familiar.js";
import { isSharedWithPhantom, toggleSharedBuffPhantom } from "../../model/phantom.js";
import { changeTargetLabel, signed } from "../../model/names.js";
import { InfoTip } from "../InfoTip.js";
import { RotateIcon, SparkleIcon } from "../icons.js";
import { runClock } from "./OngoingDamage.js";
import type { BuilderProps } from "../builder/types.js";

export function BuffsPanel(props: BuilderProps) {
  const { doc, sheet, refData, update } = props;
  const [query, setQuery] = useState("");
  const [browsing, setBrowsing] = useState(false);
  const matchQuery = query.trim().toLowerCase();
  const showMatches = browsing || matchQuery.length > 0;
  const [step, setStep] = useState(1);
  const casterLevel = Math.max(1, sheet.level);

  // Same roll-data shape compute() evaluated buffs against, so previews and
  // active-buff rows show the actual resolved value rather than the raw
  // `@data.path` formula string.
  const rollData = useMemo(
    () => buildRollData(doc, refData, sheet.abilities, sheet.speeds),
    [doc, refData, sheet.abilities, sheet.speeds],
  );

  const matches = useMemo(() => {
    if (!showMatches) return [];
    return Object.values(refData.buffs)
      .filter((buff) => !isPanelOwnedBuff({ buffId: buff.id }))
      .filter((b) => b.name.toLowerCase().includes(matchQuery))
      .sort((a, b) => a.name.localeCompare(b.name))
      .slice(0, 60);
  }, [refData.buffs, matchQuery, showMatches]);

  const activeBuffIds = useMemo(
    () => new Set(doc.live.activeBuffs.map((b) => b.buffId).filter((id): id is string => !!id)),
    [doc.live.activeBuffs],
  );

  // Namespaces a dedicated panel renders itself (stances and styles) are
  // claimed in panelOwnedBuffs.ts rather than subtracted here, so a future
  // one cannot forget to join and end up listed in both places.
  const visibleActiveBuffs = useMemo(
    () => doc.live.activeBuffs.filter((buff) => !isPanelOwnedBuff(buff)),
    [doc.live.activeBuffs],
  );

  const add = (buff: Buff, element?: string) =>
    update((d) =>
      addBuff(
        d,
        makeActiveBuff(buff, {
          casterLevel,
          remainingRounds: suggestRounds(buff, casterLevel),
          element,
        }),
      ),
    );

  const tick = (n: number) =>
    runClock(props, n, () => requestJump({ mode: "play", section: "play-hp" }));
  // Same clock the Play tab's stat strip reads and drives (StatStrip.tsx) —
  // the strip is hidden above 940px, so this readout is where a desktop
  // player sees the round.
  const round = currentRound(doc);

  return (
    <Panel
      title="Buffs"

      icon={<SparkleIcon />}
      storageKey="panel:Buffs"
      right={
        <div className="round-ctl">
          <span className="round-clock">
            <span className="round-now">
              Round <span className="num">{round}</span>
            </span>
            {round > 1 && (
              <button
                type="button"
                className="round-reset"
                onClick={() => update(resetRound)}
                title="End combat (back to round 1)"
                aria-label="End combat: back to round 1"
              >
                <RotateIcon />
              </button>
            )}
          </span>
          <span className="round-advance-group">
            <button type="button" className="btn-act round" onClick={() => tick(step)}>
              Advance {step === 1 ? "round" : `${step} rds`}
            </button>
            <NumberField
              className="num"
              size={2}
              value={step}
              min={1}
              commitOnChange
              onCommit={(n) => setStep(n)}
              aria-label="Rounds per advance"
            />
          </span>
          <NextExpiry doc={doc} step={step} />
        </div>
      }
    >
      {visibleActiveBuffs.length === 0 ? (
        <div className="empty">No active buffs.</div>
      ) : (
        <div className="buff-list">
          {visibleActiveBuffs.map((b) => (
            <BuffRow
              key={b.instanceId}
              buff={b}
              rollData={rollData}
              update={update}
              onMaster={isBuffOnMaster(doc, b.instanceId)}
              hasFamiliar={!!doc.build.familiar}
              sharedWithFamiliar={isSharedWithFamiliar(doc, b.instanceId)}
              hasCompanion={!!doc.build.animalCompanion}
              sharedWithCompanion={isSharedWithCompanion(doc, b.instanceId)}
              hasPhantom={!!doc.build.phantom}
              sharedWithPhantom={isSharedWithPhantom(doc, b.instanceId)}
              hasEidolon={!!doc.build.eidolon}
              sharedWithEidolon={isSharedWithEidolon(doc, b.instanceId)}
            />
          ))}
        </div>
      )}

      <div className="buff-search">
        <input
          type="text"
          aria-label="Search buffs"
          placeholder="Search the buff compendium…"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
        {!matchQuery ? (
          <button
            type="button"
            className="btn-ghost"
            aria-expanded={browsing}
            onClick={() => setBrowsing((open) => !open)}
          >
            Browse buffs
          </button>
        ) : null}
      </div>
      {showMatches ? (
        <div className="scroll short">
          {matches.length === 0 && query.trim() ? (
            <SearchMiss query={query.trim()} picker="buffs" />
          ) : null}
          {matches.map((buff) => {
            const isActive = activeBuffIds.has(buff.id);
            return (
              <div className="pick-row" key={buff.id}>
                <div className="pmain">
                  <div className="pname">
                    {buff.name} <PartialBadge changes={buff.changes} />{" "}
                    <NoEffectHint
                      buffId={buff.id}
                      changes={buff.changes}
                      contextNotes={buff.contextNotes}
                    />
                  </div>
                  <div className="preq">
                    {buff.changes.slice(0, 4).map((c, i) => (
                      <InfoTip key={i} content={c.formula}>
                        {changeTargetLabel(c.target)} {formulaHint(c, { casterLevel }, rollData)}
                      </InfoTip>
                    ))}
                  </div>
                  <BuffRollDataScope casterLevel={casterLevel}>
                    {buff.contextNotes
                      ?.filter(
                        (n) => noteCoverage({ catalog: "buff", buffName: buff.name }, n) !== "full",
                      )
                      .map((n, i) => (
                        <RulesNote key={i} text={n.text} />
                      ))}
                  </BuffRollDataScope>
                </div>
                {isActive ? (
                  <InfoTip
                    className="buff-already-active"
                    content="Already active: remove the active copy first to add another"
                  >
                    Active ✓
                  </InfoTip>
                ) : needsElementChoice(buff.id) ? (
                  <ElementAdd onAdd={(element) => add(buff, element)} />
                ) : (
                  <button type="button" className="pick-btn add" onClick={() => add(buff)}>
                    Add
                  </button>
                )}
              </div>
            );
          })}
        </div>
      ) : null}

      <CustomBuffForm
        onAdd={(name, target, type, value, rounds, note) =>
          update((d) =>
            addBuff(
              d,
              // A zero bonus with a note is a reminder-only buff (a conditional
              // bonus the sheet can't apply), not a "+0" line under it.
              makeCustomBuff(
                name,
                value === 0 && note ? [] : [{ formula: String(value), target, type }],
                {
                  remainingRounds: rounds,
                  contextNotes: note ? [{ target, text: note }] : undefined,
                },
              ),
            ),
          )
        }
      />
    </Panel>
  );
}

/**
 * The next timed effect(s) the round control will run out. Lives in the panel
 * header, so it stays readable with the Buffs body collapsed; every name opens
 * its own panel (buffs here, conditions beside it) for a duration edit.
 */
function NextExpiry({ doc, step }: { doc: CharacterDoc; step: number }) {
  const preview = expiryPreview(doc, step);
  if (!preview) return null;
  const first = preview.effects[0]!;
  // One shared countdown reads quieter than repeating it per tied effect.
  const tied = preview.effects.every((effect) => effect.roundsLeft === first.roundsLeft);

  return (
    <div className="round-next">
      <span className="round-next-label">{preview.inStep ? "Ends" : "Next"}</span>{" "}
      {preview.effects.map((effect, index) => (
        <Fragment key={`${effect.kind}:${effect.key}`}>
          <span className="round-next-effect">
            <button
              type="button"
              className="round-next-name"
              title={`Edit in ${effect.kind === "buff" ? "Buffs" : "Conditions"}`}
              onClick={() =>
                requestJump({
                  mode: "play",
                  section: effect.kind === "buff" ? "play-buffs" : "play-conditions",
                })
              }
            >
              {effect.name}
            </button>
            {tied ? null : (
              <span className="round-next-rds"> ({formatRoundsLeft(effect.roundsLeft)})</span>
            )}
          </span>
          {index < preview.effects.length - 1 ? ", " : null}
        </Fragment>
      ))}
      {tied ? (
        <span className="round-next-rds"> ({formatRoundsLeft(first.roundsLeft)})</span>
      ) : null}
    </div>
  );
}

/**
 * Show what a buff change's formula actually amounts to right now, evaluated
 * against the character's current stats (e.g. `@abilities.cha.mod` -> "+3").
 * Falls back to the raw formula string for dice terms or evaluation errors
 * (the formula is still shown in full via the element's `title` tooltip).
 */
function formulaHint(
  change: Pick<Change, "formula">,
  buff: Pick<ActiveBuff, "casterLevel">,
  rollData: RollData,
): string {
  const value = evaluateBuffChange(change, buff, rollData);
  return value === null ? change.formula : signed(value);
}

/**
 * Compact "this buff has effects the sheet can't apply" flag. Shown whenever
 * a buff's changes include a target `compute()` doesn't consume (see
 * `@pf1/engine`'s targets.ts) — e.g. Spell Resistance's `spellResist` or
 * Divine Power's `strChecks`. Non-blocking, matches the existing
 * `.soft` prose-prereq warning style.
 */
/**
 * Add control for a "select one energy type" buff. The choice can't ride on
 * the buff's `changes[]` (a `Change` target is fixed at authoring time), so it
 * is made here and resolved into a concrete target by `makeActiveBuff`.
 */
function ElementAdd({ onAdd }: { onAdd: (element: string) => void }) {
  const [element, setElement] = useState<string>(SELECTABLE_ELEMENTS[0]!);
  return (
    <span className="buff-element-add">
      <select value={element} onChange={(e) => setElement(e.target.value)} aria-label="Energy type">
        {SELECTABLE_ELEMENTS.map((el) => (
          <option key={el} value={el}>
            {el}
          </option>
        ))}
      </select>
      <button type="button" className="pick-btn add" onClick={() => onAdd(element)}>
        Add
      </button>
    </span>
  );
}

function PartialBadge({ changes }: { changes: readonly Change[] }) {
  const missing = unappliedChanges(changes);
  if (missing.length === 0) return null;
  const labels = missing.map((c) => changeTargetLabel(c.target));
  return (
    <InfoTip className="soft" content={`Not auto-applied: ${labels.join(", ")}`}>
      ⚠ partial
    </InfoTip>
  );
}

/**
 * "This buff does nothing on this sheet" flag — for buffs with an empty
 * `changes[]` AND an empty `contextNotes[]`: toggling them is a silent trap
 * with no visible effect at all. Every vendored buff carries changes,
 * notes, or instance state (empty ones are fixed at the data layer via
 * `data-pipeline`'s supplement tables — Stoneskin, the per-element Resist
 * Energy variants, …), so this badge only ever fires for a user-authored
 * empty buff or a future data bump's regression. Distinct from
 * {@link PartialBadge}, which flags buffs that DO have changes but some of
 * them land on an unconsumed target. See `model/buffs.ts`'s
 * `hasNoModeledEffect`.
 */
function NoEffectHint({
  buffId,
  changes,
  contextNotes,
}: {
  buffId?: string;
  changes: readonly Change[];
  contextNotes?: readonly ContextNote[];
}) {
  if (!hasNoModeledEffect({ buffId, changes, contextNotes })) return null;
  return (
    <InfoTip
      className="soft"
      content="This buff has no changes or reminders: it's a reminder only, with nothing for the sheet to apply."
    >
      reminder only, no modeled effect
    </InfoTip>
  );
}

/**
 * A single active-buff row with unit-aware duration display and entry.
 *
 * The unit (rds / min / hr) is local state, initialized from the buff's current
 * `remainingRounds` via {@link roundsToDisplay}. Changing the unit or the value
 * converts back to whole rounds via {@link toRounds} and calls `setBuffRounds`.
 */
function BuffRow({
  buff,
  rollData,
  update,
  onMaster = true,
  hasFamiliar = false,
  sharedWithFamiliar = false,
  hasCompanion = false,
  sharedWithCompanion = false,
  hasPhantom = false,
  sharedWithPhantom = false,
  hasEidolon = false,
  sharedWithEidolon = false,
}: {
  buff: ActiveBuff;
  rollData: RollData;
  update: (fn: (d: CharacterDoc) => CharacterDoc) => void;
  /** Whether this buff applies to the master's own sheet (false = shared onto companions only). */
  onMaster?: boolean;
  /** Whether the character has a tracked familiar (`build.familiar`) — hides the share toggle when false. */
  hasFamiliar?: boolean;
  /** Whether this buff instance is currently shared onto the familiar's derived sheet. */
  sharedWithFamiliar?: boolean;
  /** Whether the character has a tracked companion (`build.animalCompanion`) — hides the share toggle when false. */
  hasCompanion?: boolean;
  /** Whether this buff instance is currently shared onto the companion's derived sheet (Share Spells). */
  sharedWithCompanion?: boolean;
  /** Whether the character has a tracked phantom (`build.phantom`) — hides the share toggle when false. */
  hasPhantom?: boolean;
  /** Whether this buff instance is currently shared onto the phantom's derived sheet (Share Spells). */
  sharedWithPhantom?: boolean;
  /** Whether the character has a tracked eidolon (`build.eidolon`) — hides the share toggle when false. */
  hasEidolon?: boolean;
  /** Whether this buff instance is currently shared onto the eidolon's derived sheet (Share Spells). */
  sharedWithEidolon?: boolean;
}) {
  const [unit, setUnit] = useState<DurationUnit>(
    () => roundsToDisplay(buff.remainingRounds)?.unit ?? "rds",
  );

  // Convert remainingRounds to the currently-selected unit for display.
  // If the conversion rounds to 0 (e.g. 3 rounds in "hr" mode), show ∞ so
  // the user knows to pick a smaller unit or type a value.
  const factor = unit === "hr" ? 600 : unit === "min" ? 10 : 1;
  const displayVal: number | undefined =
    buff.remainingRounds != null
      ? Math.round(buff.remainingRounds / factor) || undefined
      : undefined;

  return (
    <div className={buff.paused ? "buff-row paused" : "buff-row"}>
      <div className="buff-main">
        <div className="buff-name">
          {buff.name}
          {buff.paused ? <span className="buff-off"> (off)</span> : null}
          {buff.element ? <span className="buff-element"> ({buff.element})</span> : null}{" "}
          <PartialBadge changes={buff.changes} />{" "}
          <NoEffectHint
            buffId={buff.buffId}
            changes={buff.changes}
            contextNotes={buff.contextNotes}
          />
        </div>
        <div className="buff-changes num">
          {buff.changes.map((c, i) => (
            <InfoTip key={i} className="buff-change" content={c.formula}>
              {changeTargetLabel(c.target)} {c.type ? <em>[{c.type}]</em> : null}{" "}
              {formulaHint(c, buff, rollData)}
            </InfoTip>
          ))}
        </div>
        <BuffRollDataScope casterLevel={buff.casterLevel}>
          {buff.contextNotes
            ?.filter((n) => noteCoverage({ catalog: "buff", buffName: buff.name }, n) !== "full")
            .map((n, i) => (
              <RulesNote key={i} text={n.text} />
            ))}
        </BuffRollDataScope>
      </div>
      {canPauseBuff(buff) ? (
        <label
          className="buff-share-toggle buff-on-toggle"
          title="Switch this buff off without removing it (it keeps its place, and switching it back on restores it)"
        >
          <input
            type="checkbox"
            checked={!buff.paused}
            onChange={() => update((d) => toggleBuffPaused(d, buff.instanceId))}
          />
          <span>On</span>
        </label>
      ) : null}
      <label className="buff-rounds">
        <NumberField
          className="num"
          size={3}
          stepper={false}
          allowEmpty
          placeholder="∞"
          value={displayVal}
          onCommit={(n) =>
            update((d) =>
              setBuffRounds(d, buff.instanceId, n == null ? undefined : toRounds(n, unit)),
            )
          }
          aria-label={`${buff.name} duration`}
        />
        <select
          className="dur-unit"
          value={unit}
          onChange={(e) => setUnit(e.target.value as DurationUnit)}
          aria-label={`${buff.name} duration unit`}
        >
          <option value="rds">rds</option>
          <option value="min">min</option>
          <option value="hr">hr</option>
        </select>
      </label>
      {hasFamiliar || hasCompanion || hasPhantom || hasEidolon ? (
        <div className="buff-share-group">
          {/* "Self" is only meaningful alongside a shareable creature: it lets
              a Share Spells personal spell land on the companion *instead of*
              the caster (RAW you pick one target per casting). */}
          <label
            className="buff-share-toggle buff-share-self"
            title="Apply this buff to yourself (uncheck to put it only on a companion)"
          >
            <input
              type="checkbox"
              checked={onMaster}
              onChange={() => update((d) => toggleBuffMaster(d, buff.instanceId))}
            />
            <span>Self</span>
          </label>
          {hasFamiliar ? (
            <label
              className="buff-share-toggle"
              title="Also apply this buff's changes to the familiar"
            >
              <input
                type="checkbox"
                checked={sharedWithFamiliar}
                onChange={() => update((d) => toggleSharedBuff(d, buff.instanceId))}
              />
              <span>Familiar</span>
            </label>
          ) : null}
          {hasCompanion ? (
            <label
              className="buff-share-toggle"
              title="Also apply this buff's changes to the companion (Share Spells)"
            >
              <input
                type="checkbox"
                checked={sharedWithCompanion}
                onChange={() => update((d) => toggleSharedBuffCompanion(d, buff.instanceId))}
              />
              <span>Companion</span>
            </label>
          ) : null}
          {hasPhantom ? (
            <label
              className="buff-share-toggle"
              title="Also apply this buff's changes to the phantom"
            >
              <input
                type="checkbox"
                checked={sharedWithPhantom}
                onChange={() => update((d) => toggleSharedBuffPhantom(d, buff.instanceId))}
              />
              <span>Phantom</span>
            </label>
          ) : null}
          {hasEidolon ? (
            <label
              className="buff-share-toggle"
              title="Also apply this buff's changes to the eidolon (Share Spells)"
            >
              <input
                type="checkbox"
                checked={sharedWithEidolon}
                onChange={() => update((d) => toggleSharedBuffEidolon(d, buff.instanceId))}
              />
              <span>Eidolon</span>
            </label>
          ) : null}
        </div>
      ) : null}
      <button
        type="button"
        className="btn-ghost"
        onClick={() => update((d) => removeBuff(d, buff.instanceId))}
        aria-label={`Remove ${buff.element ? `${buff.name} (${buff.element})` : buff.name}`}
      >
        Remove
      </button>
    </div>
  );
}

function CustomBuffForm({
  onAdd,
}: {
  onAdd: (
    name: string,
    target: string,
    type: string,
    value: number,
    rounds: number | undefined,
    note: string | undefined,
  ) => void;
}) {
  const [name, setName] = useState("");
  const [target, setTarget] = useState("attack");
  const [type, setType] = useState("untyped");
  const [value, setValue] = useState(1);
  const [durVal, setDurVal] = useState<number | undefined>(undefined);
  const [durUnit, setDurUnit] = useState<DurationUnit>("rds");
  const [note, setNote] = useState("");

  return (
    <details className="custom-buff">
      <summary>Custom buff (expert)</summary>
      <div className="cb-grid">
        <input
          type="text"
          placeholder="Name"
          value={name}
          onChange={(e) => setName(e.target.value)}
        />
        <input
          type="text"
          placeholder="Note, e.g. +2 when flanking (optional)"
          value={note}
          onChange={(e) => setNote(e.target.value)}
          aria-label="Reminder note"
        />
        <ChangeTargetSelect value={target} onChange={setTarget} aria-label="Bonus applies to" />
        <ChangeTypeSelect value={type} onChange={setType} aria-label="Bonus type" />
        <NumberField
          className="num"
          size={3}
          value={value}
          onCommit={(n) => setValue(n)}
          aria-label="Value"
        />
        <div className="dur-field">
          <NumberField
            className="num"
            size={3}
            stepper={false}
            allowEmpty
            placeholder="∞"
            value={durVal}
            onCommit={setDurVal}
            aria-label="Duration value"
          />
          <select
            className="dur-unit"
            value={durUnit}
            onChange={(e) => setDurUnit(e.target.value as DurationUnit)}
            aria-label="Duration unit"
          >
            <option value="rds">rds</option>
            <option value="min">min</option>
            <option value="hr">hr</option>
          </select>
        </div>
        <button
          type="button"
          className="pick-btn add"
          onClick={() => {
            onAdd(
              name || (value === 0 && note.trim() ? "Reminder" : `${target} ${signed(value)}`),
              target,
              type,
              Number.isNaN(value) ? 0 : value,
              durVal == null ? undefined : toRounds(durVal, durUnit),
              note.trim() || undefined,
            );
            setName("");
            setNote("");
            setDurVal(undefined);
          }}
        >
          Add
        </button>
      </div>
    </details>
  );
}
