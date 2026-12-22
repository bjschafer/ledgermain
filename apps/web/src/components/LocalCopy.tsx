import type { CharacterDoc } from "@pf1/schema";

import { SAMPLE_ID } from "../db/characters.js";
import { isWorthMoving } from "../model/legacyHost.js";
import { describeExport } from "../model/storageSafety.js";
import {
  browserClearsUnvisitedSites,
  downloadCharacter,
  useLastExport,
  useLocalCopyNotice,
  usePersistence,
} from "../state/storageSafety.js";
import { showToast } from "../state/toast.js";
import type { SyncStatus } from "../sync/status.js";

/**
 * Told once to a player whose browser deletes the data of sites it hasn't shown
 * in a while, when that browser holds the only copy of a character they made.
 * It waits for a class, so it never greets someone still naming their first
 * character. An export, a sign-in, or "Got it" ends it.
 */
export function LocalCopyNotice({
  doc,
  status,
  onSignIn,
}: {
  doc: CharacterDoc;
  status: SyncStatus;
  onSignIn: () => void;
}) {
  const [dismissed, dismiss] = useLocalCopyNotice();
  const exported = useLastExport(doc.id) !== undefined;
  const unsynced = status.kind === "disabled" || status.kind === "signed-out";
  const made = isWorthMoving(doc, SAMPLE_ID) && doc.identity.classes.length > 0;
  if (dismissed || exported || !unsynced || !made) return null;
  if (!browserClearsUnvisitedSites()) return null;

  return (
    <aside className="sync-banner local-copy-notice" aria-label="Keeping your characters">
      <div className="sync-banner-body">
        <strong>
          This browser holds the only copy of {doc.identity.name || "this character"}.
        </strong>
        <span>
          It also deletes a site's data after about seven days of browsing without a visit.{" "}
          {status.kind === "disabled"
            ? "Export a file if you might be away that long."
            : "Sign in to keep a synced copy, or export a file, if you might be away that long."}
        </span>
      </div>
      <div className="sync-banner-actions">
        {status.kind === "signed-out" && (
          <button type="button" onClick={onSignIn}>
            Sign in to sync
          </button>
        )}
        <button type="button" onClick={() => downloadCharacter(doc)}>
          Export
        </button>
        <button type="button" onClick={dismiss}>
          Got it
        </button>
      </div>
    </aside>
  );
}

/** The Export panel's account of how safe this device's copy is. */
export function LocalCopyStatus({ doc }: { doc: CharacterDoc }) {
  const record = useLastExport(doc.id);
  const { kept, ask } = usePersistence();
  return (
    <div className="local-copy-status">
      <p className="hint">{describeExport(record, doc.version, new Date())}</p>
      {kept === true && (
        <p className="hint">
          This browser has agreed not to clear your characters when it runs low on space.
        </p>
      )}
      {kept === false && (
        <p className="hint">
          This browser may clear your characters when it runs low on space.{" "}
          <button
            type="button"
            className="spell-link"
            onClick={() =>
              void ask().then((granted) => {
                if (!granted) {
                  showToast({
                    message: "The browser said no. Sign in to sync or export to be safe.",
                  });
                }
              })
            }
          >
            Ask it to keep them
          </button>
        </p>
      )}
      {browserClearsUnvisitedSites() && (
        <p className="hint">
          It also deletes a site's data after about seven days of browsing without a visit, so sync
          or export before a long break.
        </p>
      )}
    </div>
  );
}
