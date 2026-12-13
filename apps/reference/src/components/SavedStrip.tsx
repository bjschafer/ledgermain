import { useSaved } from "../hooks/useSaved.js";
import { refKey, resolveSavedRef } from "../model/savedStore.js";
import type { RefIndex } from "../shared/indexCodec.js";

/** At most this many favorites ride the home strip; the rest live on `#/saved`. */
const STRIP_FAVORITES = 4;

/**
 * The compact saved strip above the browse boards. Nothing renders while
 * nothing is saved, so the fresh home view is exactly what it was before.
 */
export function SavedStrip({ index }: { index: RefIndex }) {
  const { data } = useSaved();
  if (data.favorites.length === 0) return null;
  const favorites = data.favorites.slice(0, STRIP_FAVORITES);

  return (
    <section className="saved-strip" aria-label="Saved">
      <span className="saved-strip-title">Saved</span>
      <div className="saved-strip-chips">
        {favorites.map((ref) => {
          const resolved = resolveSavedRef(index, ref);
          if (resolved.missing && resolved.searchHref !== undefined) {
            return (
              <a
                key={refKey(ref)}
                className="saved-chip is-missing"
                href={resolved.searchHref}
                aria-label={`Search for ${resolved.name}`}
              >
                {resolved.name}
              </a>
            );
          }
          return (
            <a key={refKey(ref)} className="saved-chip" href={resolved.href}>
              <span className="saved-chip-name">{resolved.name}</span>
              <span className="saved-chip-badge">{resolved.badge}</span>
            </a>
          );
        })}
      </div>
      <a className="saved-strip-all" href="#/saved">
        All saved →
      </a>
    </section>
  );
}
