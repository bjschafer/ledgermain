import { useEffect, useId, useRef } from "react";

import {
  clearSavedRecents,
  removeSavedFavorite,
  removeSavedRecent,
  useSaved,
} from "../hooks/useSaved.js";
import { refKey, resolveSavedRef, type SavedRef } from "../model/savedStore.js";
import type { RefIndex } from "../shared/indexCodec.js";

const PAGE_TITLE_ID = "saved-page-title";

export function SavedPage({ index, collectionId }: { index: RefIndex; collectionId?: string }) {
  const { data } = useSaved();
  const empty = data.favorites.length === 0 && data.recents.length === 0;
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

  return (
    <div className="saved-page">
      <h1 id={PAGE_TITLE_ID} className="saved-title" tabIndex={-1}>
        Saved
      </h1>
      {collectionId !== undefined && (
        <p className="notice">That saved collection is not on this device.</p>
      )}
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
          <p className="saved-note">Saved on this device.</p>
        </>
      )}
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
      <button
        type="button"
        className="saved-remove"
        data-saved-remove={`${kind}:${refKey(savedRef)}`}
        aria-label={`Remove ${removeName} from ${removeLabel}`}
        onClick={onRemove}
      >
        Remove
      </button>
    </li>
  );
}
