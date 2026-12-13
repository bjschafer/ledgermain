/**
 * What a search entry remembers in `history.state` so a return lands where the
 * reader left: how many rows were showing, which row they were on, and how far
 * the page was scrolled. It stays out of the URL on purpose, since the URL is
 * what gets shared.
 */

export interface SearchSnapshot {
  /** The canonical search hash this was taken under; a snapshot for any other search is obsolete. */
  href: string;
  /** Rows rendered, so a row past the first page exists again. */
  limit: number;
  /** `data-restore` identity of the anchor row (result id plus section anchor), if any was on screen. */
  row: string | null;
  /** The anchor row's distance from the viewport top, in px. */
  rowTop: number;
  /** Whether the anchor row had focus (it was opened, or keyboard focus sat on it). */
  focus: boolean;
  scrollY: number;
}

const KEY = "lmSearch";

export function snapshotState(snapshot: SearchSnapshot): Record<string, SearchSnapshot> {
  return { [KEY]: snapshot };
}

/** The snapshot stored in a history state value, if it is well formed and was taken under `href`. */
export function readSnapshot(state: unknown, href: string): SearchSnapshot | null {
  if (typeof state !== "object" || state === null) return null;
  const raw = (state as Record<string, unknown>)[KEY];
  if (typeof raw !== "object" || raw === null) return null;
  const s = raw as Record<string, unknown>;
  if (
    s.href !== href ||
    typeof s.limit !== "number" ||
    !Number.isFinite(s.limit) ||
    s.limit < 1 ||
    (s.row !== null && typeof s.row !== "string") ||
    typeof s.rowTop !== "number" ||
    typeof s.focus !== "boolean" ||
    typeof s.scrollY !== "number" ||
    !Number.isFinite(s.scrollY)
  ) {
    return null;
  }
  return s as unknown as SearchSnapshot;
}

/** Stable identity of a result row: the entry plus the section anchor of an anchored hit. */
export function rowKey(entry: { collection: string; id: string; anchor?: string }): string {
  return `${entry.collection}/${entry.id}/${entry.anchor ?? ""}`;
}
