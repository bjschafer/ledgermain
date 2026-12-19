/**
 * The single React binding between the pure model, the engine, and persistence.
 * Components stay thin: they read `doc`/`sheet` and call `update(fn)` with a pure
 * transition from `model/doc`. `compute()` is pure and cheap, so the derived
 * sheet is recomputed on every document change.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { classByTag, compute, deriveResourcePools } from "@pf1/engine";
import type { CharacterDoc, DerivedSheet, RefData } from "@pf1/schema";

import {
  type CharacterSummary,
  createCharacter as createCharacterDb,
  db,
  deleteCharacter as deleteCharacterDb,
  importCharacter as importCharacterDb,
  listCharacters,
  loadCharacter as loadCharacterDb,
  loadActive,
  loadOrCreateActive,
  resetAllCharacters,
} from "../db/characters.js";
import { parseLocationHash } from "../model/appLocation.js";
import { attentionBadges, firstAttentionSection } from "../model/buildSections.js";
import {
  abilityIncreasesByLevel,
  reconcileFavoredClassBonus,
  reconcileWeaponSnapshots,
} from "../model/doc.js";
import { migrateDoc } from "../model/migrations.js";
import { HERO_POINT_CAP, heroPoints, heroPointsEnabled } from "../model/heroPoints.js";
import { reconcileCurrentHp } from "../model/hp.js";
import { resolveRefData } from "../model/homebrew.js";
import { localId } from "../model/ids.js";
import { reconcileGrantedCantrips } from "../model/preparedSpells.js";
import {
  classifyTransition,
  pushLogEntry,
  type SessionLogEntry,
  type SessionLogKind,
} from "../model/sessionLog.js";
import { loadRefData } from "../refdata/loader.js";
import { pushOnChange, runOpenSync, type PushOutcome } from "../sync/backgroundSync.js";
import { deleteRemoteCharacter, isUnauthorized, logout as apiLogout } from "../sync/client.js";
import { apiBaseUrl } from "../sync/config.js";
import {
  acceptRemoteDoc,
  forceOverwriteDoc,
  splitConflict,
  type SyncConflict,
} from "../sync/planSync.js";
import {
  clearSessionExpired,
  clearStoredToken,
  consumeSessionFragment,
  getStoredToken,
  isSessionExpired,
  loginUrl,
  markSessionExpired,
  parseSessionFragment,
} from "../sync/session.js";
import { dexieSyncStore } from "../sync/store.js";
import type { SyncStatus } from "../sync/status.js";
import { requestJump } from "./navigation.js";
import { deviceName, stampLocalSave } from "./deviceName.js";
import { setFlushBeforeReload } from "./loadChunk.js";
import { clearAllSessionLogs, readSessionLog, writeSessionLog } from "./sessionLog.js";
import { showToast } from "./toast.js";
import {
  consumeSnapshot,
  createUndoHistoryState,
  invalidateSnapshot,
  nextUndoLine,
  observeTransition,
  undoDepth,
} from "./undoSnapshot.js";

/**
 * Load-time normalization applied to every doc entering this hook's state
 * (initial load, switch/create/import/reset/delete, a remote pull landing on
 * the active doc, conflict resolution). Catalog weapon snapshots are repaired
 * without replacing player overrides; granted cantrips and favored-class
 * bonuses are reconciled against the current class levels.
 */
function reconcileLoadedDoc(doc: CharacterDoc, refData: RefData): CharacterDoc {
  return reconcileWeaponSnapshots(
    reconcileFavoredClassBonus(reconcileGrantedCantrips(doc, refData), refData),
    refData,
  );
}

export type LoadStatus = "loading" | "ready" | "error";

export type ConflictResolution = "reload" | "overwrite" | "keep-both";

// Regaining focus re-syncs, but not more often than this: each pass lists the
// account's characters, and alt-tabbing at the table shouldn't cost one each time.
const RESYNC_THROTTLE_MS = 60_000;

/** Per-call options for {@link CharacterStore.update}. */
export interface UpdateOptions {
  /**
   * The session-log line this transition should produce, instead of whatever
   * diffing the two documents would say. For the transitions that move half of
   * `live.*` at once and would otherwise fill the log with the fields they
   * touched: a New Day rest already writes its own receipt (`model/rest.ts`'s
   * `newDaySummary`), and that receipt is the line worth keeping.
   */
  logAs?: { text: string; tone: SessionLogEntry["tone"]; kind: SessionLogKind };
  /** Clamp current HP to a lowered max in the same edit, without topping up a raised max. */
  preserveCurrentHp?: boolean;
}

export interface CharacterStore {
  status: LoadStatus;
  error?: string;
  refData?: RefData;
  doc?: CharacterDoc;
  sheet?: DerivedSheet;
  /** This browser held no characters when the app loaded. */
  firstVisit: boolean;
  /** Saved characters on this device, most-recently-active first. */
  characters: CharacterSummary[];
  /** True while a character-management action (below) is in flight. */
  actionPending: boolean;
  /** Message from the most recent failed character-management action, if any. */
  actionError?: string;
  /** Dismiss the current `actionError` without taking another action. */
  clearActionError: () => void;
  /** Apply a pure transition (from model/doc) to the working document. */
  update: (fn: (doc: CharacterDoc) => CharacterDoc, options?: UpdateOptions) => void;
  /**
   * Undo: walks back the newest change that wrote a session-log line and
   * removes that line, through the same `setDoc` path `update()` uses (so
   * compute + the autosave/push effects below all fire normally). Unlogged
   * edits made since survive it (see `state/undoSnapshot.ts`). Steps back
   * through a bounded history, so two damage taps take two presses to walk
   * out of. Never redoes — a step walked
   * back is gone. No-op once the history is empty, or if the active character
   * changed since the snapshots were taken (switch/create/import/reset/delete,
   * a remote pull/delete, or conflict resolution all invalidate it).
   */
  undoLast: () => void;
  /**
   * Whether `undoLast` currently has a step to walk back. Lets a control offer
   * itself only when it would do something, which matters now that undo is
   * more than one deep: the toast that raised it is long gone by the third
   * press.
   */
  canUndo: boolean;
  /** The session-log line the next undo takes back, so the log can mark it. */
  undoNextLineId: string | undefined;
  /**
   * The passive session log for the active character, oldest first — what hit
   * you, what you shook off (see `model/sessionLog.ts`). Device-local, not part
   * of the document.
   */
  sessionLog: SessionLogEntry[];
  /** Forget the active character's session log. */
  clearSessionLog: () => void;
  /** Make a different saved character the active one. */
  switchCharacter: (id: string) => Promise<void>;
  /** Create a brand-new blank character and make it active. */
  createCharacter: () => Promise<void>;
  /** Adopt an already-parsed/validated imported document as the active character. */
  importCharacter: (doc: CharacterDoc) => Promise<void>;
  /** Wipe every saved character on this device and start over with one blank doc. */
  resetAll: () => Promise<void>;
  /** Delete a single saved character; another (or a fresh blank one) becomes active. */
  deleteCharacter: (id: string) => Promise<void>;
  /**
   * Background sync status. `"disabled"` when `VITE_API_URL` isn't configured
   * — sync never makes a network call in that case, matching local-only
   * behavior exactly.
   */
  syncStatus: SyncStatus;
  /** Redirect to Discord OAuth login. No-op if sync is disabled. */
  signIn: () => Promise<void>;
  /** Sign out of sync on this device — clears the local session token; characters stay local. */
  signOut: () => Promise<void>;
  /**
   * Resolve a sync conflict (only meaningful while `syncStatus.kind ===
   * "conflict"`): `"reload"` discards local edits and adopts the server's
   * copy; `"overwrite"` keeps local edits and force-pushes past the
   * server's version; `"keep-both"` adopts the server's copy and saves the
   * local edits as a separate character. This never auto-picks a side.
   */
  resolveConflict: (action: ConflictResolution) => Promise<void>;
}

export function useCharacter(): CharacterStore {
  const [status, setStatus] = useState<LoadStatus>("loading");
  const [error, setError] = useState<string>();
  // Raw vendored RefData, as loaded from `refdata/loader.ts` — never carries
  // homebrew content. `refData` (below, computed) is the one everything
  // downstream (compute(), components, model helpers) actually receives.
  const [rawRefData, setRawRefData] = useState<RefData>();
  const [doc, setDoc] = useState<CharacterDoc>();
  const [characters, setCharacters] = useState<CharacterSummary[]>([]);
  const [firstVisit, setFirstVisit] = useState(false);
  const [actionPending, setActionPending] = useState(false);
  const [actionError, setActionError] = useState<string>();
  // Seeded synchronously, so the masthead never offers a signed-in player a
  // sign-in while the data loads. A stored token, or one the sign-in redirect
  // just left in the fragment, means the open-sync pass below runs the moment
  // the load finishes and settles this to "idle", "error" or "expired".
  const [syncStatus, setSyncStatus] = useState<SyncStatus>(() => {
    if (!apiBaseUrl()) return { kind: "disabled" };
    if (getStoredToken() || parseSessionFragment(window.location.hash)) return { kind: "syncing" };
    return isSessionExpired() ? { kind: "expired" } : { kind: "signed-out" };
  });

  const clearActionError = useCallback(() => setActionError(undefined), []);

  // Full re-fetch — only worth its IndexedDB table scan when the saved-character
  // *set* actually changed (switch/create/import/delete/reset), not on every edit.
  const refreshList = useCallback(async () => {
    setCharacters(await listCharacters());
  }, []);

  // Cheap local patch for the common case: an autosave that only changed the
  // active character's own content (e.g. a renamed identity). Avoids re-reading
  // every saved character's full document body on every debounced edit.
  const upsertLocalSummary = useCallback((d: CharacterDoc) => {
    setCharacters((prev) => {
      const next = prev.filter((c) => c.id !== d.id);
      next.push({ id: d.id, name: d.identity.name, updatedAt: d.updatedAt });
      next.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
      return next;
    });
  }, []);

  useEffect(() => {
    let alive = true;
    Promise.all([loadRefData(), loadActive()])
      .then(([ref, { doc: loaded, firstVisit: first }]) => {
        if (!alive) return;
        setRawRefData(ref);
        setFirstVisit(first);
        // `loaded` is already migrateDoc'd by the loader; reconcile strips any
        // granted cantrips a pre-change doc may have stored in `known`/`prepared`
        // (cantrips are now derived from the class list, not stored).
        setDoc(reconcileLoadedDoc(loaded, resolveRefData(loaded, ref)));
        setStatus("ready");
        void refreshList();
      })
      .catch((e: unknown) => {
        if (!alive) return;
        setError(e instanceof Error ? e.message : String(e));
        setStatus("error");
      });
    return () => {
      alive = false;
    };
  }, [refreshList]);

  // Tracks the currently-active doc without adding `doc` as a dependency to
  // effects that shouldn't re-run on every edit (below: the open-sync effect
  // reads this to know which pulled id, if any, is the one currently on
  // screen).
  const docRef = useRef<CharacterDoc | undefined>(undefined);
  useEffect(() => {
    docRef.current = doc;
  }, [doc]);

  // Undo bookkeeping. The pure "what's on the history stack" logic lives in
  // `state/undoSnapshot.ts` (unit-tested there); this ref just gives it a
  // stable home across renders, matching every other ref-based piece of
  // bookkeeping in this hook.
  const undoStateRef = useRef(createUndoHistoryState());

  // Level-up celebratory toast bookkeeping: the last total level (+ the max HP
  // it came with) the level-up effect below has actually seen, so it can tell
  // a genuine level-up (an increase) apart from every other reason `sheet`
  // recomputes. `undefined` means "don't compare on the next run" — true on
  // first mount, and forced back to that state by
  // `invalidateCrossTransitionTracking` below whenever the active character is
  // swapped out from under it, so switching to (or importing, or sync-pulling
  // in) a character that merely happens to be higher-level than the one just
  // left never misfires as a "level up".
  const lastSeenLevelRef = useRef<{ level: number; maxHp: number } | undefined>(undefined);

  // Set while an `undoLast()` is on its way through `setDoc`, and consumed by
  // the session-log effect below: an undo is a correction, not something that
  // happened at the table, so the log takes the reversal as its new baseline
  // rather than writing "Healed 4, no longer Prone" under the mis-tap it
  // undoes. The mis-tap's own line is removed by `undoLast` itself.
  const undoingRef = useRef(false);

  // Mirror of the undo history's depth, which lives in a ref and so can't be
  // rendered off directly. Refreshed from every `doc` change, which is the only
  // thing that ever pushes to, pops from, or drops that history.
  const [canUndo, setCanUndo] = useState(false);
  const [undoNextLineId, setUndoNextLineId] = useState<string | undefined>(undefined);

  // Session-log bookkeeping (the effect that fills it is further down, beside
  // the other `doc`-watching effects): the log itself, and the doc it was last
  // diffed against.
  const [sessionLog, setSessionLog] = useState<SessionLogEntry[]>([]);
  const logPrevDocRef = useRef<{ doc: CharacterDoc; maxHp: number } | undefined>(undefined);
  // Set by `update`'s `logAs` option, consumed by the session-log effect below
  // on the render that transition causes.
  const logOverrideRef = useRef<UpdateOptions["logAs"]>(undefined);
  // Set by `update`'s `preserveCurrentHp` option and consumed by the HP effect
  // below: that commit already kept/clamped HP itself, so the effect must not
  // also pin current up to a max the switch raised.
  const preserveCurrentHpRef = useRef(false);

  // Shared invalidation for anything that swaps the active character's doc
  // out from under per-character cross-transition tracking (switch/create/
  // import/reset/delete, a remote pull/delete landing on the active doc,
  // conflict resolution) — same trigger set as `invalidateSnapshot`
  // (`state/undoSnapshot.ts`'s doc comment), extended to also reset the
  // level-up tracker above so a character swap can never be misread as a
  // level-up (or silently suppress a real one right after).
  const invalidateCrossTransitionTracking = useCallback(() => {
    invalidateSnapshot(undoStateRef.current);
    lastSeenLevelRef.current = undefined;
    logPrevDocRef.current = undefined;
    logOverrideRef.current = undefined;
    preserveCurrentHpRef.current = false;
    prevMaxHpRef.current = undefined;
    undoingRef.current = false;
  }, []);

  // Autosave to IndexedDB (debounced). The pending timer is kept in a ref
  // (not just the effect's local closure) so character-switching actions
  // below can flush or cancel it explicitly instead of losing the race to it.
  const pendingSaveRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    if (!doc) return;
    pendingSaveRef.current = setTimeout(() => {
      pendingSaveRef.current = null;
      const next = stampLocalSave(doc);
      void db.characters
        .put(next)
        .then(() => upsertLocalSummary(next))
        .catch((e: unknown) => {
          setActionError(e instanceof Error ? e.message : String(e));
        });
    }, 300);
    return () => {
      if (pendingSaveRef.current != null) {
        clearTimeout(pendingSaveRef.current);
        pendingSaveRef.current = null;
      }
    };
  }, [doc, upsertLocalSummary]);

  /** Write the current doc immediately if an autosave is pending, then clear the timer. */
  const flushPendingSave = useCallback(async () => {
    if (pendingSaveRef.current == null || !doc) return;
    clearTimeout(pendingSaveRef.current);
    pendingSaveRef.current = null;
    const next = stampLocalSave(doc);
    await db.characters.put(next);
    upsertLocalSummary(next);
  }, [doc, upsertLocalSummary]);

  /** Discard a pending autosave without writing it (the doc is about to be deleted/wiped). */
  const cancelPendingSave = useCallback(() => {
    if (pendingSaveRef.current != null) {
      clearTimeout(pendingSaveRef.current);
      pendingSaveRef.current = null;
    }
  }, []);

  // --- Sync ---------------------------------------------------------------
  // Everything below is best-effort and never on the editing path: a flaky
  // connection, a conflict, or an expired session only ever change
  // `syncStatus`, never block or fail a local edit.

  // Sync passes read Dexie, so an edit still sitting in the autosave debounce
  // has to land first. Held in a ref so listeners registered once still flush
  // the current doc, not the one they closed over.
  const flushSaveRef = useRef(flushPendingSave);
  useEffect(() => {
    flushSaveRef.current = flushPendingSave;
  }, [flushPendingSave]);
  useEffect(() => setFlushBeforeReload(() => flushSaveRef.current()), []);

  // One sync operation at a time. A focus-triggered pass racing a debounced
  // push could otherwise send an older copy after a newer one.
  const syncChainRef = useRef<Promise<void>>(Promise.resolve());
  const enqueueSync = useCallback((fn: () => Promise<void>): Promise<void> => {
    const next = syncChainRef.current.then(fn, fn);
    syncChainRef.current = next.catch(() => undefined);
    return next;
  }, []);

  // Every unresolved conflict, one per character; the status shows the first.
  // A sync pass rediscovers all of them (they persist until resolved, because
  // the divergence does), so it replaces this list wholesale.
  const conflictsRef = useRef<SyncConflict[]>([]);
  const publishConflicts = useCallback(() => {
    const [head, ...rest] = conflictsRef.current;
    setSyncStatus((prev) =>
      head
        ? { kind: "conflict", conflict: head, queued: rest.length }
        : prev.kind === "conflict"
          ? { kind: "idle" }
          : prev,
    );
  }, []);
  const upsertConflict = useCallback(
    (conflict: SyncConflict) => {
      const others = conflictsRef.current.filter((c) => c.local.id !== conflict.local.id);
      conflictsRef.current = [conflict, ...others];
      publishConflicts();
    },
    [publishConflicts],
  );

  const handleUnauthorized = useCallback(() => {
    markSessionExpired();
    conflictsRef.current = [];
    setSyncStatus({ kind: "expired" });
  }, []);

  const handlePushOutcome = useCallback(
    (outcome: PushOutcome) => {
      if (outcome.kind === "ok") {
        setSyncStatus((prev) =>
          prev.kind === "syncing" || prev.kind === "error" ? { kind: "idle" } : prev,
        );
      } else if (outcome.kind === "conflict") {
        upsertConflict(outcome.conflict);
      } else if (outcome.kind === "unauthorized") {
        handleUnauthorized();
      } else {
        setSyncStatus((prev) =>
          prev.kind === "conflict" ? prev : { kind: "error", message: outcome.message },
        );
      }
    },
    [upsertConflict, handleUnauthorized],
  );

  /**
   * Reconcile every character with the server: on open, on regaining focus or
   * connectivity, and after signing in. This is what pushes edits an earlier
   * failed push left behind, and what catches a tab left open for days up
   * with edits made on another device before more get stacked on top.
   */
  const lastPassRef = useRef(0);
  const runSyncPass = useCallback(
    () =>
      enqueueSync(async () => {
        const apiBase = apiBaseUrl();
        const token = getStoredToken();
        if (!apiBase || !token) return;
        lastPassRef.current = Date.now();
        await flushSaveRef.current();
        const activeBefore = docRef.current;
        setSyncStatus((prev) => (prev.kind === "conflict" ? prev : { kind: "syncing" }));
        try {
          const result = await runOpenSync(apiBase, token, dexieSyncStore);
          // Only swap the doc on screen if nothing was edited while the pass
          // ran. If something was, the next pass sees both sides moved and asks.
          const active = docRef.current;
          const untouched = active && active.version === activeBefore?.version;
          if (untouched && rawRefData && result.deleted.includes(active.id)) {
            // The character on screen was deleted on another device; adopt
            // whatever remains (or a fresh blank doc) rather than keep showing
            // a doc that no longer exists in the store.
            invalidateCrossTransitionTracking();
            const fresh = await loadOrCreateActive();
            setDoc(reconcileLoadedDoc(fresh, resolveRefData(fresh, rawRefData)));
          } else if (untouched && rawRefData && result.pulled.includes(active.id)) {
            const refreshed = await db.characters.get(active.id);
            if (refreshed) {
              // Any undo snapshot is for the copy that was just replaced.
              invalidateCrossTransitionTracking();
              setDoc(reconcileLoadedDoc(refreshed, resolveRefData(refreshed, rawRefData)));
            }
          }
          if (result.pulled.length > 0 || result.pushed.length > 0 || result.deleted.length > 0)
            void refreshList();
          conflictsRef.current = result.conflicts;
          if (result.conflicts.length > 0) publishConflicts();
          else
            setSyncStatus(
              result.errors.length > 0
                ? {
                    kind: "error",
                    message: result.errors.map((e) => `${e.id}: ${e.message}`).join("; "),
                  }
                : { kind: "idle" },
            );
        } catch (e) {
          if (isUnauthorized(e)) handleUnauthorized();
          else
            setSyncStatus((prev) =>
              prev.kind === "conflict"
                ? prev
                : { kind: "error", message: e instanceof Error ? e.message : String(e) },
            );
        }
      }),
    [
      enqueueSync,
      rawRefData,
      refreshList,
      invalidateCrossTransitionTracking,
      publishConflicts,
      handleUnauthorized,
    ],
  );

  // Open-sync: each device pulls the latest on open. Runs once, after the
  // initial local load, and never blocks rendering — the app is fully usable
  // the moment `status` is "ready" regardless of how long (or whether) this
  // resolves.
  const openSyncRanRef = useRef(false);
  useEffect(() => {
    if (status !== "ready" || openSyncRanRef.current) return;
    openSyncRanRef.current = true;
    if (!apiBaseUrl()) return; // local-only mode — no network call ever attempted
    consumeSessionFragment(window.location, window.history);
    if (!getStoredToken()) {
      setSyncStatus(isSessionExpired() ? { kind: "expired" } : { kind: "signed-out" });
      return;
    }
    void runSyncPass();
  }, [status, runSyncPass]);

  useEffect(() => {
    if (status !== "ready" || !apiBaseUrl()) return;
    const onResume = () => {
      if (document.visibilityState !== "visible") return;
      if (Date.now() - lastPassRef.current < RESYNC_THROTTLE_MS) return;
      void runSyncPass();
    };
    const onOnline = () => void runSyncPass();
    document.addEventListener("visibilitychange", onResume);
    window.addEventListener("focus", onResume);
    window.addEventListener("online", onOnline);
    return () => {
      document.removeEventListener("visibilitychange", onResume);
      window.removeEventListener("focus", onResume);
      window.removeEventListener("online", onOnline);
    };
  }, [status, runSyncPass]);

  // Push-on-change: every local edit is pushed. `pendingUserEditRef` is set by
  // `update()` immediately before the `doc` change that triggers this effect,
  // and consumed (read + cleared) here —
  // this is what distinguishes "the user actually edited something" from
  // every *other* reason `doc` can change (switching/importing/resetting a
  // character, the HP-autofill effect below, the initial load itself), none
  // of which should provoke a push: those either aren't new information for
  // the server, or (switch/import/reset) go through their own explicit
  // `adopt()` path instead. An edit that can't be pushed (offline, signed
  // out) isn't lost to sync: the next pass sees it as unsynced and sends it.
  const pendingUserEditRef = useRef(false);
  const pendingPushRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    if (!doc || !pendingUserEditRef.current) return;
    pendingUserEditRef.current = false;
    if (!apiBaseUrl()) return;
    const docToPush = doc;
    pendingPushRef.current = setTimeout(() => {
      pendingPushRef.current = null;
      void enqueueSync(async () => {
        const apiBase = apiBaseUrl();
        const token = getStoredToken();
        if (!apiBase || !token) return;
        setSyncStatus((prev) =>
          prev.kind === "conflict" || prev.kind === "expired" ? prev : { kind: "syncing" },
        );
        handlePushOutcome(await pushOnChange(apiBase, token, docToPush, dexieSyncStore));
      });
    }, 2000);
    return () => {
      if (pendingPushRef.current != null) {
        clearTimeout(pendingPushRef.current);
        pendingPushRef.current = null;
      }
    };
  }, [doc, enqueueSync, handlePushOutcome]);

  const update = useCallback(
    (fn: (d: CharacterDoc) => CharacterDoc, options?: UpdateOptions) => {
      setDoc((prev) => {
        if (!prev) return prev;
        const next = fn(prev);
        // Every call here is a genuine local edit (a UI-triggered model
        // transition) — bump the sync version so the optimistic-
        // concurrency push/pull (src/sync/) has a monotonic counter to compare
        // against. Skip the bump when the transition itself signals "no
        // change" via reference equality (the established `return doc;` guard
        // pattern throughout model/doc.ts, e.g. blank-input no-ops) — this is
        // never called by a background effect, only by explicit user actions,
        // so bumping unconditionally on real transitions can't create a loop.
        if (next === prev) {
          // Nothing moved, so no effect will run to consume a log override; drop
          // it here or it would attach itself to whatever happens next.
          logOverrideRef.current = undefined;
          preserveCurrentHpRef.current = false;
          return prev;
        }
        // A set switch must never restore HP. Fold the one legal move — a
        // clamp under a lowered max — into this document so the log and Undo
        // see a single transition; the effect below then skips its pin-to-full
        // rule for this commit.
        let applied = next;
        preserveCurrentHpRef.current = options?.preserveCurrentHp === true;
        if (options?.preserveCurrentHp && rawRefData) {
          const max = compute(next, resolveRefData(next, rawRefData)).hp.max;
          if (next.live.hp.current > max) {
            applied = {
              ...next,
              live: { ...next.live, hp: { ...next.live.hp, current: max } },
            };
          }
        }
        // The undo history is fed by the session-log effect, not here: only a
        // change that writes a log line becomes an undo step.
        logOverrideRef.current = options?.logAs;
        pendingUserEditRef.current = true;
        return { ...applied, version: prev.version + 1 };
      });
    },
    [rawRefData],
  );

  const undoLast = useCallback(() => {
    // `consumeSnapshot` mutates (clears the pointer) — that MUST happen
    // exactly once, so it's called here in the plain callback body, not
    // inside the `setDoc` updater below. React does not guarantee a
    // functional setState updater is invoked exactly once (e.g. it can run
    // an extra time while reconciling with another store update in the same
    // tick — this app hit that in practice via ToastHost's
    // `useSyncExternalStore`); a mutating side effect inside one is exactly
    // the "updater functions must be pure" trap React's docs warn about; the
    // first bug-fixed draft of this function had `consumeSnapshot` inside
    // the updater and undo silently no-op'd every other click.
    const activeId = docRef.current?.id;
    if (activeId === undefined) return;
    const step = consumeSnapshot(undoStateRef.current, activeId);
    if (!step) return;
    const snapshot = step.doc;
    setSessionLog((log) => {
      const next = log.filter((entry) => entry.id !== step.logEntryId);
      if (next.length === log.length) return log;
      writeSessionLog(activeId, next);
      return next;
    });
    // Same flagging `update()` does — undo is a genuine local edit too, so
    // it autosaves/pushes exactly like any other transition. Deliberately
    // NOT routed through `update()` itself: that would push the pre-undo state
    // onto the history, so the next press would redo the change instead of
    // stepping further back.
    pendingUserEditRef.current = true;
    undoingRef.current = true;
    setDoc((prev) => {
      // Pure: `snapshot` was already captured above, so this can safely run
      // more than once with no observable difference. Re-checks `prev.id`
      // as a last-moment guard in case the active character changed between
      // reading `docRef` above and this commit.
      if (!prev || prev.id !== snapshot.id) return prev;
      return { ...snapshot, version: prev.version + 1 };
    });
  }, []);

  const adopt = useCallback(
    async (loaded: CharacterDoc) => {
      if (!rawRefData) {
        throw new Error("Cannot switch characters before reference data has loaded");
      }
      const reconciled = reconcileLoadedDoc(loaded, resolveRefData(loaded, rawRefData));
      // Refresh the list before flipping `doc`, so the two land in the same
      // render — otherwise the switcher briefly shows an id with no matching
      // option (its list query resolves a tick after `doc` does).
      const list = await listCharacters();
      setCharacters(list);
      // The active character is about to change (switch/create/import/reset/
      // delete all funnel through here) — an undo snapshot from the OLD
      // character must never be restorable onto the new one, and the level-up
      // toast below must never compare the new character's level against the
      // old one's.
      invalidateCrossTransitionTracking();
      setDoc(reconciled);
    },
    [rawRefData, invalidateCrossTransitionTracking],
  );

  /** Runs a character-management action with pending/error tracking and re-entrancy guarding. */
  const runAction = useCallback(async (fn: () => Promise<void>) => {
    setActionPending(true);
    setActionError(undefined);
    try {
      await fn();
    } catch (e) {
      setActionError(e instanceof Error ? e.message : String(e));
    } finally {
      setActionPending(false);
    }
  }, []);

  const switchCharacter = useCallback(
    (id: string) =>
      runAction(async () => {
        await flushPendingSave();
        await adopt(await loadCharacterDb(id));
      }),
    [adopt, flushPendingSave, runAction],
  );

  const createCharacter = useCallback(
    () =>
      runAction(async () => {
        await flushPendingSave();
        await adopt(await createCharacterDb());
      }),
    [adopt, flushPendingSave, runAction],
  );

  const importCharacter = useCallback(
    (parsed: CharacterDoc) =>
      runAction(async () => {
        await flushPendingSave();
        await adopt(await importCharacterDb(parsed));
      }),
    [adopt, flushPendingSave, runAction],
  );

  const resetAll = useCallback(
    () =>
      runAction(async () => {
        cancelPendingSave();
        clearAllSessionLogs();
        await adopt(await resetAllCharacters());
      }),
    [adopt, cancelPendingSave, runAction],
  );

  const deleteCharacter = useCallback(
    (id: string) =>
      runAction(async () => {
        if (doc?.id === id) cancelPendingSave();
        writeSessionLog(id, []);
        await adopt(await deleteCharacterDb(id));
        // Best-effort remote delete so the deletion leaves a server tombstone
        // and propagates to other devices instead of resurfacing. Never fails
        // the local delete — the character is gone from this device regardless
        // of whether the server round-trip succeeds.
        const apiBase = apiBaseUrl();
        const token = getStoredToken();
        if (apiBase && token) {
          try {
            await deleteRemoteCharacter(apiBase, token, id);
          } catch {
            // Offline / API error: the local delete stands. It may resurface
            // on a later open-sync until a delete reaches the server —
            // acceptable for a single-user tool.
          }
        }
      }),
    [adopt, cancelPendingSave, runAction, doc],
  );

  // The overlaid view of RefData — raw vendored data plus whatever homebrew
  // races/feats `doc` carries (see model/homebrew.ts). This is what
  // `compute()` runs against and what the store exposes as `refData`;
  // everything downstream (components, model helpers) sees homebrew content
  // merged in as if it were vendored. Reference-stable (same object as
  // `rawRefData`) whenever the active doc has no homebrew entries.
  const refData = useMemo(
    () => (doc && rawRefData ? resolveRefData(doc, rawRefData) : rawRefData),
    [doc, rawRefData],
  );

  const sheet = useMemo(() => (doc && refData ? compute(doc, refData) : undefined), [doc, refData]);

  // The remembered max belongs to the active character and is cleared on
  // swaps. An undo restores the snapshot's absolute HP, not its fullness.
  const prevMaxHpRef = useRef<number | undefined>(undefined);
  useEffect(() => {
    if (!sheet || !doc) return;
    const max = sheet.hp.max;
    const current = doc.live.hp.current;
    const prevMax =
      preserveCurrentHpRef.current || undoingRef.current ? undefined : prevMaxHpRef.current;
    prevMaxHpRef.current = max;
    preserveCurrentHpRef.current = false;
    const next = reconcileCurrentHp(current, max, prevMax);
    if (next !== null) {
      setDoc((d) => {
        if (!d || d.live.hp.current !== current) return d;
        // A genuine local change to live state — bump + flag it the same way
        // `update()` does, so it eventually reaches the sync push too.
        pendingUserEditRef.current = true;
        return {
          ...d,
          version: d.version + 1,
          live: { ...d.live, hp: { ...d.live.hp, current: next } },
        };
      });
    }
  }, [sheet, doc]);

  // Level-up celebratory toast: a "ding" beat to go with the attention badges,
  // which only ever flag *outstanding* build work and never fire when
  // something actually got better. `lastSeenLevelRef` is `undefined` on first
  // mount and whenever `invalidateCrossTransitionTracking` resets it
  // (character switch/create/import/reset/delete, a remote pull/ delete
  // landing on the active doc, or conflict resolution — the exact same trigger
  // set the undo snapshot uses), so this only ever compares a character's own
  // total level against its own immediately-prior total level: it can't
  // misfire from switching to (or importing, or syncing in) a character that
  // merely happens to be higher-level than the one just left. Only fires on an
  // actual increase — leveling down (removing a class level) or a no-op edit
  // are both silent. Also skips the very first 0 -> N transition (`last.level
  // === 0`): picking a brand-new character's first class is character
  // CREATION, not a level-up worth a "Level 1!" toast — the celebratory beat
  // is for going up a level, which needs an existing level to go up from.
  useEffect(() => {
    if (!sheet || !doc) return;
    const level = sheet.level;
    const maxHp = sheet.hp.max;
    const last = lastSeenLevelRef.current;
    lastSeenLevelRef.current = { level, maxHp };
    if (!last || last.level === 0 || level <= last.level) return;

    const classSummary = doc.identity.classes
      .map((c) => {
        const name = refData ? (classByTag(refData, c.tag)?.name ?? c.tag) : c.tag;
        return `${name} ${c.level}`;
      })
      .join(" / ");

    // "What changed" — only the cheaply-derivable bits (RAW's fixed
    // level-4/8/12/16/20 ability-score-increase cadence and 1st + every-odd
    // feat cadence), not a full re-derivation of every class feature gained;
    // the attention badges (BuildNav.tsx) already surface anything that
    // still needs the player's input.
    const grants: string[] = [];
    if (maxHp > last.maxHp) grants.push(`max HP ${last.maxHp}→${maxHp}`);
    const newAbilityIncreases =
      abilityIncreasesByLevel(level) - abilityIncreasesByLevel(last.level);
    if (newAbilityIncreases > 0) {
      grants.push(
        `${newAbilityIncreases} ability score increase${newAbilityIncreases === 1 ? "" : "s"}`,
      );
    }
    const newFeatSlots = Math.ceil(level / 2) - Math.ceil(last.level / 2);
    if (newFeatSlots > 0) {
      grants.push(`${newFeatSlots} new feat${newFeatSlots === 1 ? "" : "s"}`);
    }

    // Hero points (APG p.322-325, optional rule): +1 per level gained, up to
    // the standard cap of 3. Skipped once the pool is already at cap so a
    // level-up never silently drops a point the player hasn't spent yet.
    // Gated the same way as everywhere else hero points appear
    // (`heroPointsEnabled` — Settings), so a table that doesn't use the rule
    // never sees it mentioned.
    if (heroPointsEnabled(doc)) {
      const cap = doc.build.settings?.heroPointsCap ?? HERO_POINT_CAP;
      const before = heroPoints(doc);
      if (before < cap) {
        setDoc((d) => {
          if (!d || heroPoints(d) !== before) return d;
          // A genuine local change to live state — bump + flag it the same way
          // `update()` does, so it eventually reaches the sync push too.
          pendingUserEditRef.current = true;
          return { ...d, version: d.version + 1, live: { ...d.live, heroPoints: before + 1 } };
        });
        grants.push("+1 hero point");
      }
    }

    // Where to send a player who wants to spend what they just earned. The
    // toast is raised from here, above the router, so the jump goes out through
    // `state/navigation.ts` rather than a callback threaded down for one button.
    // The Build review panel lists everything this toast could point at, so
    // "Spend it" goes straight to the first section with something to pick.
    // Only offered while the reader is already on Build: a toast that yanks
    // someone off the Play tab mid-fight is worse than no button.
    const inBuild = parseLocationHash(window.location.hash)?.mode === "build";
    const openSection =
      inBuild && refData ? firstAttentionSection(attentionBadges(doc, refData)) : undefined;

    showToast({
      message: `Level ${level}!${classSummary ? ` ${classSummary}` : ""}${
        grants.length > 0 ? ` · ${grants.join(", ")}` : ""
      }`,
      tone: "level-up",
      action: openSection
        ? {
            label: "Spend it",
            onAction: () => requestJump({ mode: "build", section: openSection }),
          }
        : undefined,
    });
  }, [sheet, doc, refData]);

  // Session log (`model/sessionLog.ts`): a passive record of what the table did
  // to this character, diffed off the same `doc` every other effect here
  // watches. `logPrevDocRef` is the doc as of the last check, and is cleared by
  // `invalidateCrossTransitionTracking` for the same reason the undo history is
  // — a character swap, a remote pull, or a conflict resolution is not
  // something that happened at the table, and diffing across one would log the
  // difference between two characters as damage.
  useEffect(() => {
    if (!doc || !sheet || !refData) return;
    const prev = logPrevDocRef.current;
    logPrevDocRef.current = { doc, maxHp: sheet.hp.max };
    if (!prev || prev.doc.id !== doc.id) {
      setSessionLog(readSessionLog(doc.id));
      return;
    }
    if (undoingRef.current) {
      undoingRef.current = false;
      logOverrideRef.current = undefined;
      return;
    }
    const override = logOverrideRef.current;
    logOverrideRef.current = undefined;
    // Naming a resource pool means deriving every pool, which is why this is
    // resolved on demand: pools move on a small fraction of the changes here.
    let poolNames: Map<string, string> | undefined;
    const decision = classifyTransition(
      prev.doc,
      doc,
      {
        maxHpMoved: sheet.hp.max !== prev.maxHp,
        refData,
        resourceName: (id) => {
          poolNames ??= new Map(
            deriveResourcePools(doc, refData, sheet.abilities, sheet.abilityDCs).map((pool) => [
              pool.id,
              pool.name,
            ]),
          );
          return poolNames.get(id);
        },
      },
      override,
    );
    const entryId = `${doc.version}-${Date.now()}`;
    observeTransition(undoStateRef.current, prev.doc, doc, decision?.undoable ? entryId : null);
    if (!decision) return;
    setSessionLog((log) => {
      const next = pushLogEntry(log, {
        id: entryId,
        at: Date.now(),
        ...decision.line,
        ...(decision.undoable ? {} : { divider: true as const }),
      });
      writeSessionLog(doc.id, next);
      return next;
    });
  }, [doc, sheet, refData]);

  // After the log effect, which is what pushes to the undo history; the pops
  // and invalidations land on a `doc` change too.
  useEffect(() => {
    setCanUndo(undoDepth(undoStateRef.current) > 0);
    setUndoNextLineId(nextUndoLine(undoStateRef.current));
  }, [doc]);

  const clearSessionLog = useCallback(() => {
    const id = docRef.current?.id;
    if (!id) return;
    writeSessionLog(id, []);
    setSessionLog([]);
  }, []);

  const signIn = useCallback(async () => {
    const apiBase = apiBaseUrl();
    if (!apiBase) return; // sync disabled — nothing to sign in to
    // Leaving the page for OAuth: don't strand the last edit in the debounce.
    await flushSaveRef.current();
    window.location.href = loginUrl(apiBase, window.location.origin);
  }, []);

  const signOut = useCallback(async () => {
    const apiBase = apiBaseUrl();
    const token = getStoredToken();
    clearStoredToken();
    clearSessionExpired();
    conflictsRef.current = [];
    setSyncStatus(apiBase ? { kind: "signed-out" } : { kind: "disabled" });
    if (apiBase && token) {
      try {
        await apiLogout(apiBase, token);
      } catch {
        // Best-effort — the local token is already cleared either way, so
        // this device is signed out regardless of whether the server-side
        // session row got cleaned up.
      }
    }
  }, []);

  const resolveConflict = useCallback(
    (action: ConflictResolution) =>
      enqueueSync(async () => {
        const pending = conflictsRef.current[0];
        if (!pending) return;
        const id = pending.local.id;
        const isActive = docRef.current?.id === id;
        if (isActive) await flushSaveRef.current();
        // Edits made on screen while the prompt was up count as "mine" too.
        const conflict: SyncConflict = {
          local: (isActive ? docRef.current : undefined) ?? pending.local,
          remote: pending.remote,
        };
        // Whichever side wins, this device has now seen the server's copy, so
        // that's the base the next push builds on.
        await dexieSyncStore.markSynced(id, conflict.remote.version);
        // Docs from another device may predate this device's schema version —
        // migrate before use (dexieSyncStore.put migrates its own copy too).
        let shown: CharacterDoc;
        const toPush: CharacterDoc[] = [];
        if (action === "reload") {
          shown = migrateDoc(acceptRemoteDoc(conflict));
        } else if (action === "overwrite") {
          shown = migrateDoc(forceOverwriteDoc(conflict));
          toPush.push(shown);
        } else {
          const split = splitConflict(conflict, localId(), new Date().toISOString(), deviceName());
          shown = migrateDoc(split.remote);
          const copy = migrateDoc(split.copy);
          await dexieSyncStore.put(copy);
          toPush.push(copy);
          showToast({ message: `Your version is saved as "${copy.identity.name}".` });
        }
        await dexieSyncStore.put(shown);
        conflictsRef.current = conflictsRef.current.filter((c) => c.local.id !== id);
        if (isActive && rawRefData) {
          // The doc content is being replaced by whichever side won the
          // conflict — any pending undo snapshot predates that and would
          // restore over it, so drop it (and the level-up tracker alongside it).
          invalidateCrossTransitionTracking();
          setDoc(reconcileLoadedDoc(shown, resolveRefData(shown, rawRefData)));
        }
        void refreshList();
        publishConflicts();
        if (conflictsRef.current.length === 0)
          setSyncStatus((prev) => (prev.kind === "expired" ? prev : { kind: "idle" }));

        const apiBase = apiBaseUrl();
        const token = getStoredToken();
        if (!apiBase || !token) return;
        for (const next of toPush) {
          // oxlint-disable-next-line no-await-in-loop -- at most one doc
          handlePushOutcome(await pushOnChange(apiBase, token, next, dexieSyncStore));
        }
      }),
    [
      enqueueSync,
      rawRefData,
      refreshList,
      invalidateCrossTransitionTracking,
      publishConflicts,
      handlePushOutcome,
    ],
  );

  return {
    status,
    error,
    refData,
    doc,
    sheet,
    firstVisit,
    characters,
    actionPending,
    actionError,
    clearActionError,
    update,
    undoLast,
    canUndo,
    undoNextLineId,
    sessionLog,
    clearSessionLog,
    switchCharacter,
    createCharacter,
    importCharacter,
    resetAll,
    deleteCharacter,
    syncStatus,
    signIn,
    signOut,
    resolveConflict,
  };
}
