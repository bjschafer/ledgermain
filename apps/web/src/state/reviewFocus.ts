/**
 * "Take the reader to the control" plumbing for the Build review panel
 * (`BuildReviewPanel.tsx`). The review's entries name their target as data
 * (see `model/buildReview.ts`'s `ReviewTarget`); landing there needs three
 * things an anchor scroll alone can't do — open a panel or subsection the
 * player collapsed, preselect the caster class a multiclass picker should
 * show, and focus the control itself.
 *
 * Same module-level pub/sub shape as `state/toast.ts` and
 * `state/navigation.ts`: the review panel publishes, the section components
 * subscribe, and nothing threads a callback through the whole builder tree
 * for three one-line reactions.
 */

import { useEffect, useSyncExternalStore } from "react";

import type { ReviewTarget } from "../model/buildReview.js";
import { expandCollapsed } from "./panelExpand.js";

/**
 * Storage keys (`Panel`'s `storageKey` / `useCollapsed`'s key) that a jump
 * into each section may need opened first — the section's own panel, plus
 * the subsections a review entry can land inside.
 */
const PANEL_KEYS: Record<string, string[]> = {
  "section-abilities": ["panel:AbilityScores", "subsection:AbilityIncreases"],
  "section-race": ["panel:Race"],
  "section-classes": ["panel:Classes"],
  "section-skills": ["panel:Skills"],
  "section-feats": ["panel:Feats"],
  "section-traits": ["panel:Traits"],
  "section-gear": ["panel:Gear"],
  "section-spells": ["panel:Spells"],
};

/**
 * Open everything a review target may hide behind, then scroll to and focus
 * the entry's named control. Called after the section anchor scroll lands.
 * The `focus` selector is scoped to the target's own section, so two
 * sections can never steal each other's `.subsection`-shaped matches.
 */
export function focusReviewTarget(target: ReviewTarget): void {
  for (const key of PANEL_KEYS[target.section] ?? []) expandCollapsed(key);
  if (!target.focus) return;
  const section = document.getElementById(target.section);
  const el = section?.querySelector<HTMLElement>(target.focus);
  if (!el) return;
  el.scrollIntoView({ block: "center", behavior: "auto" });
  el.focus({ preventScroll: true });
}

/** The caster class a multiclass Spells section should preselect, until it does. */
let nextCaster: string | null = null;
const casterListeners = new Set<() => void>();

function publishCaster(classTag: string | null): void {
  nextCaster = classTag;
  for (const listener of casterListeners) listener();
}

/** Preselect `classTag` in the Build Spells section's class switcher. */
export function buildReviewCaster(classTag: string): void {
  publishCaster(classTag);
}

/**
 * Runs `select` for each requested class. A request is spent once applied, so
 * remounting the section keeps whatever the player picked since.
 */
export function useReviewCaster(select: (classTag: string) => void): void {
  const requested = useSyncExternalStore(
    (listener) => {
      casterListeners.add(listener);
      return () => casterListeners.delete(listener);
    },
    () => nextCaster,
    () => null,
  );
  useEffect(() => {
    if (requested === null) return;
    select(requested);
    publishCaster(null);
  }, [requested, select]);
}
