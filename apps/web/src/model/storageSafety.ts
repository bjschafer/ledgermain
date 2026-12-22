/**
 * How safe a character is when this browser holds the only copy. Pure: the
 * browser bindings are in `state/storageSafety.ts`.
 */

/** The last file export of one character from this browser. */
export interface ExportRecord {
  /** ISO timestamp. */
  at: string;
  /** `CharacterDoc.version` as exported; edits bump it, so a mismatch means unsaved changes. */
  version: number;
}

/**
 * Whether this browser deletes a site's data for not being visited. WebKit does
 * after seven days of browser use without an interaction on the site, and every
 * iOS browser is WebKit. An app opened from the Home Screen or Dock is exempt.
 */
export function clearsUnvisitedSites(browser: {
  userAgent: string;
  maxTouchPoints: number;
  standalone: boolean;
}): boolean {
  if (browser.standalone) return false;
  const ua = browser.userAgent;
  // iPadOS reports itself as a Mac, so a touch-capable "Mac" is an iPad.
  if (/iPhone|iPad|iPod/.test(ua)) return true;
  if (/Macintosh/.test(ua) && browser.maxTouchPoints > 1) return true;
  return /Safari\//.test(ua) && !/Chrom(e|ium)\/|Android/.test(ua);
}

const DAY_MS = 86_400_000;

/** "Last exported 3 days ago, and changed since." in calendar days of the player's own clock. */
export function describeExport(
  record: ExportRecord | undefined,
  version: number,
  now: Date,
): string {
  const at = record ? new Date(record.at) : undefined;
  if (!record || !at || Number.isNaN(at.getTime())) return "Never exported from this browser.";
  const midnight = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  // Rounded, because a daylight-saving change makes a day 23 or 25 hours long.
  const days = Math.max(0, Math.round((midnight(now) - midnight(at)) / DAY_MS));
  const when = days === 0 ? "today" : days === 1 ? "yesterday" : `${days} days ago`;
  return `Last exported ${when}, and ${record.version === version ? "unchanged" : "changed"} since.`;
}

/** Exports by character id from their stored JSON, dropping anything malformed. */
export function parseExportRecords(raw: string | null): Record<string, ExportRecord> {
  if (!raw) return {};
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return {};
  }
  if (typeof parsed !== "object" || parsed === null) return {};
  return Object.fromEntries(
    Object.entries(parsed as Record<string, Partial<ExportRecord> | null>).filter(
      ([, r]) => typeof r?.at === "string" && typeof r.version === "number",
    ),
  ) as Record<string, ExportRecord>;
}
