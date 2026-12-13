import { useEffect, useMemo, useRef, useState } from "react";
import type { PrepRecipe } from "@pf1/schema";

import { getNegativeLevels } from "../../model/afflictions.js";
import { applyRecipe, preparationContext, recipesForCaster } from "../../model/prepRecipes.js";
import { restNewDay } from "../../model/rest.js";
import { showToast } from "../../state/toast.js";
import type { BuilderProps } from "../builder/types.js";
import { casterClassesOf } from "../../model/spellcasting.js";

const KEEP = "__keep__";

/**
 * One-click "new day" rest. Composes the HP, ability-damage, resource-pool,
 * and prepared/spontaneous-spell resets. The independent panel buttons (HP's
 * Rest, Resources' Refill all, each caster's Refresh slots) stay put for a
 * solo top-off mid-session, e.g. just draining a wand, which doesn't warrant
 * a full rest.
 *
 * When any caster class holds saved preparation recipes, a small `▾` beside
 * the button opens one recipe pick per caster ("Keep current" or a recipe
 * name). Start day applies the picks to the already-rested doc inside the
 * same single update as the rest itself: one log line, one Undo.
 *
 * Temporary negative levels are never auto-cleared by rest (PF1 RAW requires
 * a Fortitude save 24h after each was gained, rolled at the table) — while
 * any are present this bar shows a standing reminder, not just right after
 * clicking "New day".
 *
 * A full New Day would otherwise reset HP/slots/pools/buffs with no receipt of
 * what changed and no way back from a fat-fingered click. `restNewDay`'s
 * `summary` gives the receipt; the toast's Undo action restores the pre-rest
 * doc via `undoLast`.
 */
export function NewDayBar({ doc, sheet, refData, update, undoLast }: BuilderProps) {
  const tempNegLevels = getNegativeLevels(doc).temporary;

  // Casters that have recipes to pick from, with the class's display name.
  const castersWithRecipes = useMemo(
    () =>
      casterClassesOf(doc, refData)
        .map(({ tag }) => ({
          tag,
          name: refData.classes[tag]?.name ?? tag,
          recipes: recipesForCaster(doc, tag),
        }))
        .filter((c) => c.recipes.length > 0),
    [doc, refData],
  );
  const [picksOpen, setPicksOpen] = useState(false);
  const [picks, setPicks] = useState<Record<string, string>>({});
  const rootRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!picksOpen) return;
    const onPointerDown = (e: PointerEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) setPicksOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setPicksOpen(false);
    };
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [picksOpen]);

  /** Rest, then apply the chosen recipes to the rested doc — one transition. */
  const startDay = (applyPicks: Record<string, PrepRecipe | undefined>) => {
    const result = restNewDay(doc, sheet, refData);
    let next = result.doc;
    const appliedNames: string[] = [];
    const skippedNotes: string[] = [];
    for (const { tag } of casterClassesOf(doc, refData)) {
      const recipe = applyPicks[tag];
      if (!recipe) continue;
      // The context must be re-derived against the RESTED doc: applying a
      // recipe is only safe once rest has un-spent the caster's slots.
      const ctx = preparationContext(next, sheet, refData, tag);
      if (!ctx) continue;
      const applied = applyRecipe(next, refData, ctx, recipe);
      next = applied.doc;
      appliedNames.push(`${refData.classes[tag]?.name ?? tag}: "${recipe.name}"`);
      if (applied.plan.skippedCount > 0) {
        skippedNotes.push(
          `${applied.plan.skippedCount} entr${applied.plan.skippedCount === 1 ? "y" : "ies"} skipped`,
        );
      }
    }
    const receiptParts = [result.summary, ...result.reminders].filter(Boolean);
    if (appliedNames.length > 0) receiptParts.push(`prepared ${appliedNames.join(", ")}`);
    const receipt = receiptParts.join(" · ");
    // One line for the whole rest plus recipe picks. Diffing a New Day field
    // by field would spend a screenful of the log restating the receipt below.
    update(() => next, {
      logAs: {
        text: receipt ? `New day: ${receipt}` : "New day",
        tone: "healing",
        kind: "rest",
      },
    });
    showToast({
      message:
        skippedNotes.length > 0
          ? `${receipt || "New day"} (${skippedNotes.join(", ")})`
          : receipt || "New day: nothing to refresh",
      action: undoLast ? { label: "Undo", onAction: undoLast } : undefined,
    });
    setPicks({});
    setPicksOpen(false);
  };

  const selectedRecipe = (tag: string): PrepRecipe | undefined => {
    const id = picks[tag];
    if (!id || id === KEEP) return undefined;
    return recipesForCaster(doc, tag).find((r) => r.id === id);
  };

  return (
    <div className="new-day-bar" ref={rootRef}>
      <div className="new-day-controls">
        <button
          type="button"
          className="btn-ghost new-day"
          onClick={() => {
            if (picksOpen) {
              const applyPicks: Record<string, PrepRecipe | undefined> = {};
              for (const { tag } of castersWithRecipes) applyPicks[tag] = selectedRecipe(tag);
              startDay(applyPicks);
            } else {
              startDay({});
            }
          }}
        >
          {picksOpen ? "Start day" : "New day"}
        </button>
        {castersWithRecipes.length > 0 && (
          <button
            type="button"
            className="btn-ghost new-day-caret"
            aria-expanded={picksOpen}
            aria-haspopup="true"
            title="Pick preparation recipes for the new day"
            onClick={() => setPicksOpen((v) => !v)}
          >
            ▾
          </button>
        )}
      </div>
      {picksOpen && (
        <div className="new-day-picks">
          {castersWithRecipes.map(({ tag, name, recipes }) => (
            <label key={tag} className="new-day-pick">
              <span>{name}</span>
              <select
                value={picks[tag] ?? KEEP}
                onChange={(e) => setPicks((p) => ({ ...p, [tag]: e.target.value }))}
              >
                <option value={KEEP}>Keep current</option>
                {recipes.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.name}
                  </option>
                ))}
              </select>
            </label>
          ))}
        </div>
      )}
      {tempNegLevels > 0 ? (
        <div className="affliction-warn new-day-reminder">
          <b>
            {tempNegLevels} temporary negative level{tempNegLevels === 1 ? "" : "s"}
          </b>
          : save to remove (Fortitude save 24h after each was gained; not cleared by rest).
        </div>
      ) : null}
    </div>
  );
}
