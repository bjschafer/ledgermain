import { useRef, useState, type ChangeEvent } from "react";

import {
  LAYOUT_FILENAME,
  layoutFileJson,
  parseLayoutFile,
  type LayoutChoices,
} from "../../model/layoutFile.js";
import { showToast } from "../../state/toast.js";

/** Save this device's layout as a file, or take on one from another device or player. */
export function LayoutTransfer({
  layout,
  onLayoutChange,
}: {
  layout: LayoutChoices;
  onLayoutChange: (next: LayoutChoices) => void;
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [error, setError] = useState<string>();

  const download = () => {
    const url = URL.createObjectURL(
      new Blob([layoutFileJson(layout)], { type: "application/json" }),
    );
    const a = document.createElement("a");
    a.href = url;
    a.download = LAYOUT_FILENAME;
    a.click();
    URL.revokeObjectURL(url);
  };

  const onPick = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    try {
      const next = parseLayoutFile(await file.text());
      onLayoutChange(next);
      setError(undefined);
      showToast({
        message: "Layout imported",
        action: { label: "Undo", onAction: () => onLayoutChange(layout) },
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Couldn't read that file.");
    }
  };

  return (
    <>
      <p className="hint" style={{ margin: "12px 0" }}>
        Export your layout to use it on another device or share it with another player. The file
        holds your panel order, the columns choice above and your Sheet Side, and nothing about your
        characters.
      </p>
      <div className="settings-row">
        <button type="button" className="btn-ghost" onClick={download}>
          Export layout (.json)
        </button>
        <button type="button" className="btn-ghost" onClick={() => inputRef.current?.click()}>
          Import layout…
        </button>
        <input
          ref={inputRef}
          type="file"
          accept=".json,application/json"
          aria-label="Layout file"
          hidden
          onChange={(e) => void onPick(e)}
        />
      </div>
      {error && (
        <p className="hint" role="alert" style={{ color: "var(--oxblood-ink)", marginTop: 8 }}>
          {error}
        </p>
      )}
    </>
  );
}
