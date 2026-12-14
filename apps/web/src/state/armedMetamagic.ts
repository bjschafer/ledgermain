/**
 * Which free-metamagic sources are armed for which spell, shared by the Cast
 * view and the Pinned section so either Cast button spends the same pool.
 * Transient by design: arming applies at cast time and never enters the doc.
 * Keyed by character id, so switching characters never carries a toggle over.
 */
import { useCallback, useSyncExternalStore } from "react";

let armed: ReadonlySet<string> = new Set();
const listeners = new Set<() => void>();

const keyOf = (docId: string, spellKey: string, sourceId: string) =>
  `${docId}\n${spellKey}\n${sourceId}`;

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

const snapshot = () => armed;

export function toggleArmedMetamagic(docId: string, spellKey: string, sourceId: string): void {
  const key = keyOf(docId, spellKey, sourceId);
  const next = new Set(armed);
  if (!next.delete(key)) next.add(key);
  armed = next;
  for (const listener of listeners) listener();
}

/** Whether `sourceId` is armed for `spellKey` ({@link spellKeyId}) on this character. */
export function useArmedMetamagic(docId: string): (spellKey: string, sourceId: string) => boolean {
  const current = useSyncExternalStore(subscribe, snapshot, snapshot);
  return useCallback(
    (spellKey: string, sourceId: string) => current.has(keyOf(docId, spellKey, sourceId)),
    [current, docId],
  );
}
