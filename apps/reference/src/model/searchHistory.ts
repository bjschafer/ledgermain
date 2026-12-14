/**
 * What a list entry remembers in `history.state` so a return lands where the
 * reader left: which row they were on and how far the page was scrolled. It
 * stays out of the URL on purpose, since the URL is what gets shared.
 */

/** Where a list page was when the reader left it. Shared by search and saved collections. */
export interface ListSnapshot {
  /** The canonical hash this was taken under; a snapshot for any other page is obsolete. */
  href: string;
  /** `data-restore` identity of the anchor row (result id plus section anchor), if any was on screen. */
  row: string | null;
  /** The anchor row's distance from the viewport top, in px. */
  rowTop: number;
  /** Whether the anchor row had focus (it was opened, or keyboard focus sat on it). */
  focus: boolean;
  scrollY: number;
}

export interface SearchSnapshot extends ListSnapshot {
  /** Rows rendered, so a row past the first page exists again. */
  limit: number;
}

const KEY = "lmSearch";

export function snapshotState(snapshot: ListSnapshot): Record<string, ListSnapshot> {
  return { [KEY]: snapshot };
}

function stored(state: unknown, href: string): Record<string, unknown> | null {
  if (typeof state !== "object" || state === null) return null;
  const raw = (state as Record<string, unknown>)[KEY];
  if (typeof raw !== "object" || raw === null) return null;
  const snapshot = raw as Record<string, unknown>;
  if (
    snapshot.href !== href ||
    (snapshot.row !== null && typeof snapshot.row !== "string") ||
    typeof snapshot.rowTop !== "number" ||
    typeof snapshot.focus !== "boolean" ||
    typeof snapshot.scrollY !== "number" ||
    !Number.isFinite(snapshot.scrollY)
  ) {
    return null;
  }
  return snapshot;
}

/** A list snapshot stored in a history state value, if it is well formed and was taken under `href`. */
export function readListSnapshot(state: unknown, href: string): ListSnapshot | null {
  return stored(state, href) as ListSnapshot | null;
}

/** The search snapshot in a history state value, if it also carries a usable row limit. */
export function readSnapshot(state: unknown, href: string): SearchSnapshot | null {
  const snapshot = stored(state, href);
  if (
    snapshot === null ||
    typeof snapshot.limit !== "number" ||
    !Number.isFinite(snapshot.limit) ||
    snapshot.limit < 1
  ) {
    return null;
  }
  return snapshot as unknown as SearchSnapshot;
}

/** Stable identity of a result row: the entry plus the section anchor of an anchored hit. */
export function rowKey(entry: { collection: string; id: string; anchor?: string }): string {
  return `${entry.collection}/${entry.id}/${entry.anchor ?? ""}`;
}
