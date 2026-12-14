import { useEffect, useId, useRef, useState } from "react";

import { isPlainClick, navigateHash, parseHash, printHref } from "../hooks/useHashRoute.js";
import { usePrintReturn } from "../hooks/usePrintReturn.js";
import { useListRestore } from "../hooks/useSearchRestore.js";
import {
  deleteSavedCollection,
  moveSavedCollectionEntry,
  removeSavedCollectionEntry,
  renameSavedCollection,
  useSaved,
} from "../hooks/useSaved.js";
import { collectionOriginState, readListSnapshot, snapshotState } from "../model/searchHistory.js";
import {
  COLLECTION_NAME_LIMIT,
  collectionHref,
  refKey,
  resolveSavedRef,
  type SavedCollection,
  type SavedRef,
} from "../model/savedStore.js";
import type { RefIndex } from "../shared/indexCodec.js";
import { PrintLink } from "./PrintLink.js";

const TITLE_ID = "collection-title";

type Pending =
  | { kind: "remove"; key: string }
  | { kind: "move"; key: string; direction: -1 | 1 }
  | null;

/**
 * One named collection in print order: the refs the reader put there, moved
 * with buttons so keyboard and phone work alike, and opened like any other
 * row. Back returns to this route with the row and scroll it left.
 */
export function CollectionPage({ index, id }: { index: RefIndex; id: string }) {
  const { data } = useSaved();
  const collection = data.collections.find((candidate) => candidate.id === id);
  const href = collectionHref(id);
  const [arrival] = useState(() => readListSnapshot(window.history.state, href));
  usePrintReturn(collection !== undefined, href);
  const title = useRef<HTMLHeadingElement>(null);
  const pending = useRef<Pending>(null);
  const renameButton = useRef<HTMLButtonElement>(null);
  const deleteButton = useRef<HTMLButtonElement>(null);
  const cancelDelete = useRef<HTMLButtonElement>(null);
  const renameInput = useRef<HTMLInputElement>(null);
  const focusRename = useRef(false);
  const [renaming, setRenaming] = useState(false);
  const [draft, setDraft] = useState("");
  const [renameError, setRenameError] = useState<string | null>(null);
  const [confirming, setConfirming] = useState(false);
  const [announcement, setAnnouncement] = useState("");

  useListRestore({
    arrival,
    href,
    save: (snapshot) => {
      const route = parseHash(window.location.hash);
      if (route.kind === "saved" && route.collectionId === id) {
        window.history.replaceState(snapshotState(snapshot), "");
      }
    },
  });

  useEffect(() => {
    if (renaming) {
      renameInput.current?.focus();
      renameInput.current?.select();
      return;
    }
    // The Rename button only exists after the form closes, so focus waits for that render.
    if (focusRename.current) {
      focusRename.current = false;
      renameButton.current?.focus();
    }
  }, [renaming]);

  useEffect(() => {
    if (confirming) cancelDelete.current?.focus();
  }, [confirming]);

  // A row that moves or disappears takes its focused button with it; land on
  // the same row's control in its new place, or the next row's Remove.
  useEffect(() => {
    const target = pending.current;
    if (target === null) return;
    pending.current = null;
    if (target.kind === "move") {
      const edge = target.direction === -1 ? "up" : "down";
      const button = document.querySelector<HTMLButtonElement>(
        `[data-collection-move="${CSS.escape(`${edge}:${target.key}`)}"]`,
      );
      (button ?? title.current)?.focus();
      return;
    }
    const button =
      target.key === ""
        ? null
        : document.querySelector<HTMLButtonElement>(
            `[data-collection-remove="${CSS.escape(target.key)}"]`,
          );
    (button ?? title.current)?.focus();
  }, [data]);

  if (collection === undefined) {
    return (
      <div className="saved-page">
        <a className="back-link" href="#/saved">
          ← Saved
        </a>
        <h1 id={TITLE_ID} className="saved-title" tabIndex={-1}>
          Collection not found
        </h1>
        <p className="notice">
          That saved collection is not on this device. <a href="#/saved">Back to Saved</a>
        </p>
      </div>
    );
  }

  const entries = collection.entries;
  const count = `${entries.length} ${entries.length === 1 ? "entry" : "entries"}`;

  const move = (ref: SavedRef, position: number, direction: -1 | 1) => {
    if (direction === -1 && position === 0) return;
    if (direction === 1 && position === entries.length - 1) return;
    const key = refKey(ref);
    pending.current = { kind: "move", key, direction };
    const result = moveSavedCollectionEntry(id, key, direction);
    if (result.moved) {
      setAnnouncement(
        `Moved ${resolveSavedRef(index, ref).name} to position ${result.index + 1} of ${entries.length}.`,
      );
    }
  };

  const remove = (position: number) => {
    const ref = entries[position];
    if (ref === undefined) return;
    const next = entries[position + 1] ?? entries[position - 1];
    pending.current = { kind: "remove", key: next === undefined ? "" : refKey(next) };
    removeSavedCollectionEntry(id, refKey(ref));
  };

  const startRename = () => {
    setConfirming(false);
    setDraft(collection.name);
    setRenameError(null);
    setRenaming(true);
  };

  const cancelRename = () => {
    focusRename.current = true;
    setRenaming(false);
    setRenameError(null);
  };

  const confirmDelete = () => {
    deleteSavedCollection(id);
    navigateHash("#/saved", { lmSavedFocus: true });
  };

  return (
    <div className="saved-page">
      <a className="back-link" href="#/saved">
        ← Saved
      </a>
      <p className="sr-only" role="status" aria-live="polite" aria-atomic="true">
        {announcement}
      </p>
      {renaming ? (
        <form
          className="collection-rename"
          onSubmit={(event) => {
            event.preventDefault();
            const result = renameSavedCollection(id, draft);
            if (result === "renamed") {
              cancelRename();
            } else {
              setRenameError(
                result === "full"
                  ? "Saved lists are full. Remove something before renaming this collection."
                  : result === "missing"
                    ? "This collection was removed."
                    : "Give the collection a name.",
              );
              renameInput.current?.focus();
            }
          }}
        >
          <input
            ref={renameInput}
            className="collection-rename-input"
            value={draft}
            onChange={(event) => setDraft(event.target.value)}
            aria-label="Collection name"
            maxLength={COLLECTION_NAME_LIMIT}
            required
            onKeyDown={(event) => {
              if (event.key === "Escape") {
                event.preventDefault();
                cancelRename();
              }
            }}
          />
          <button type="submit" className="btn-ghost">
            Save
          </button>
          <button type="button" className="btn-ghost" onClick={cancelRename}>
            Cancel
          </button>
          {renameError !== null && (
            <span className="notice is-error" role="alert">
              {renameError}
            </span>
          )}
        </form>
      ) : (
        <>
          <div className="collection-title-row">
            <h1 ref={title} id={TITLE_ID} className="saved-title" tabIndex={-1}>
              {collection.name}
            </h1>
            <span className="collection-count">{count}</span>
          </div>
          <div className="collection-header-actions">
            <button ref={renameButton} type="button" className="btn-ghost" onClick={startRename}>
              Rename
            </button>
            <button
              ref={deleteButton}
              type="button"
              className="btn-ghost"
              onClick={() => setConfirming(true)}
            >
              Delete
            </button>
            {entries.length > 0 && <PrintLink href={printHref({ kind: "collection", id })} />}
          </div>
        </>
      )}
      {confirming && (
        <div
          className="collection-confirm"
          role="group"
          aria-label="Delete collection"
          onKeyDown={(event) => {
            if (event.key === "Escape") {
              setConfirming(false);
              deleteButton.current?.focus();
            }
          }}
        >
          <p>Delete this collection? Favorites and recents stay.</p>
          <div className="backup-actions">
            <button type="button" className="btn-ghost" onClick={confirmDelete}>
              Delete
            </button>
            <button
              ref={cancelDelete}
              type="button"
              className="btn-ghost"
              onClick={() => {
                setConfirming(false);
                deleteButton.current?.focus();
              }}
            >
              Cancel
            </button>
          </div>
        </div>
      )}
      {entries.length === 0 ? (
        <p className="saved-empty">
          Nothing in this collection yet. Open a page and use Add to collection.
        </p>
      ) : (
        <CollectionList index={index} collection={collection} onMove={move} onRemove={remove} />
      )}
    </div>
  );
}

function CollectionList({
  index,
  collection,
  onMove,
  onRemove,
}: {
  index: RefIndex;
  collection: SavedCollection;
  onMove: (ref: SavedRef, position: number, direction: -1 | 1) => void;
  onRemove: (position: number) => void;
}) {
  const headingId = useId();
  return (
    <section className="collection-list-section" aria-labelledby={headingId}>
      <h2 id={headingId} className="sr-only">
        {collection.name} entries
      </h2>
      <ol className="collection-list">
        {collection.entries.map((savedRef, position) => {
          const resolved = resolveSavedRef(index, savedRef);
          const key = refKey(savedRef);
          const controlName = resolved.context
            ? `${resolved.name}, ${resolved.context}`
            : resolved.name;
          const badgeClass =
            savedRef.kind === "entry" ? `badge is-${savedRef.collection}` : "badge";
          return (
            <li className="collection-row" key={key}>
              <span className="collection-number" aria-hidden="true">
                {position + 1}
              </span>
              {resolved.missing ? (
                <div className="collection-main">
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
                <a
                  className="collection-main"
                  href={resolved.href}
                  data-restore={key}
                  onClick={(event) => {
                    if (!isPlainClick(event)) return;
                    event.preventDefault();
                    const snapshot = {
                      href: collectionHref(collection.id),
                      row: key,
                      rowTop: event.currentTarget.getBoundingClientRect().top,
                      focus: true,
                      scrollY: window.scrollY,
                    };
                    navigateHash(
                      resolved.href,
                      collectionOriginState({ name: collection.name, snapshot }),
                    );
                  }}
                >
                  <span className="saved-name">{resolved.name}</span>
                  <span className={badgeClass}>{resolved.badge}</span>
                  {resolved.context !== undefined && (
                    <span className="saved-context">{resolved.context}</span>
                  )}
                </a>
              )}
              <div className="collection-actions">
                <button
                  type="button"
                  className="collection-move"
                  data-collection-move={`up:${key}`}
                  aria-label={`Move ${controlName} up`}
                  aria-disabled={position === 0}
                  onClick={() => onMove(savedRef, position, -1)}
                >
                  ↑
                </button>
                <button
                  type="button"
                  className="collection-move"
                  data-collection-move={`down:${key}`}
                  aria-label={`Move ${controlName} down`}
                  aria-disabled={position === collection.entries.length - 1}
                  onClick={() => onMove(savedRef, position, 1)}
                >
                  ↓
                </button>
                <button
                  type="button"
                  className="collection-remove"
                  data-collection-remove={key}
                  aria-label={`Remove ${controlName} from ${collection.name}`}
                  onClick={() => onRemove(position)}
                >
                  Remove
                </button>
              </div>
            </li>
          );
        })}
      </ol>
    </section>
  );
}
