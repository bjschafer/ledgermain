import { isSaved, type SavedRef } from "../model/savedStore.js";
import { toggleSavedFavorite, useSaved } from "../hooks/useSaved.js";

/**
 * The bookmark toggle on a detail page or the summon helper. `aria-pressed`
 * carries the state, and the accessible name says what the next press does, so
 * a reader returning with Back hears the same answer the visible label shows.
 */
export function SaveToggle({ savedRef, name }: { savedRef: SavedRef; name: string }) {
  const { data } = useSaved();
  const saved = isSaved(data, savedRef);
  return (
    <button
      type="button"
      className="save-toggle"
      aria-pressed={saved}
      aria-label={saved ? `Saved: Remove ${name} from favorites` : `Save ${name} to favorites`}
      onClick={() => toggleSavedFavorite(savedRef)}
    >
      {saved ? "Saved" : "Save"}
    </button>
  );
}
