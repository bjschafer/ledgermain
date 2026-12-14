/**
 * The Play tab's Equipment panel: switch between the named equipment sets
 * saved in Build. Tapping a set previews the whole switch (which rows turn on
 * or off, what went missing, any slot conflict, the sheet's numeric delta);
 * Apply commits it in one `update()`, so the session log gets one line and one
 * Undo.
 */

import { useMemo, useState } from "react";
import type { EquipmentSet } from "@pf1/schema";

import {
  applyEquipmentSet,
  equipmentSetMatches,
  equipmentSetSummary,
  equipmentSets,
  planEquipmentSet,
  stateWord,
  type EquipmentSetPlan,
} from "../../model/equipmentSets.js";
import { SLOT_LABEL } from "../../model/gearCategories.js";
import { previewDoc } from "../../model/sheetDelta.js";
import { BagIcon } from "../icons.js";
import { Panel } from "../builder/Panel.js";
import { DeltaList } from "../builder/DeltaList.js";
import type { BuilderProps } from "../builder/types.js";

export function EquipmentPanel({
  doc,
  sheet,
  refData,
  update,
}: Pick<BuilderProps, "doc" | "sheet" | "refData" | "update">) {
  const sets = useMemo(() => equipmentSets(doc), [doc]);
  // Each closed row only needs to know whether applying it would move
  // anything; the full candidate is built for the open set alone.
  const matches = useMemo(
    () => new Map(sets.map((set) => [set.id, equipmentSetMatches(doc, set)])),
    [doc, sets],
  );
  const [openId, setOpenId] = useState<string | null>(null);
  const openSet = sets.find((set) => set.id === openId);
  const openPlan = useMemo(
    () => (openSet ? planEquipmentSet(doc, refData, openSet) : undefined),
    [doc, refData, openSet],
  );
  if (sets.length === 0) return null;

  return (
    <Panel title="Equipment" icon={<BagIcon />} storageKey="panel:Equipment" resizable={false}>
      <div className="res-list" role="list" aria-label="Equipment sets">
        {sets.map((set) => {
          const open = openId === set.id;
          return (
            <div key={set.id} className="res-row equip-set-row" role="listitem">
              <button
                type="button"
                className="equip-set-head"
                aria-expanded={open}
                onClick={() => setOpenId(open ? null : set.id)}
              >
                <span className="res-name">{set.name}</span>
                <span className="res-sub">
                  {equipmentSetSummary(doc, set)}
                  {matches.get(set.id) ? " · current" : ""}
                </span>
              </button>
              {open && openPlan ? (
                <SetPreview
                  doc={doc}
                  sheet={sheet}
                  refData={refData}
                  set={set}
                  plan={openPlan}
                  onClose={() => setOpenId(null)}
                  update={update}
                />
              ) : null}
            </div>
          );
        })}
      </div>
    </Panel>
  );
}

function SetPreview({
  doc,
  sheet,
  refData,
  set,
  plan,
  onClose,
  update,
}: Pick<BuilderProps, "doc" | "sheet" | "refData" | "update"> & {
  set: EquipmentSet;
  plan: EquipmentSetPlan;
  onClose: () => void;
}) {
  const preview = useMemo(
    () => previewDoc(doc, refData, () => plan.candidate, {}, { before: sheet }),
    [doc, refData, sheet, plan],
  );
  // Only a moved candidate is worth applying. Skipped (sold/removed) entries
  // still show below, but applying them would close the preview with no
  // switch, no log line and no Undo step.
  const empty = plan.candidate === doc;
  const maxBefore = preview.before.hp.max;
  const maxAfter = preview.after.hp.max;
  const current = doc.live.hp.current;
  // A set switch never heals: a raised max leaves current alone, and a lowered
  // one only moves current when the old value would be illegal.
  const clamped = Math.min(current, maxAfter);

  const apply = () => {
    update((d) => applyEquipmentSet(d, refData, set.id), {
      logAs: { text: `Switched to "${set.name}"`, tone: "neutral", kind: "item" },
      preserveCurrentHp: true,
    });
    onClose();
  };

  return (
    <div className="equip-set-preview">
      <p className="equip-set-preview-title">
        Apply <b>{set.name}</b>
      </p>
      {plan.changes.length > 0 || plan.skipped.length > 0 || plan.endedBuffs.length > 0 ? (
        <ul className="prep-recipes-preview-list">
          {plan.changes.map((change) => (
            <li key={`${change.kind}:${change.index}`} className="equip-set-change">
              <span>{change.label}</span>
              <span className="hint">{stateWord(change.kind, change.on)}</span>
            </li>
          ))}
          {plan.endedBuffs.map((ended) => (
            <li key={ended.instanceId} className="equip-set-change">
              <span>{ended.buff}</span>
              <span className="hint">ended: {ended.item} off</span>
            </li>
          ))}
          {plan.skipped.map((skip) => (
            <li key={`${skip.kind}:${skip.instanceId}`} className="equip-set-change is-skip">
              <span>{skip.label}</span>
              <span className="hint">sold or removed</span>
            </li>
          ))}
        </ul>
      ) : null}
      {maxAfter !== maxBefore ? (
        <p className="hint equip-set-hp">
          {maxAfter > maxBefore
            ? `Max HP rises to ${maxAfter}; current HP stays ${current}.`
            : clamped < current
              ? `Max HP falls to ${maxAfter}; current HP drops ${current} → ${clamped}.`
              : `Max HP falls to ${maxAfter}; current HP stays ${current}.`}
        </p>
      ) : null}
      {plan.conflicts.map((conflict) => (
        <p key={conflict.slot} className="hint equip-set-conflict">
          {SLOT_LABEL[conflict.slot] ?? conflict.slot} slot: {conflict.names.join(", ")} can't be
          worn together.
        </p>
      ))}
      {plan.notes.map((note) => (
        <p key={note} className="hint">
          {note}
        </p>
      ))}
      <DeltaList preview={preview} />
      {empty ? (
        <p className="hint">
          {plan.skipped.length > 0
            ? "Nothing to apply: everything still carried already matches."
            : "Everything already matches."}
        </p>
      ) : null}
      <div className="prep-recipes-preview-actions">
        <button type="button" className="pick-btn add" onClick={apply} disabled={empty}>
          Apply
        </button>
        <button type="button" className="btn-ghost" onClick={onClose}>
          Cancel
        </button>
      </div>
    </div>
  );
}
