import { useEffect, useId, useMemo, useRef, useState, type ChangeEvent } from "react";

import {
  clearSavedRecents,
  createSavedCollection,
  downloadSavedBackup,
  importSavedBackup,
  removeSavedFavorite,
  removeSavedRecent,
  useSaved,
} from "../hooks/useSaved.js";
import {
  COLLECTION_NAME_LIMIT,
  collectionHref,
  decodeSavedBackup,
  mergeSaved,
  refKey,
  resolveSavedRef,
  type SavedCollection,
  type SavedData,
  type SavedMergeSummary,
  type SavedRef,
} from "../model/savedStore.js";
import type { RefIndex } from "../shared/indexCodec.js";
import { AddToCollection } from "./AddToCollection.js";

const PAGE_TITLE_ID = "saved-page-title";

export function SavedPage({ index }: { index: RefIndex }) {
  const { data } = useSaved();
  const empty =
    data.favorites.length === 0 && data.recents.length === 0 && data.collections.length === 0;
  const previousCounts = useRef({ favorites: data.favorites.length, recents: data.recents.length });

  // A list that empties unmounts its own focus handler with it; the title is
  // the one stable landing spot left.
  useEffect(() => {
    const previous = previousCounts.current;
    previousCounts.current = { favorites: data.favorites.length, recents: data.recents.length };
    if (
      (previous.favorites > 0 && data.favorites.length === 0) ||
      (previous.recents > 0 && data.recents.length === 0)
    ) {
      document.getElementById(PAGE_TITLE_ID)?.focus();
    }
  }, [data.favorites.length, data.recents.length]);

  // A deleted collection navigates here with this marker, so the title takes focus.
  useEffect(() => {
    const state = window.history.state as unknown;
    if (typeof state === "object" && state !== null && "lmSavedFocus" in state) {
      document.getElementById(PAGE_TITLE_ID)?.focus();
    }
  }, []);

  return (
    <div className="saved-page">
      <h1 id={PAGE_TITLE_ID} className="saved-title" tabIndex={-1}>
        Saved
      </h1>
      {!empty && data.favorites.length === 0 && (
        <p className="saved-hint">Use the Save button on a page to keep it in Favorites.</p>
      )}
      {empty ? (
        <p className="saved-empty">
          Nothing saved yet. Use the Save button on a page or in the summon helper, and it will be
          here on this device.
        </p>
      ) : (
        <>
          {data.favorites.length > 0 && (
            <SavedList
              index={index}
              title="Favorites"
              kind="favorites"
              removeLabel="favorites"
              refs={data.favorites}
              remove={removeSavedFavorite}
            />
          )}
          {data.recents.length > 0 && (
            <SavedList
              index={index}
              title="Recent"
              kind="recent"
              removeLabel="recent lookups"
              refs={data.recents}
              remove={removeSavedRecent}
              onClear={clearSavedRecents}
            />
          )}
        </>
      )}
      <CollectionsSection collections={data.collections} />
      <BackupSection />
      <p className="saved-note">Saved on this device.</p>
    </div>
  );
}

function SavedList({
  index,
  title,
  kind,
  removeLabel,
  refs,
  remove,
  onClear,
}: {
  index: RefIndex;
  title: string;
  kind: "favorites" | "recent";
  removeLabel: string;
  refs: SavedRef[];
  remove: (key: string) => void;
  onClear?: () => void;
}) {
  const headingId = useId();
  const pendingFocus = useRef<string | null>(null);

  // Removing a row (or clearing the list) drops the focused button; land on the
  // next row's Remove, or back on the page title when the list is gone.
  useEffect(() => {
    const target = pendingFocus.current;
    if (target === null) return;
    pendingFocus.current = null;
    if (target === "") {
      document.getElementById(PAGE_TITLE_ID)?.focus();
      return;
    }
    const button = document.querySelector<HTMLButtonElement>(
      `[data-saved-remove="${CSS.escape(target)}"]`,
    );
    (button ?? document.getElementById(PAGE_TITLE_ID))?.focus();
  }, [refs]);

  const removeAt = (position: number) => {
    const ref = refs[position];
    if (ref === undefined) return;
    const next = refs[position + 1] ?? refs[position - 1];
    pendingFocus.current = next === undefined ? "" : `${kind}:${refKey(next)}`;
    remove(refKey(ref));
  };

  return (
    <section className="saved-section" aria-labelledby={headingId}>
      <div className="saved-section-head">
        <h2 id={headingId} className="saved-section-title">
          {title}
        </h2>
        {onClear !== undefined && (
          <button
            type="button"
            className="btn-ghost saved-clear"
            onClick={() => {
              pendingFocus.current = "";
              onClear();
            }}
          >
            Clear recent
          </button>
        )}
      </div>
      <ul className="saved-list">
        {refs.map((ref, position) => (
          <SavedRow
            key={refKey(ref)}
            index={index}
            savedRef={ref}
            kind={kind}
            removeLabel={removeLabel}
            onRemove={() => removeAt(position)}
          />
        ))}
      </ul>
    </section>
  );
}

function SavedRow({
  index,
  savedRef,
  kind,
  removeLabel,
  onRemove,
}: {
  index: RefIndex;
  savedRef: SavedRef;
  kind: "favorites" | "recent";
  removeLabel: string;
  onRemove: () => void;
}) {
  const resolved = resolveSavedRef(index, savedRef);
  const badgeClass = savedRef.kind === "entry" ? `badge is-${savedRef.collection}` : "badge";
  // Two collections can show the same name ("Abeyance" the spell and the feat);
  // the badge keeps the Remove buttons distinguishable when only heard.
  const removeName =
    savedRef.kind === "entry" ? `${resolved.name} (${resolved.badge})` : resolved.name;

  return (
    <li className="saved-row">
      {resolved.missing ? (
        <div className="saved-main">
          <span className="saved-name">{resolved.name}</span>
          <span className={badgeClass}>{resolved.badge}</span>
          <span className="saved-missing">not in this data version</span>
          {resolved.searchHref !== undefined && (
            <a
              className="saved-search"
              href={resolved.searchHref}
              aria-label={`Search for ${resolved.name}`}
            >
              Search
            </a>
          )}
        </div>
      ) : (
        <a className="saved-main" href={resolved.href}>
          <span className="saved-name">{resolved.name}</span>
          <span className={badgeClass}>{resolved.badge}</span>
          {resolved.context !== undefined && (
            <span className="saved-context">{resolved.context}</span>
          )}
        </a>
      )}
      <div className="saved-row-actions">
        {kind === "favorites" && <AddToCollection savedRef={savedRef} name={resolved.name} />}
        <button
          type="button"
          className="saved-remove"
          data-saved-remove={`${kind}:${refKey(savedRef)}`}
          aria-label={`Remove ${removeName} from ${removeLabel}`}
          onClick={onRemove}
        >
          Remove
        </button>
      </div>
    </li>
  );
}

function CollectionsSection({ collections }: { collections: SavedCollection[] }) {
  const headingId = useId();
  const [creating, setCreating] = useState(false);
  const [draft, setDraft] = useState("");
  const input = useRef<HTMLInputElement>(null);
  const newButton = useRef<HTMLButtonElement>(null);
  const pendingFocus = useRef<string | null>(null);
  const focusNew = useRef(false);

  useEffect(() => {
    if (creating) input.current?.focus();
  }, [creating]);

  useEffect(() => {
    if (creating || !focusNew.current) return;
    focusNew.current = false;
    newButton.current?.focus();
  }, [creating]);

  useEffect(() => {
    const target = pendingFocus.current;
    if (target === null) return;
    pendingFocus.current = null;
    document
      .querySelector<HTMLAnchorElement>(`[data-collection-link="${CSS.escape(target)}"]`)
      ?.focus();
  }, [collections]);

  const closeForm = () => {
    setCreating(false);
    setDraft("");
  };

  const cancel = () => {
    focusNew.current = true;
    closeForm();
  };

  return (
    <section className="saved-section" aria-labelledby={headingId}>
      <div className="saved-section-head">
        <h2 id={headingId} className="saved-section-title">
          Collections
        </h2>
        {!creating && (
          <button
            ref={newButton}
            type="button"
            className="btn-ghost saved-clear"
            onClick={() => setCreating(true)}
          >
            New collection
          </button>
        )}
      </div>
      {collections.length === 0 && !creating && (
        <p className="saved-hint">
          Collections keep a session's pages in the order you will use them.
        </p>
      )}
      {collections.length > 0 && (
        <ul className="collection-index">
          {collections.map((collection) => (
            <li key={collection.id}>
              <a
                className="collection-index-link"
                data-collection-link={collection.id}
                href={collectionHref(collection.id)}
              >
                <span className="collection-index-name">{collection.name}</span>
                <span className="collection-index-count">{collection.entries.length}</span>
              </a>
            </li>
          ))}
        </ul>
      )}
      {creating && (
        <form
          className="collection-create"
          onSubmit={(event) => {
            event.preventDefault();
            const created = createSavedCollection(draft);
            if (created.id !== null) {
              pendingFocus.current = created.id;
              closeForm();
            } else if (created.result === "full") {
              cancel();
            } else {
              input.current?.focus();
              input.current?.select();
            }
          }}
        >
          <input
            ref={input}
            className="collection-create-input"
            value={draft}
            onChange={(event) => setDraft(event.target.value)}
            placeholder="Collection name"
            aria-label="New collection name"
            maxLength={COLLECTION_NAME_LIMIT}
            required
          />
          <button type="submit" className="btn-ghost">
            Create
          </button>
          <button type="button" className="btn-ghost" onClick={cancel}>
            Cancel
          </button>
        </form>
      )}
    </section>
  );
}

function BackupSection() {
  const { data } = useSaved();
  const headingId = useId();
  const file = useRef<HTMLInputElement>(null);
  const importButton = useRef<HTMLButtonElement>(null);
  const [incoming, setIncoming] = useState<SavedData | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  // Recompute against the live record: a favorite removed while the preview is
  // open must change what Import will do, not leave a stale count on screen.
  const preview = useMemo(
    () => (incoming === null ? null : mergeSaved(data, incoming).summary),
    [data, incoming],
  );

  const readFile = async (event: ChangeEvent<HTMLInputElement>) => {
    const chosen = event.target.files?.[0];
    event.target.value = "";
    if (chosen === undefined) return;
    setMessage(null);
    if (chosen.size > 2_000_000) {
      setIncoming(null);
      setError("That backup is too large.");
      return;
    }
    let text: string;
    try {
      text = await chosen.text();
    } catch {
      setIncoming(null);
      setError("That file could not be read.");
      return;
    }
    const decoded = decodeSavedBackup(text);
    if (!decoded.ok) {
      setIncoming(null);
      setError(decoded.error);
      return;
    }
    setError(null);
    setIncoming(decoded.data);
  };

  const confirm = () => {
    if (incoming === null) return;
    const summary = importSavedBackup(incoming, data);
    if (summary === null) {
      setMessage("Saved lists changed. Check the updated counts before importing.");
      return;
    }
    setIncoming(null);
    setMessage(describeMerge(summary, "Added"));
    importButton.current?.focus();
  };

  const cancel = () => {
    setIncoming(null);
    importButton.current?.focus();
  };

  return (
    <section className="saved-section saved-backup" aria-labelledby={headingId}>
      <div className="saved-section-head">
        <h2 id={headingId} className="saved-section-title">
          Backup
        </h2>
      </div>
      <div className="backup-actions">
        <button type="button" className="btn-ghost" onClick={downloadSavedBackup}>
          Export saved lists
        </button>
        <button
          ref={importButton}
          type="button"
          className="btn-ghost"
          onClick={() => file.current?.click()}
        >
          Import a backup…
        </button>
        <input
          ref={file}
          type="file"
          className="sr-only"
          accept="application/json,.json"
          aria-label="Import a saved lists backup"
          tabIndex={-1}
          onChange={(event) => void readFile(event)}
        />
      </div>
      {error !== null && (
        <p className="notice is-error" role="alert">
          {error}
        </p>
      )}
      {message !== null && (
        <p className="notice" role="status">
          {message}
        </p>
      )}
      {preview !== null && (
        <div className="backup-preview">
          <p role="status">{describeMerge(preview, "This backup adds")}</p>
          <div className="backup-actions">
            <button type="button" className="btn-ghost" onClick={confirm}>
              Import
            </button>
            <button type="button" className="btn-ghost" onClick={cancel}>
              Cancel
            </button>
          </div>
        </div>
      )}
    </section>
  );
}

function count(value: number, singular: string, plural = `${singular}s`): string {
  return `${value} ${value === 1 ? singular : plural}`;
}

function describeMerge(summary: SavedMergeSummary, lead: string): string {
  const parts: string[] = [];
  if (summary.favorites > 0) parts.push(count(summary.favorites, "favorite"));
  if (summary.recents > 0) parts.push(count(summary.recents, "recent lookup"));
  if (summary.collections > 0) {
    const entries =
      summary.entries > 0 ? ` with ${count(summary.entries, "entry", "entries")}` : "";
    parts.push(`${count(summary.collections, "collection")}${entries}`);
  }
  if (parts.length === 0) {
    return summary.skipped > 0 || summary.skippedCollections > 0
      ? "Nothing from that backup fits. Remove something first."
      : "Everything in that backup is already saved.";
  }
  const skipped: string[] = [];
  if (summary.skipped > 0) skipped.push(`${count(summary.skipped, "saved lookup")} did not fit.`);
  if (summary.skippedCollections > 0) {
    skipped.push(`${count(summary.skippedCollections, "collection")} did not fit.`);
  }
  return `${lead} ${joinList(parts)}.${skipped.length > 0 ? ` ${skipped.join(" ")}` : ""}`;
}

function joinList(parts: string[]): string {
  if (parts.length === 1) return parts[0]!;
  if (parts.length === 2) return `${parts[0]} and ${parts[1]}`;
  return `${parts.slice(0, -1).join(", ")} and ${parts[parts.length - 1]}`;
}
