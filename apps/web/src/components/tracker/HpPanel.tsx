import { useState, type Ref } from "react";

import { qualifierLabel } from "@pf1/engine";

import { NumberField } from "../builder/NumberField.js";
import { Panel } from "../builder/Panel.js";
import { termLabel } from "../../model/damageInput.js";
import { consumePools, livePools } from "../../model/ablative.js";
import { damagePreview } from "../../model/damagePreview.js";
import {
  addNonlethal,
  applyDamage,
  applyHealing,
  effectiveHp,
  healNonlethal,
  hpState,
  isHpLow,
  isImmuneToNonlethal,
  restHp,
  setStable,
  setTempHp,
  type HpState,
} from "../../model/hp.js";
import {
  isBleeding,
  ongoingImmunity,
  ongoingLabel,
  stopBleeding,
} from "../../model/ongoingDamage.js";
import { showToast } from "../../state/toast.js";
import { InfoTip } from "../InfoTip.js";
import { HeartIcon } from "../icons.js";
import type { BuilderProps } from "../builder/types.js";
import { OngoingDamageList, startOngoing } from "./OngoingDamage.js";

/**
 * Toast threshold for Damage/Heal. Routine ±5 clicks at the table shouldn't
 * interrupt play with a toast every time — but a big hit (>= this) or one that
 * lands the character at 0 HP or below is exactly the kind of "wait, did I
 * mean to do that?" moment an Undo action is worth surfacing for.
 */
const HP_TOAST_THRESHOLD = 10;

/** Human-readable status line for each `hpState` result; empty for `ok` (no noise on a healthy character). */
function statusLabel(state: HpState): string {
  switch (state.status) {
    case "ok":
      return "";
    case "no-hp":
      return "No HP yet: add a class in the Build tab.";
    case "disabled":
      return "Disabled (0 HP), staggered: one move or standard action per round; a strenuous act deals 1 more damage.";
    case "dying":
      return `Dying: losing 1 HP/round while unconscious. Dies at ${state.diesAt} HP.`;
    case "stable":
      return `Stable: unconscious, no longer losing HP. Dies at ${state.diesAt} HP if bleeding resumes.`;
    case "dead":
      return `Dead: HP at or below ${state.diesAt}.`;
    case "staggered-nonlethal":
      return "Staggered: nonlethal damage equals current HP.";
    case "unconscious-nonlethal":
      return "Unconscious: nonlethal damage exceeds current HP (not dying).";
  }
}

export function HpPanel(props: BuilderProps) {
  return (
    <Panel resizable={false} title="Hit Points" icon={<HeartIcon />} storageKey="panel:PlayHP">
      <HpControls {...props} />
    </Panel>
  );
}

/**
 * Current/temp/nonlethal HP with fast damage + healing controls. The Play panel
 * and the phone strip's dialog both show it.
 */
export function HpControls({
  amountRef,
  onApplied,
  ...props
}: BuilderProps & {
  amountRef?: Ref<HTMLInputElement>;
  /** Runs after Damage or Heal, once the change is on its way. */
  onApplied?: () => void;
}) {
  const { doc, sheet, update, undoLast } = props;
  // Free text rather than a number, so "12b 6c" and "9 damage, 3 of which are
  // cold" are typeable; a bare number still behaves exactly as it always did.
  const [amountText, setAmountText] = useState("");
  // Only the chips the player actually clicked. Everything else follows what
  // the damage text named, so typing "12 adamantine" lights the chip up
  // without a second click and without pinning it for the next attack.
  const [bypassOverrides, setBypassOverrides] = useState<Record<string, boolean>>({});
  const max = sheet.hp.max;
  const restMode = doc.build.settings?.restMode ?? "full";
  const { current, temp, nonlethal } = doc.live.hp;
  const effective = effectiveHp(doc.live.hp);
  const isLow = isHpLow(effective, max);
  const fillPct = max > 0 ? Math.max(0, Math.min(1, effective / max)) : 0;

  const state = hpState(doc, sheet);
  // The stabilize toggle only makes sense in the negative-but-above-the-death-
  // threshold range regardless of the current flag value, so the player can
  // flip it on or back off while the character is actually dying.
  const dyingRange = current < 0 && current > state.diesAt;

  const pools = livePools(doc, sheet.level);
  const preview = damagePreview(amountText, sheet.defenses, bypassOverrides, pools);
  // Chips for the character's own DR, plus anything the text named that their
  // DR doesn't care about — a material heard and understood still shows.
  const bypassChips = [...new Set([...preview.bypassOptions, ...preview.typedBypasses])].sort();
  // Damage applies the post-defense number; Heal and Nonlethal are untouched
  // by DR/resistance and use the raw total.
  const dmgAmt = preview.amount;
  const amt = preview.raw;
  const nonlethalImmune = isImmuneToNonlethal(sheet);

  return (
    <>
      <div className="hp-display">
        <div className="hp-big num" data-low={isLow}>
          {current}
          <span className="hp-slash">/</span>
          {max}
        </div>
        <div className="hp-side">
          {temp > 0 ? <span className="hp-chip temp num">+{temp} temp</span> : null}
          {nonlethal > 0 ? <span className="hp-chip nl num">{nonlethal} nonlethal</span> : null}
        </div>
      </div>
      <div className="hp-fill-track">
        <div className="hp-fill-bar" data-low={isLow} style={{ width: `${fillPct * 100}%` }} />
      </div>

      {state.status !== "ok" ? (
        <div
          className={`hp-status-line${state.status === "no-hp" ? "" : " affliction-warn"}`}
          data-status={state.status}
        >
          {statusLabel(state)}
        </div>
      ) : null}
      {dyingRange ? (
        <label className="hp-inline hp-stable-toggle">
          <input
            type="checkbox"
            checked={!!doc.live.stable}
            onChange={(e) => update((d) => setStable(d, e.target.checked))}
          />
          <span>Stabilized</span>
        </label>
      ) : null}

      <OngoingDamageList {...props} />

      <div className="hp-controls">
        <input
          ref={amountRef}
          type="text"
          className="hp-amt num"
          value={amountText}
          onChange={(e) => setAmountText(e.target.value)}
          placeholder="Amount"
          aria-label="Amount"
        />
        <button
          type="button"
          className="btn-act dmg"
          onClick={() => {
            // Draining the pools is part of the same transaction as the HP
            // hit — a stoneskin that soaked this blow must not still be at
            // full strength for the next one.
            const hit = addNonlethal(
              applyDamage(consumePools(doc, preview.resolution.pools), dmgAmt - preview.nonlethal),
              preview.nonlethal,
            );
            const { ongoing } = preview.parse;
            const started = startOngoing(hit, sheet, ongoing);
            const next = started.doc;
            update(() => next);
            setAmountText("");
            // The next attack is a different attack — a chip left on would
            // silently bypass DR for a hit nobody said anything about.
            setBypassOverrides({});
            const droppedToZero = next.live.hp.current <= 0;
            const messages: string[] = [];
            if (dmgAmt >= HP_TOAST_THRESHOLD || (droppedToZero && ongoing.length === 0)) {
              messages.push(
                `Damage ${dmgAmt}${
                  preview.reduced ? ` (${preview.raw} − ${preview.raw - dmgAmt})` : ""
                }${
                  preview.nonlethal > 0 ? `, ${preview.nonlethal} nonlethal` : ""
                } · HP ${current}→${next.live.hp.current}`,
              );
            }
            if (started.message) messages.push(started.message);
            if (messages.length > 0) {
              showToast({
                message: messages.join(" · "),
                action: undoLast ? { label: "Undo", onAction: undoLast } : undefined,
              });
            }
            onApplied?.();
          }}
        >
          Damage
        </button>
        <button
          type="button"
          className="btn-act heal"
          onClick={() => {
            const next = applyHealing(doc, amt, max);
            update(() => next);
            setAmountText("");
            if (amt > 0 && isBleeding(doc)) {
              showToast({
                message: `Heal ${amt} · HP ${current}→${next.live.hp.current}. Magical healing also stops bleeding.`,
                action: { label: "Stop bleeding", onAction: () => update(stopBleeding) },
              });
            } else if (amt >= HP_TOAST_THRESHOLD) {
              showToast({
                message: `Heal ${amt} · HP ${current}→${next.live.hp.current}`,
                action: undoLast ? { label: "Undo", onAction: undoLast } : undefined,
              });
            }
            onApplied?.();
          }}
        >
          Heal
        </button>
      </div>
      <div className="hp-damage-help">
        Try <code>18 fire</code> for typed damage.{" "}
        <InfoTip
          className="hp-damage-help-link"
          content={
            <>
              <strong>A plain number works as always.</strong> You can also name damage types the
              way your GM says them, and your DR and resistances come off automatically:
              <br />
              <br />
              <code>12b 6c</code>: 12 bludgeoning and 6 cold
              <br />
              <code>18 fire</code>: one energy type
              <br />
              <code>9, 3 of which are cold</code>: a 9-point total, 3 of it cold
              <br />
              <code>12 untyped</code>: damage nothing should reduce
              <br />
              <code>12 ad</code>: names what the attacker was swinging (adamantine), so the DR it
              bypasses steps aside
              <br />
              <code>12 nl</code>: nonlethal, added to your nonlethal total instead of taking HP
              <br />
              <code>14, 6 of which sneak</code>: 6 of it is precision damage, which precision
              immunity ignores
              <br />
              <code>12 and 5 bleed</code>: 12 now, then 5 each time you advance the round.{" "}
              <code>1d6 bleed</code>, <code>1 Con bleed</code> and{" "}
              <code>1d6 fire for 3 rounds</code> work too
              <br />
              <br />
              First letters work: b, p, s, f, c, e, a, w. Use <code>so</code> for sonic and{" "}
              <code>ph</code> for physical.
              <br />
              <br />
              Materials and alignments set the bypass switches below, and shorten too:{" "}
              <code>ad</code>, <code>ci</code> (cold iron), <code>sil</code>, <code>ma</code>gic,{" "}
              <code>go</code>od, <code>ev</code>il, <code>la</code>wful, <code>ch</code>aotic.
            </>
          }
        >
          Damage types
        </InfoTip>
      </div>

      {preview.parse.ongoing.length > 0 ? (
        <div className="hp-damage-preview">
          <span className="hp-damage-terms">
            {preview.parse.ongoing.map((entry, i) => (
              <span key={i} className="hp-chip dmg-term">
                {ongoingLabel(entry)}{" "}
                {ongoingImmunity(entry, sheet.defenses) ??
                  (entry.remainingRounds
                    ? `each round for ${entry.remainingRounds}`
                    : "each round")}
              </span>
            ))}
          </span>
        </div>
      ) : null}

      {preview.showTerms ? (
        <div className="hp-damage-preview">
          <span className="hp-damage-terms">
            {preview.resolution.terms.map((t, i) => (
              <span key={`${t.type}-${i}`} className="hp-chip dmg-term">
                <span className="num">{t.amount}</span> {termLabel(t)}
                {t.final !== t.amount ? <span className="num"> → {t.final}</span> : null}
              </span>
            ))}
          </span>
          {preview.reduced ? (
            <span className="hp-damage-result">
              {preview.resolution.reductions.map((r) => r.label).join(", ")} ={" "}
              <span className="num">{preview.amount}</span>
            </span>
          ) : null}
        </div>
      ) : null}

      {preview.assumed ? (
        <div className="hp-damage-note">
          Untyped amounts are treated as weapon damage, so DR applies. Add a type (“
          {preview.raw} fire”) or “untyped” to change that.
        </div>
      ) : null}

      {preview.parse.warnings.map((w) => (
        <div key={w} className="hp-damage-note affliction-warn">
          {w}
        </div>
      ))}

      {pools.length > 0 ? (
        <div className="hp-pool-row">
          {pools.map((p) => (
            <span key={p.id} className="hp-chip pool" title={p.exhaustedNote}>
              {p.label}
              {p.element ? ` (${p.element})` : ""}{" "}
              <span className="num">
                {p.remaining}/{p.capacity}
              </span>
            </span>
          ))}
        </div>
      ) : null}

      {preview.bypassOptions.length > 0 && preview.hasPhysical ? (
        <div className="hp-bypass-row">
          <span className="hp-inline-label">Attack bypasses</span>
          {bypassChips.map((q) => {
            const on = preview.bypasses.includes(q);
            return (
              <button
                key={q}
                type="button"
                className="btn-ghost hp-bypass-chip"
                aria-pressed={on}
                data-on={on}
                title={
                  preview.typedBypasses.includes(q) ? "Named in the damage you typed" : undefined
                }
                onClick={() => setBypassOverrides((prev) => ({ ...prev, [q]: !on }))}
              >
                {qualifierLabel(q)}
              </button>
            );
          })}
        </div>
      ) : null}

      <div className="hp-row">
        <label className="hp-inline">
          <span>Temp HP</span>
          <NumberField
            className="num"
            size={3}
            value={temp}
            min={0}
            onCommit={(n) => update((d) => setTempHp(d, n))}
            aria-label="Temporary HP"
          />
          {sheet.hp.grantedTemp.total > 0 ? (
            <InfoTip
              className="chip-info"
              content={`${sheet.hp.grantedTemp.total} granted by an active buff/feature (e.g. Rage): set automatically on activation/deactivation; edit freely otherwise.`}
            >
              ⓘ
            </InfoTip>
          ) : null}
        </label>
        <div className="hp-nl">
          <span className="hp-inline-label">Nonlethal</span>
          <button
            type="button"
            className="btn-ghost"
            disabled={amt === 0 || nonlethalImmune}
            title={nonlethalImmune ? "Immune to nonlethal damage" : undefined}
            onClick={() => update((d) => addNonlethal(d, amt))}
          >
            +{amt}
          </button>
          <button
            type="button"
            className="btn-ghost"
            disabled={amt === 0}
            onClick={() => update((d) => healNonlethal(d, amt))}
          >
            −{amt}
          </button>
          {nonlethalImmune ? (
            <InfoTip
              className="chip-info"
              content="Immune to nonlethal damage. Accumulated nonlethal can still be healed or cleared by rest."
            >
              ⓘ
            </InfoTip>
          ) : null}
        </div>
        <span className="chip-wrap">
          <button
            type="button"
            className="btn-ghost rest"
            title={
              restMode === "natural"
                ? `Natural rest: heal ${sheet.level} HP (1×level), clear nonlethal`
                : "Full rest: heal to max, clear nonlethal"
            }
            onClick={() => update((d) => restHp(d, max, { mode: restMode, level: sheet.level }))}
          >
            Rest
          </button>
          <InfoTip
            className="chip-info"
            content={
              restMode === "natural"
                ? `Natural rest: heal ${sheet.level} HP (1×level), clear nonlethal`
                : "Full rest: heal to max, clear nonlethal"
            }
          >
            ⓘ
          </InfoTip>
        </span>
      </div>
    </>
  );
}
