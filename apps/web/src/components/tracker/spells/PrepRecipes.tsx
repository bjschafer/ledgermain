/**
 * The Recipes menu in a caster's Prepare view: save the current loadout
 * under a name, then re-apply it at a new day (or mid-day, while nothing is
 * spent) instead of rebuilding every level by hand. Planning is pure
 * (`model/prepRecipes.ts` `planRecipe`); this file is only the menu, the
 * inline apply preview and the entry management.
 */

import { useEffect, useMemo, useRef, useState } from "react";
import type { PrepRecipe, RefData } from "@pf1/schema";
import { metamagicDef } from "@pf1/engine";

import {
  applyRecipe,
  deleteRecipe,
  planRecipe,
  preparationContext,
  renameRecipe,
  recipesForCaster,
  saveRecipe,
  updateRecipe,
  type RecipePlan,
} from "../../../model/prepRecipes.js";
import { showToast } from "../../../state/toast.js";
import type { BuilderProps } from "../../builder/types.js";

export function PrepRecipes({
  doc,
  sheet,
  refData,
  update,
  casterTag,
}: BuilderProps & { casterTag: string }) {
  const ctx = useMemo(
    () => preparationContext(doc, sheet, refData, casterTag),
    [doc, sheet, refData, casterTag],
  );
  const recipes = recipesForCaster(doc, casterTag);
  const [menuOpen, setMenuOpen] = useState(false);
  const [naming, setNaming] = useState<{ mode: "save" } | { mode: "rename"; id: string } | null>(
    null,
  );
  const [nameDraft, setNameDraft] = useState("");
  const [previewing, setPreviewing] = useState<{ docId: string; recipeId: string } | null>(null);
  // Resolved from the current document on every render, so switching
  // characters or a recipe edited elsewhere never applies a stale copy.
  const previewRecipe =
    previewing?.docId === doc.id
      ? recipes.find((recipe) => recipe.id === previewing.recipeId)
      : undefined;
  const preview = useMemo<{ recipe: PrepRecipe; plan: RecipePlan } | null>(
    () =>
      ctx && previewRecipe
        ? { recipe: previewRecipe, plan: planRecipe(ctx, refData, previewRecipe) }
        : null,
    [ctx, refData, previewRecipe],
  );
  const [confirmDelete, setConfirmDelete] = useState<string | null>(null);
  const [inspecting, setInspecting] = useState<string | null>(null);
  const rootRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!menuOpen) return;
    const onPointerDown = (e: PointerEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) setMenuOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setMenuOpen(false);
    };
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [menuOpen]);

  const closeMenu = () => {
    setMenuOpen(false);
    setNaming(null);
    setConfirmDelete(null);
    setNameDraft("");
  };

  const startSave = () => {
    setPreviewing(null);
    setInspecting(null);
    setConfirmDelete(null);
    setNaming({ mode: "save" });
    setNameDraft("");
  };

  const startRename = (recipe: PrepRecipe) => {
    setNaming({ mode: "rename", id: recipe.id });
    setNameDraft(recipe.name);
  };

  const commitName = () => {
    const name = nameDraft.trim();
    if (!naming || !name) return;
    if (naming.mode === "save") {
      update((d) => saveRecipe(d, refData, casterTag, name));
      showToast({ message: `Recipe "${name}" saved` });
    } else {
      update((d) => renameRecipe(d, naming.id, name));
    }
    setNaming(null);
    setNameDraft("");
  };

  const startApply = (recipe: PrepRecipe) => {
    if (!ctx) return;
    setNaming(null);
    setConfirmDelete(null);
    setInspecting(null);
    setPreviewing({ docId: doc.id, recipeId: recipe.id });
  };

  const confirmApply = () => {
    if (!ctx || !preview) return;
    const { recipe, plan } = preview;
    const name = recipe.name;
    update((d) => applyRecipe(d, refData, ctx, recipe).doc, {
      logAs: {
        text: `Prepared from "${name}"`,
        tone: "neutral",
        kind: "spell",
      },
    });
    setPreviewing(null);
    closeMenu();
    const skipped = plan.skippedCount;
    showToast({
      message:
        skipped > 0
          ? `Applied "${name}"; ${skipped} entr${skipped === 1 ? "y" : "ies"} skipped`
          : `Applied "${name}"`,
    });
  };

  const spentBlocked = ctx?.anyExpended ?? false;

  return (
    <div className="prep-recipes" ref={rootRef}>
      <button
        type="button"
        className="btn-ghost prep-recipes-trigger"
        aria-expanded={menuOpen}
        aria-haspopup="true"
        onClick={() => (menuOpen ? closeMenu() : setMenuOpen(true))}
      >
        Recipes{recipes.length > 0 ? ` (${recipes.length})` : ""} ▾
      </button>
      {menuOpen && (
        <div className="prep-recipes-menu" aria-label="Preparation recipes">
          {naming ? (
            <div className="prep-recipes-naming">
              <label className="prep-recipes-name-label">
                {naming.mode === "save" ? "Save current loadout as" : "Rename recipe"}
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
          ) : preview ? (
            <div className="prep-recipes-preview">
              <p className="prep-recipes-preview-title">
                Apply <b>{preview.recipe.name}</b>
                {preview.plan.skippedCount === 0
                  ? ": everything lands."
                  : `: ${preview.plan.skippedCount} entr${
                      preview.plan.skippedCount === 1 ? "y" : "ies"
                    } can't be prepared:`}
              </p>
              <ul className="prep-recipes-preview-list">
                {preview.plan.outcomes
                  .filter((o) => o.reason !== null)
                  .map((o, i) => (
                    <li key={i} className="prep-recipes-skip">
                      <span className="prep-recipes-skip-spell">
                        {refData.spells[o.spellId]?.name ?? o.spellId}
                      </span>
                      <span className="prep-recipes-skip-reason">{o.reason}</span>
                    </li>
                  ))}
              </ul>
              <p className="hint">Replaces this caster's current loadout.</p>
              <div className="prep-recipes-preview-actions">
                <button
                  type="button"
                  className="pick-btn add"
                  onClick={confirmApply}
                  disabled={preview.plan.applicable.length === 0}
                >
                  Apply
                </button>
                <button type="button" className="btn-ghost" onClick={() => setPreviewing(null)}>
                  Cancel
                </button>
              </div>
            </div>
          ) : (
            <>
              <button type="button" className="prep-recipes-save" onClick={startSave}>
                Save current as…
              </button>
              {recipes.map((recipe) => (
                <div key={recipe.id} className="prep-recipes-row">
                  <span className="prep-recipes-row-name">
                    {recipe.name}
                    <span className="prep-recipes-row-count">
                      {recipe.entries.length} spell{recipe.entries.length === 1 ? "" : "s"}
                    </span>
                  </span>
                  <div className="prep-recipes-row-actions">
                    <button
                      type="button"
                      className="pick-btn add"
                      title={
                        spentBlocked
                          ? "Spent slots: pick it at New day"
                          : "Replace this caster's loadout with this recipe"
                      }
                      disabled={spentBlocked}
                      onClick={() => startApply(recipe)}
                    >
                      Apply
                    </button>
                    <button
                      type="button"
                      className="btn-ghost"
                      title="Overwrite this recipe with the current loadout"
                      onClick={() => {
                        update((d) => updateRecipe(d, refData, recipe.id) ?? d);
                        showToast({ message: `"${recipe.name}" updated from current loadout` });
                      }}
                    >
                      Update
                    </button>
                    <button
                      type="button"
                      className="btn-ghost"
                      title="Rename this recipe"
                      onClick={() => startRename(recipe)}
                    >
                      Rename
                    </button>
                    {confirmDelete === recipe.id ? (
                      <>
                        <button
                          type="button"
                          className="pick-btn remove"
                          onClick={() => {
                            update((d) => deleteRecipe(d, recipe.id));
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
                        title="Delete this recipe"
                        onClick={() => setConfirmDelete(recipe.id)}
                      >
                        Delete
                      </button>
                    )}
                    <button
                      type="button"
                      className="btn-ghost"
                      aria-expanded={inspecting === recipe.id}
                      onClick={() => setInspecting(inspecting === recipe.id ? null : recipe.id)}
                    >
                      Inspect
                    </button>
                  </div>
                  {inspecting === recipe.id && (
                    <div className="prep-recipes-inspect">
                      {inspectGroups(refData, recipe).map((group) => (
                        <div key={group.label} className="prep-recipes-inspect-level">
                          <span className="prep-recipes-inspect-label">{group.label}</span>
                          <ul>
                            {group.items.map((item, i) => (
                              <li key={i}>{item}</li>
                            ))}
                          </ul>
                        </div>
                      ))}
                      {recipe.entries.length === 0 && <p className="hint">Empty recipe.</p>}
                    </div>
                  )}
                </div>
              ))}
              {recipes.length === 0 && (
                <p className="hint prep-recipes-none">
                  No recipes yet. Prepare a day's spells, then save them under a name.
                </p>
              )}
            </>
          )}
        </div>
      )}
    </div>
  );
}

/** Inspect: the recipe grouped by (slot kind, level), prepared-row style. */
function inspectGroups(refData: RefData, recipe: PrepRecipe): { label: string; items: string[] }[] {
  const buckets = new Map<string, string[]>();
  for (const entry of recipe.entries) {
    const spell = refData.spells[entry.spellId];
    const name = spell?.name ?? entry.spellId;
    const feats = (entry.metamagic ?? [])
      .map((m) => metamagicDef(m.slug)?.name ?? m.slug)
      .join(", ");
    const line = feats ? `${name} (${feats})` : name;
    const bucketKey = entry.kind ?? "normal";
    // Level is re-derived at apply time; for inspection show the entry order.
    (buckets.get(bucketKey) ?? buckets.set(bucketKey, []).get(bucketKey)!).push(line);
  }
  return [...buckets.entries()].map(([kind, items]) => ({
    label: kind === "domain" ? "Domain slots" : kind === "school" ? "School slots" : "Class slots",
    items,
  }));
}
