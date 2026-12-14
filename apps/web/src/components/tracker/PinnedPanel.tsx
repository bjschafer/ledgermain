import { useState, type ReactNode } from "react";

import type { DerivedResourcePool } from "@pf1/engine";
import type { CharacterDoc, RefData } from "@pf1/schema";

import { freeMetamagicSpendMessage, spendFreeMetamagic } from "../../model/freeMetamagic.js";

import { d20Formula, d20FormulaFor, damageFormula } from "../../model/rollFormula.js";
import {
  movePinRelative,
  PIN_SOFT_CAP,
  pinnedFreePlan,
  removePinAt,
  resolvePins,
  type ResolvedPin,
  type ResolvedSpellPin,
} from "../../model/pins.js";
import { setExpendedAt } from "../../model/preparedSpells.js";
import { spellKeyId } from "../../model/spellRows.js";
import { useArmedMetamagic } from "../../state/armedMetamagic.js";
import { showToast } from "../../state/toast.js";
import { signed, signedSequence } from "../../model/names.js";
import { skillBreakdownComponents } from "../../model/skillBreakdown.js";
import { FeatureDescription } from "../builder/ClassFeaturesList.js";
import { Panel } from "../builder/Panel.js";
import type { BuilderProps } from "../builder/types.js";
import { CopyButton } from "../CopyButton.js";
import { PinIcon } from "../icons.js";
import { Provenance } from "../Provenance.js";
import { SpellDetail } from "../SpellDetail.js";
import { itemActions } from "./itemActions.js";
import { ItemSelfUse } from "./ItemsPanel.js";
import { useResourceActions } from "./resourceActions.js";
import { ApplyBuffButton } from "./spells/rowControls.js";

const OWNING_SECTION = {
  resource: "play-resources",
  consumable: "play-items",
  roll: "play-rolls",
  spell: "play-spells",
};

function jumpTo(id: string) {
  document.getElementById(id)?.scrollIntoView({ block: "start" });
}

/**
 * The Pinned strip at the top of Play: the player's chosen attacks, resources,
 * skills, saved rolls and consumables, each re-resolved live and acted on
 * through the same handlers as its full panel. Renders nothing until
 * something is pinned (see Tracker).
 */
export function PinnedPanel(props: BuilderProps) {
  const { doc, sheet, refData, update } = props;
  const resources = useResourceActions(props);
  const items = itemActions(update);
  const [editing, setEditing] = useState(false);
  const resolved = resolvePins(doc, sheet, refData, resources.derived);
  // A stowed weapon's pin keeps its slot in `build.pins` but is hidden here;
  // `at` stays the stored index so Edit's move/remove address the right pin.
  const rows = resolved.map((r, at) => ({ r, at })).filter(({ r }) => r.status !== "stowed");
  const count = rows.length;
  // Move targets are the nearest *visible* pins, not adjacent stored slots: a
  // hidden stowed pin between two rows must not swallow a Down press.
  const visible = rows.map(({ at }) => at);

  return (
    <Panel
      title="Pinned"
      icon={<PinIcon />}
      storageKey="panel:Pinned"
      resizable={false}
      right={
        <button
          type="button"
          className="btn-ghost"
          aria-pressed={editing}
          onClick={() => setEditing((e) => !e)}
        >
          {editing ? "Done" : "Edit"}
        </button>
      }
    >
      {count > PIN_SOFT_CAP ? (
        <div className="hint pinned-cap">{count} pinned: consider trimming</div>
      ) : null}
      <div className="res-list" role="list" aria-label="Pinned">
        {rows.map(({ r, at }) => (
          <PinnedRow
            key={`${at}:${r.label}`}
            r={r}
            at={at}
            visible={visible}
            editing={editing}
            {...props}
            resources={resources}
            items={items}
          />
        ))}
      </div>
    </Panel>
  );
}

function PinnedRow({
  r,
  at,
  visible,
  editing,
  doc,
  sheet,
  refData,
  update,
  resources,
  items,
}: BuilderProps & {
  r: ResolvedPin;
  at: number;
  /** Stored indices of the rows the strip currently shows, in order. */
  visible: readonly number[];
  editing: boolean;
  resources: ReturnType<typeof useResourceActions>;
  items: ReturnType<typeof itemActions>;
}) {
  const [open, setOpen] = useState(false);
  const view = r.view;
  const spent = r.status === "depleted";
  const pos = visible.indexOf(at);

  let value: ReactNode = null;
  let details: ReactNode = null;
  let section: string | undefined;

  if (view?.kind === "attack") {
    const a = view.attack;
    const dmg = [a.damageDice, a.damageBonus.total !== 0 ? signed(a.damageBonus.total) : null]
      .filter(Boolean)
      .join("");
    value = (
      <>
        <span className="pinned-num num">
          {signedSequence(a.attack.total, a.attack.iteratives)}
        </span>
        <CopyButton
          className="copy-btn--row"
          text={d20FormulaFor(a.attack.total, a.attack.iteratives)}
          label={`${a.name} attack`}
        />
        <span className="pinned-num num" title="Damage">
          {dmg || signed(a.damageBonus.total)}
        </span>
        <CopyButton
          className="copy-btn--row"
          text={damageFormula(a.damageDice, a.damageBonus.total)}
          label={`${a.name} damage`}
        />
      </>
    );
    details = (
      <>
        <Provenance title={`${a.name} attack`} components={a.attack.components} />
        {a.damageBonus.components.length > 0 ? (
          <Provenance title={`${a.name} damage`} components={a.damageBonus.components} />
        ) : null}
      </>
    );
  } else if (view?.kind === "skill") {
    const s = view.skill;
    value = (
      <>
        <span className="pinned-num num">{signed(s.total)}</span>
        <CopyButton
          className="copy-btn--row"
          text={d20Formula([s.total])}
          label={`${r.label} check`}
        />
      </>
    );
    details = (
      <Provenance title={`${r.label} breakdown`} components={skillBreakdownComponents(s)} />
    );
  } else if (view?.kind === "roll") {
    const { resolved } = view;
    section = OWNING_SECTION.roll;
    value = (
      <>
        <span className="pinned-num num">{resolved.display}</span>
        {resolved.formula ? (
          <CopyButton className="copy-btn--row" text={resolved.formula} label={r.label} />
        ) : null}
        {resolved.damage ? (
          <>
            <span className="pinned-num num" title="Damage">
              {resolved.damage.display}
            </span>
            <CopyButton
              className="copy-btn--row"
              text={resolved.damage.formula}
              label={`${r.label} damage`}
            />
          </>
        ) : null}
      </>
    );
    details = (
      <>
        {resolved.notes.map((n) => (
          <div key={n} className="hint">
            {n}
          </div>
        ))}
        <Provenance title={`${r.label} breakdown`} components={resolved.components} />
      </>
    );
  } else if (view?.kind === "resource") {
    section = OWNING_SECTION.resource;
    const { pool } = view;
    value = (
      <>
        <span className="pinned-num num">
          {view.left}
          <span className="res-slash">/</span>
          {view.max}
        </span>
        <span className="res-btns">
          <button
            type="button"
            className="btn-ghost"
            disabled={view.left <= 0}
            aria-label={`spend ${r.label}`}
            onClick={() => (pool ? resources.drain(pool) : resources.drainManual(view.key))}
          >
            −
          </button>
          <button
            type="button"
            className="btn-ghost"
            disabled={view.left >= view.max}
            aria-label={`restore ${r.label}`}
            onClick={() => (pool ? resources.restore(pool) : resources.restoreManual(view.key))}
          >
            +
          </button>
        </span>
      </>
    );
    details = pool?.detail ? <div className="res-detail">{pool.detail}</div> : null;
  } else if (view?.kind === "consumable") {
    section = OWNING_SECTION.consumable;
    const { item } = view;
    value = (
      <>
        <span className="pinned-num num">
          {item.left}
          {item.max != null ? (
            <>
              <span className="res-slash">/</span>
              {item.max}
            </>
          ) : (
            <span className="res-slash">{" left"}</span>
          )}
        </span>
        <span className="res-btns">
          <button
            type="button"
            className="btn-ghost"
            disabled={item.left <= 0}
            aria-label={`use ${item.name}`}
            title={item.track === "charges" ? "Use a charge" : "Use one"}
            onClick={() => items.spend(item)}
          >
            −
          </button>
          <button
            type="button"
            className="btn-ghost"
            disabled={item.max != null && item.left >= item.max}
            aria-label={`${item.track === "charges" ? "restore" : "add"} ${item.name}`}
            title={item.track === "charges" ? "Restore a charge" : "Add one"}
            onClick={() => items.restore(item)}
          >
            +
          </button>
        </span>
      </>
    );
    details = (
      <>
        <ItemSelfUse item={item} doc={doc} refData={refData} update={update} />
        {item.description ? <FeatureDescription html={item.description} /> : null}
      </>
    );
  } else if (view?.kind === "spell") {
    section = OWNING_SECTION.spell;
    value = (
      <SpellPinValue
        v={view.view}
        spent={spent}
        update={update}
        doc={doc}
        sheet={sheet}
        refData={refData}
        pools={resources.derived}
      />
    );
    details = view.view.spell ? (
      <SpellDetail
        spell={view.view.spell}
        spellLevel={0}
        abilityMod={view.view.abilityMod}
        casterLevel={view.view.casterLevel}
      />
    ) : null;
  }

  const stale = r.status === "stale";
  return (
    <div
      className={`pinned-row${stale ? " is-stale" : ""}${spent ? " is-spent" : ""}`}
      role="listitem"
    >
      <div className="pinned-line">
        <span className="pinned-name">
          <span className="pinned-label">{r.label}</span>
          {stale ? <span className="res-sub">gone</span> : null}
          {spent ? <span className="res-sub">none left</span> : null}
          {!stale && !editing && (details || section) ? (
            <button
              type="button"
              className="pin-btn"
              aria-expanded={open}
              aria-label={`${open ? "Hide" : "Show"} details for ${r.label}`}
              onClick={() => setOpen((o) => !o)}
            >
              Details
            </button>
          ) : null}
        </span>
        {stale ? null : <div className="pinned-value">{value}</div>}
        {stale && !editing ? (
          <button
            type="button"
            className="btn-ghost pinned-remove"
            aria-label={`Remove ${r.label} from Pinned`}
            onClick={() => update((d) => removePinAt(d, at))}
          >
            Remove
          </button>
        ) : null}
      </div>
      {open && !editing && !stale ? (
        <div className="pinned-details">
          {details}
          {section ? (
            <button type="button" className="pin-btn" onClick={() => jumpTo(section)}>
              Open full panel
            </button>
          ) : null}
        </div>
      ) : null}
      {editing ? (
        <div className="pinned-edit">
          <button
            type="button"
            className="btn-ghost"
            disabled={pos <= 0}
            aria-label={`Move ${r.label} up`}
            onClick={() => update((d) => movePinRelative(d, at, -1, visible))}
          >
            Up
          </button>
          <button
            type="button"
            className="btn-ghost"
            disabled={pos < 0 || pos >= visible.length - 1}
            aria-label={`Move ${r.label} down`}
            onClick={() => update((d) => movePinRelative(d, at, 1, visible))}
          >
            Down
          </button>
          <button
            type="button"
            className="btn-ghost"
            aria-label={`Remove ${r.label} from Pinned`}
            onClick={() => update((d) => removePinAt(d, at))}
          >
            Remove
          </button>
        </div>
      ) : null}
    </div>
  );
}

/**
 * A spell pin's inline action: the exact Cast the grouped Cast row runs
 * (spend the group's first ready copy, resolved at click time so it can never
 * spend a neighbour, plus any free metamagic armed for it in the Cast view),
 * and the same Apply/End-buff offer when the spell has an activatable effect.
 * The ready count is the number, not a formula.
 */
function SpellPinValue({
  v,
  spent,
  update,
  doc,
  sheet,
  refData,
  pools,
}: {
  v: ResolvedSpellPin;
  spent: boolean;
  update: BuilderProps["update"];
  doc: BuilderProps["doc"];
  sheet: BuilderProps["sheet"];
  refData: RefData;
  pools: readonly DerivedResourcePool[];
}) {
  const isArmed = useArmedMetamagic(doc.id);
  const ready = (
    <span className="pinned-num num">
      {v.ready}
      <span className="res-slash">{" left"}</span>
    </span>
  );
  if (v.blocked) {
    return (
      <>
        {ready}
        <span className="res-sub" title={v.blocked}>
          can't cast now
        </span>
      </>
    );
  }
  const plan = () =>
    pinnedFreePlan(doc, sheet, refData, pools, v, (id) => isArmed(spellKeyId(v.variant), id));
  const cast = (d: CharacterDoc, free = plan()): CharacterDoc =>
    v.next === undefined ? d : spendFreeMetamagic(setExpendedAt(d, v.next, true), pools, free);
  return (
    <>
      {ready}
      <span className="res-btns">
        {v.spell ? (
          <ApplyBuffButton
            spell={v.spell}
            refData={refData}
            doc={doc}
            update={update}
            casterLevel={v.casterLevel}
            spends={!spent}
            castExhausted={spent}
            onCast={(d) => cast(d)}
          />
        ) : null}
        <button
          type="button"
          className="pick-btn remove prep-cast"
          disabled={spent}
          aria-label={`Cast ${v.name}`}
          onClick={() => {
            const free = plan();
            const msg = freeMetamagicSpendMessage(free);
            update((d) => cast(d, free));
            if (msg) showToast({ message: msg });
          }}
        >
          Cast
        </button>
      </span>
    </>
  );
}
