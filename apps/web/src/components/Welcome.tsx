import { lazy, Suspense, useEffect, useRef, useState, type ChangeEvent } from "react";

import type { CharacterDoc, RefData } from "@pf1/schema";

import { SAMPLE_ID } from "../db/characters.js";
import type { ImportReport } from "../model/externalImport.js";
import { setWelcomeDismissed } from "../model/welcome.js";
import { loadChunk } from "../state/loadChunk.js";
import { browserClearsUnvisitedSites } from "../state/storageSafety.js";
import { showToast } from "../state/toast.js";
import { apiBaseUrl } from "../sync/config.js";

const ImportReportPanel = lazy(() =>
  loadChunk(() => import("./ImportReportPanel.js")).then((m) => ({
    default: m.ImportReportPanel,
  })),
);

type Destination = "play" | "build";

/**
 * First-visit dialog: try the sample, start blank, or import a file. Any way
 * out records the answer, so it never returns on this browser. The blank
 * character the loader made is already active, so Build and dismissing just
 * close it.
 */
export function Welcome({
  refData,
  activeId,
  onSwitch,
  onImport,
  onClose,
}: {
  refData: RefData;
  activeId: string;
  onSwitch: (id: string) => Promise<void>;
  onImport: (doc: CharacterDoc) => Promise<void>;
  /** Where the player lands; the tab for it gets focus back. */
  onClose: (destination: Destination) => void;
}) {
  const surfaceRef = useRef<HTMLDivElement>(null);
  const firstRef = useRef<HTMLButtonElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  // Set after an external import, whose report the player should read before leaving.
  const [report, setReport] = useState<ImportReport>();

  const finish = (destination: Destination) => {
    setWelcomeDismissed();
    onClose(destination);
  };

  useEffect(() => {
    firstRef.current?.focus();
  }, []);

  const trySample = async () => {
    setBusy(true);
    await onSwitch(SAMPLE_ID);
    finish("play");
  };

  const handleFile = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    setBusy(true);
    setError(undefined);
    try {
      const { importPickedFile } = await loadChunk(() => import("../model/importPickedFile.js"));
      const picked = await importPickedFile(file, refData, activeId);
      await onImport(picked.doc);
      showToast({ message: picked.message });
      if (picked.report) {
        setReport(picked.report);
        setBusy(false);
      } else {
        finish("play");
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Couldn't read that file.");
      setBusy(false);
    }
  };

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === "Escape") {
      e.stopPropagation();
      finish(report ? "play" : "build");
      return;
    }
    if (e.key !== "Tab") return;
    const items = Array.from(
      surfaceRef.current?.querySelectorAll<HTMLElement>(
        "button:not(:disabled), summary, a[href]",
      ) ?? [],
    );
    const first = items[0];
    const last = items[items.length - 1];
    if (!first || !last) return;
    if (e.shiftKey && document.activeElement === first) {
      e.preventDefault();
      last.focus();
    } else if (!e.shiftKey && document.activeElement === last) {
      e.preventDefault();
      first.focus();
    }
  };

  // Without an API configured there's genuinely nowhere to sync to.
  const syncEnabled = apiBaseUrl() !== undefined;

  return (
    <div className="welcome-backdrop" role="presentation">
      {/* oxlint-disable-next-line jsx-a11y/no-noninteractive-element-interactions -- Escape and the Tab trap are dialog-level keys */}
      <div
        className="welcome"
        role="dialog"
        aria-modal="true"
        aria-labelledby="welcome-title"
        ref={surfaceRef}
        onKeyDown={onKeyDown}
      >
        <h2 id="welcome-title" className="welcome-title">
          Welcome to Ledgermain
        </h2>
        {report ? (
          <>
            <Suspense fallback={null}>
              <ImportReportPanel report={report} />
            </Suspense>
            <div className="welcome-actions">
              <button
                type="button"
                className="btn-ghost"
                ref={firstRef}
                onClick={() => finish("play")}
              >
                Open in Play
              </button>
            </div>
          </>
        ) : (
          <>
            <p>
              {syncEnabled ? (
                <>
                  Your characters are saved <strong>in this browser</strong>. Signing in (top right)
                  is optional: it backs them up and syncs your other devices. Without it, clearing
                  site data or switching devices loses them for good.
                </>
              ) : (
                <>
                  Everything is saved <strong>in this browser only</strong>, with no account, sync
                  or backup. Clearing site data or switching devices loses it for good.
                </>
              )}
              {browserClearsUnvisitedSites() &&
                " This browser also deletes it after about seven days of browsing without a visit."}
            </p>
            <div className="welcome-choices">
              <button
                type="button"
                className="welcome-choice"
                ref={firstRef}
                disabled={busy}
                onClick={() => void trySample()}
              >
                <span className="welcome-choice-name">Try sample</span>
                <span className="welcome-choice-hint">A finished character, open in Play</span>
              </button>
              <button
                type="button"
                className="welcome-choice"
                disabled={busy}
                onClick={() => finish("build")}
              >
                <span className="welcome-choice-name">Build</span>
                <span className="welcome-choice-hint">Start a blank character</span>
              </button>
              <button
                type="button"
                className="welcome-choice"
                disabled={busy}
                onClick={() => fileRef.current?.click()}
              >
                <span className="welcome-choice-name">Import</span>
                <span className="welcome-choice-hint">From a file, e.g. an export</span>
              </button>
              <input
                ref={fileRef}
                type="file"
                tabIndex={-1}
                aria-label="Character file to import"
                accept=".json,.xml,.html,.por,application/json,text/xml,text/html"
                hidden
                onChange={(e) => void handleFile(e)}
              />
            </div>
            {error && (
              <p className="welcome-error" role="alert">
                {error}
              </p>
            )}
            <button
              type="button"
              className="btn-ghost welcome-skip"
              disabled={busy}
              onClick={() => finish("build")}
            >
              Not now
            </button>
          </>
        )}
      </div>
    </div>
  );
}
