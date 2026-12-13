/**
 * "Open what was collapsed in the way" for the jumps that land inside a
 * panel (`state/reviewFocus.ts`, the section rails, the round control's
 * expiry line). Collapsed state lives inside the section components'
 * `useCollapsed`/`useCollapsibleKey`, which a jump from elsewhere can't
 * reach. This store flips a key back open — storage write included, so the
 * panel stays open after the jump — and notifies any component that opted in
 * via `useCollapsibleKey` so its in-memory state follows.
 */
import { useCallback, useEffect, useState } from "react";

import { readStorage, writeStorage } from "./useCollapsed.js";

const listeners = new Set<() => void>();

/** Force one storage key open, notifying subscribers. */
export function expandCollapsed(key: string): void {
  if (!key) return;
  // Written even when the key has no stored value: a panel that defaults
  // collapsed reads as open from storage, so only the write can open it.
  writeStorage(key, false);
  for (const listener of listeners) listener();
}

/**
 * Open the collapsible panels a section is made of, by the keys they render as
 * `data-collapse-key`. Panels nested inside one of those keep their own state:
 * a jump shows the section, not every disclosure in it. DOM-derived so a new
 * panel becomes a jump target without a second registry to keep in sync.
 */
export function expandPanelsIn(sectionId: string): void {
  const section = document.getElementById(sectionId);
  if (!section) return;
  for (const el of section.querySelectorAll<HTMLElement>("[data-collapse-key]")) {
    const outer = el.parentElement?.closest("[data-collapse-key]");
    if (outer && section.contains(outer)) continue;
    expandCollapsed(el.dataset.collapseKey ?? "");
  }
}

/**
 * `useCollapsed` that also responds to `expandCollapsed`: re-reads the stored
 * state whenever it fires, so a forced-open reaches this component too. The
 * returned toggle still works and still persists.
 */
export function useCollapsibleKey(key: string, defaultCollapsed = false): [boolean, () => void] {
  const [collapsed, setCollapsed] = useState(() => readStorage(key, defaultCollapsed));
  const [forced, setForced] = useState(0);

  useEffect(() => {
    if (!key) return;
    const listener = () => setForced((n) => n + 1);
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  }, [key]);

  useEffect(() => {
    if (forced > 0) setCollapsed(readStorage(key, defaultCollapsed));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [forced]);

  const toggle = useCallback(() => {
    setCollapsed((c) => {
      const next = !c;
      writeStorage(key, next);
      return next;
    });
  }, [key]);

  return [collapsed, toggle];
}
