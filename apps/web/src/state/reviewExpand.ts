/**
 * "Open what was collapsed in the way" for the Build review's jumps
 * (`state/reviewFocus.ts`): collapsed state lives inside the section
 * components' `useCollapsed`, which the review can't reach. This store
 * flips a key back open — storage write included, so the panel stays open
 * after the jump — and notifies any component that opted in via
 * `useCollapsibleKey` so its in-memory state follows.
 */
import { useCallback, useEffect, useState } from "react";

import { readStorage, writeStorage } from "./useCollapsed.js";

const listeners = new Set<() => void>();

/** Force one storage key open, notifying subscribers. No-op if already open. */
export function expandCollapsed(key: string): void {
  if (!key) return;
  if (readStorage(key, false)) writeStorage(key, false);
  for (const listener of listeners) listener();
}

/**
 * `useCollapsed` that also responds to review jumps: re-reads the stored
 * state whenever `expandCollapsed` fires, so a forced-open reaches this
 * component too. The returned toggle still works and still persists.
 */
export function useCollapsibleKey(key: string, defaultCollapsed = false): [boolean, () => void] {
  const [collapsed, setCollapsed] = useState(() => readStorage(key, defaultCollapsed));
  const [forced, setForced] = useState(0);

  useEffect(() => {
    const listener = () => setForced((n) => n + 1);
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  }, []);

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
