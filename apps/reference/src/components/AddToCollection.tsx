import { useEffect, useId, useRef, useState } from "react";

import { createSavedCollection, setSavedCollectionEntry, useSaved } from "../hooks/useSaved.js";
import { COLLECTION_NAME_LIMIT, refKey, type SavedRef } from "../model/savedStore.js";

/**
 * The "Add to collection" disclosure used on detail pages, the summon helper
 * and favorite rows. One checkbox per collection; a checked box means this
 * exact lookup is already in it, and pressing it takes the ref back out.
 */
export function AddToCollection({ savedRef, name }: { savedRef: SavedRef; name: string }) {
  const { data } = useSaved();
  const [open, setOpen] = useState(false);
  const [creating, setCreating] = useState(false);
  const [draft, setDraft] = useState("");
  const panelId = useId();
  const panel = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const newButton = useRef<HTMLButtonElement>(null);
  const pendingFocus = useRef<string | null>(null);
  const focusNew = useRef(false);
  const key = refKey(savedRef);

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
    panel.current
      ?.querySelector<HTMLInputElement>(`[data-add-choice="${CSS.escape(target)}"]`)
      ?.focus();
  }, [data.collections]);

  const close = () => {
    setOpen(false);
    setCreating(false);
    setDraft("");
    button.current?.focus();
  };

  const closeCreate = () => {
    setCreating(false);
    setDraft("");
  };

  const cancelCreate = () => {
    focusNew.current = true;
    closeCreate();
  };

  return (
    <div className="add-to-collection">
      <button
        ref={button}
        type="button"
        className="btn-ghost add-toggle"
        aria-expanded={open}
        aria-controls={panelId}
        onClick={() => {
          if (open) close();
          else setOpen(true);
        }}
      >
        Add to collection
        <span className="sr-only"> for {name}</span>
      </button>
      {open && (
        <div
          ref={panel}
          id={panelId}
          className="add-panel"
          role="group"
          aria-label={`Collections for ${name}`}
          onKeyDown={(event) => {
            if (event.key === "Escape") close();
          }}
        >
          {data.collections.length === 0 ? (
            <p className="add-empty">No collections yet.</p>
          ) : (
            <ul className="add-list">
              {data.collections.map((collection) => (
                <li key={collection.id}>
                  <label className="add-choice">
                    <input
                      type="checkbox"
                      data-add-choice={collection.id}
                      checked={collection.entries.some((entry) => refKey(entry) === key)}
                      onChange={(event) =>
                        setSavedCollectionEntry(
                          collection.id,
                          savedRef,
                          event.currentTarget.checked,
                        )
                      }
                    />
                    <span className="add-choice-name">{collection.name}</span>
                    <span className="add-choice-count">{collection.entries.length}</span>
                  </label>
                </li>
              ))}
            </ul>
          )}
          {creating ? (
            <form
              className="add-create"
              onSubmit={(event) => {
                event.preventDefault();
                const created = createSavedCollection(draft, savedRef);
                if (created.id !== null) {
                  pendingFocus.current = created.id;
                  closeCreate();
                } else {
                  // A full list keeps the form open; the notice says why nothing was added.
                  input.current?.focus();
                  input.current?.select();
                }
              }}
            >
              <input
                ref={input}
                className="add-create-input"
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
              <button type="button" className="btn-ghost" onClick={cancelCreate}>
                Cancel
              </button>
            </form>
          ) : (
            <div className="add-footer">
              <button
                ref={newButton}
                type="button"
                className="btn-ghost add-new"
                onClick={() => setCreating(true)}
              >
                New collection…
              </button>
              <button type="button" className="btn-ghost" onClick={close}>
                Done
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
