/**
 * The Sets menu in the Gear & Inventory header: save the current equipped and
 * readied choices under a name, then inspect, rename, update or delete the
 * saved setups. Applying one is the Play tab's Equipment panel; this file is
 * only the management menu.
 */

import { useCallback, useEffect, useRef, useState } from "react";
import type { EquipmentSet } from "@pf1/schema";

import {
  deleteEquipmentSet,
  equipmentSetSummary,
  equipmentSets,
  inspectEquipmentSet,
  renameEquipmentSet,
  saveEquipmentSet,
  stateWord,
  updateEquipmentSet,
} from "../../model/equipmentSets.js";
import { showToast } from "../../state/toast.js";
import type { BuilderProps } from "./types.js";

export function EquipmentSetsMenu({
  doc,
  refData,
  update,
}: Pick<BuilderProps, "doc" | "refData" | "update">) {
  const sets = equipmentSets(doc);
  const [menuOpen, setMenuOpen] = useState(false);
  const [naming, setNaming] = useState<{ mode: "save" } | { mode: "rename"; id: string } | null>(
    null,
  );
  const [nameDraft, setNameDraft] = useState("");
  const [inspecting, setInspecting] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState<string | null>(null);
  const rootRef = useRef<HTMLDivElement>(null);

  const closeMenu = useCallback(() => {
    setMenuOpen(false);
    setNaming(null);
    setInspecting(null);
    setConfirmDelete(null);
    setNameDraft("");
  }, []);

  useEffect(() => {
    if (!menuOpen) return;
    // Dismiss on click, not pointerdown: on a phone the menu opens in flow
    // above the gear list, so unmounting it on pointerdown would move the row
    // under the finger before the click lands.
    const onClick = (e: MouseEvent) => {
      const root = rootRef.current;
      // The path, not `contains(e.target)`: an inside click may already have
      // swapped the menu's content, leaving the original target detached.
      if (root && !e.composedPath().includes(root)) closeMenu();
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") closeMenu();
    };
    document.addEventListener("click", onClick);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("click", onClick);
      document.removeEventListener("keydown", onKey);
    };
  }, [menuOpen, closeMenu]);

  const startSave = () => {
    setInspecting(null);
    setConfirmDelete(null);
    setNaming({ mode: "save" });
    setNameDraft("");
  };

  const startRename = (set: EquipmentSet) => {
    setConfirmDelete(null);
    setNaming({ mode: "rename", id: set.id });
    setNameDraft(set.name);
  };

  const commitName = () => {
    const name = nameDraft.trim();
    if (!naming || !name) return;
    if (naming.mode === "save") {
      update((d) => saveEquipmentSet(d, refData, name));
      showToast({ message: `Set "${name}" saved` });
    } else {
      update((d) => renameEquipmentSet(d, naming.id, name));
    }
    setNaming(null);
    setNameDraft("");
  };

  return (
    <div className="prep-recipes gear-sets" ref={rootRef}>
      <button
        type="button"
        className="btn-ghost prep-recipes-trigger"
        aria-expanded={menuOpen}
        onClick={() => (menuOpen ? closeMenu() : setMenuOpen(true))}
      >
        Sets{sets.length > 0 ? ` (${sets.length})` : ""} ▾
      </button>
      {menuOpen && (
        <div className="prep-recipes-menu" aria-label="Equipment sets">
          {naming ? (
            <div className="prep-recipes-naming">
              <label className="prep-recipes-name-label">
                {naming.mode === "save" ? "Save current equipment as" : "Rename set"}
                <input
                  className="prep-recipes-name-input"
                  value={nameDraft}
                  autoFocus
                  maxLength={40}
                  onChange={(e) => setNameDraft(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") commitName();
                    if (e.key === "Escape") setNaming(null);
                  }}
                />
              </label>
              <div className="prep-recipes-name-actions">
                <button type="button" className="pick-btn add" onClick={commitName}>
                  {naming.mode === "save" ? "Save" : "Rename"}
                </button>
                <button type="button" className="btn-ghost" onClick={() => setNaming(null)}>
                  Cancel
                </button>
              </div>
            </div>
          ) : (
            <>
              <button type="button" className="prep-recipes-save" onClick={startSave}>
                Save current as…
              </button>
              {sets.map((set) => (
                <div key={set.id} className="prep-recipes-row">
                  <span className="prep-recipes-row-name">
                    {set.name}
                    <span className="prep-recipes-row-count">{equipmentSetSummary(doc, set)}</span>
                  </span>
                  <div className="prep-recipes-row-actions">
                    <button
                      type="button"
                      className="btn-ghost"
                      title="Overwrite this set with the current equipped and readied choices"
                      onClick={() => {
                        update((d) => updateEquipmentSet(d, refData, set.id));
                        showToast({ message: `"${set.name}" updated from current gear` });
                      }}
                    >
                      Update
                    </button>
                    <button
                      type="button"
                      className="btn-ghost"
                      title="Rename this set"
                      onClick={() => startRename(set)}
                    >
                      Rename
                    </button>
                    {confirmDelete === set.id ? (
                      <>
                        <button
                          type="button"
                          className="pick-btn remove"
                          onClick={() => {
                            update((d) => deleteEquipmentSet(d, set.id));
                            setConfirmDelete(null);
                          }}
                        >
                          Delete
                        </button>
                        <button
                          type="button"
                          className="btn-ghost"
                          onClick={() => setConfirmDelete(null)}
                        >
                          Keep
                        </button>
                      </>
                    ) : (
                      <button
                        type="button"
                        className="btn-ghost"
                        title="Delete this set"
                        onClick={() => setConfirmDelete(set.id)}
                      >
                        Delete
                      </button>
                    )}
                    <button
                      type="button"
                      className="btn-ghost"
                      aria-expanded={inspecting === set.id}
                      onClick={() => setInspecting(inspecting === set.id ? null : set.id)}
                    >
                      Inspect
                    </button>
                  </div>
                  {inspecting === set.id && (
                    <div className="prep-recipes-inspect">
                      <div className="prep-recipes-inspect-level">
                        <ul>
                          {inspectEquipmentSet(doc, refData, set).map((row, i) => {
                            const state = stateWord(row.kind, row.on);
                            const now =
                              row.current === undefined
                                ? "missing"
                                : stateWord(row.kind, row.current);
                            return (
                              <li key={i} className="equip-set-inspect-row">
                                <span>{row.label}</span>
                                <span className="prep-recipes-row-count">
                                  {now === "missing" || now === state
                                    ? now
                                    : `${state}, now ${now}`}
                                </span>
                              </li>
                            );
                          })}
                        </ul>
                      </div>
                    </div>
                  )}
                </div>
              ))}
              {sets.length === 0 && (
                <p className="hint prep-recipes-none">
                  No sets yet. Equip and ready what this setup needs, then save it under a name.
                </p>
              )}
            </>
          )}
        </div>
      )}
    </div>
  );
}
