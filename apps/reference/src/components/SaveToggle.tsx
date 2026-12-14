import { isSaved, type SavedRef } from "../model/savedStore.js";
import { setSavedFavorite, useSaved } from "../hooks/useSaved.js";

/** The bookmark toggle keeps the same accessible name in both states. */
export function SaveToggle({ savedRef, name }: { savedRef: SavedRef; name: string }) {
  const { data } = useSaved();
  const saved = isSaved(data, savedRef);
  return (
    <button
      type="button"
      className="save-toggle"
      aria-pressed={saved}
      aria-label={`Save ${name} to favorites`}
      onClick={() => setSavedFavorite(savedRef, !saved)}
    >
      {saved ? "Saved" : "Save"}
    </button>
  );
}
