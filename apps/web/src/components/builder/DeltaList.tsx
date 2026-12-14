import { useMemo, useState } from "react";

import type { CharacterDoc, DerivedSheet, ModifierComponent, RefData } from "@pf1/schema";

import { signed } from "../../model/names.js";
import {
  previewDoc,
  type DeltaLine,
  type PreviewHints,
  type SheetPreview,
} from "../../model/sheetDelta.js";

/**
 * The transition is stored, not the computed preview, so a doc edit while the
 * block is open recomputes it. Callers close it when they commit or hide the
 * row, or every later edit keeps paying for a preview nobody sees.
 */
export interface DeltaCandidate {
  key: string;
  transition: (doc: CharacterDoc) => CharacterDoc;
  hints?: PreviewHints;
}

/** A surface's open Δ candidate and its computed preview. */
export interface DeltaPreview {
  key: string | null;
  preview: SheetPreview | null;
  toggle(key: string, transition: (doc: CharacterDoc) => CharacterDoc, hints?: PreviewHints): void;
  close(): void;
}

/** One open candidate per surface; `sheet` is the current sheet the caller already holds. */
export function useDeltaPreview(
  doc: CharacterDoc,
  sheet: DerivedSheet,
  refData: RefData,
): DeltaPreview {
  const [candidate, setCandidate] = useState<DeltaCandidate | null>(null);
  const preview = useMemo(
    () =>
      candidate
        ? previewDoc(doc, refData, candidate.transition, candidate.hints, { before: sheet })
        : null,
    [candidate, doc, sheet, refData],
  );
  return {
    key: candidate?.key ?? null,
    preview,
    toggle(key, transition, hints) {
      setCandidate((current) => (current?.key === key ? null : { key, transition, hints }));
    },
    close() {
      setCandidate(null);
    },
  };
}

/**
 * The explicit `Δ` that opens a candidate row's before/after block. One
 * control for touch, keyboard and mouse; nothing computes until it is pressed.
 */
export function DeltaToggle({
  open,
  onToggle,
  label,
}: {
  open: boolean;
  onToggle: () => void;
  label: string;
}) {
  return (
    <button
      type="button"
      className="delta-btn"
      aria-label={label}
      aria-expanded={open}
      title="Preview sheet changes"
      onClick={onToggle}
    >
      Δ
    </button>
  );
}

/**
 * A candidate's changed sheet lines, with a tap-to-expand provenance view on
 * each line that has added or removed modifiers. Reads as a small ledger block
 * inside the row that produced it: no modal, no second sheet.
 */
export function DeltaList({ preview }: { preview: SheetPreview }) {
  const [expanded, setExpanded] = useState<string | null>(null);
  return (
    <div className="delta" role="group" aria-label="Sheet change preview">
      <div className="delta-head">with current buffs and conditions</div>
      {preview.lines.map((line) => {
        const components = line.components;
        const isOpen = expanded === line.key;
        const content = (
          <>
            <span className="delta-label">{line.label}</span>
            <span className="delta-values">
              {line.before} → {line.after}
            </span>
            {line.detail ? <span className="delta-detail">{line.detail}</span> : null}
          </>
        );
        if (!components) {
          return (
            <div key={line.key} className="delta-line">
              {content}
            </div>
          );
        }
        return (
          <div key={line.key}>
            <button
              type="button"
              className="delta-line"
              aria-expanded={isOpen}
              onClick={() => setExpanded(isOpen ? null : line.key)}
            >
              {content}
            </button>
            {isOpen ? <ComponentDiff line={line} components={components} /> : null}
          </div>
        );
      })}
      {preview.hidden > 0 ? <div className="delta-more">{preview.hidden} more</div> : null}
      {preview.message ? <p className="delta-message">{preview.message}</p> : null}
      {preview.note ? <p className="delta-note">{preview.note}</p> : null}
    </div>
  );
}

function ComponentDiff({
  line,
  components,
}: {
  line: DeltaLine;
  components: NonNullable<DeltaLine["components"]>;
}) {
  const seen = new Set<string>();
  const rows: { component: ModifierComponent; present: boolean }[] = [];
  for (const component of components.added) {
    seen.add(`${component.source}\u0000${component.type}\u0000${component.value}`);
    rows.push({ component, present: true });
  }
  for (const component of components.removed) {
    const key = `${component.source}\u0000${component.type}\u0000${component.value}`;
    if (seen.has(key)) continue;
    rows.push({ component, present: false });
  }
  if (rows.length === 0) return null;
  return (
    <div className="prov delta-prov" role="group" aria-label={`${line.label} modifiers`}>
      {rows.map(({ component, present }, i) => (
        <div key={i} className={`prov-row${present && component.applied ? "" : " struck"}`}>
          <span className="src">
            {component.source}{" "}
            {component.type ? <span className="type">[{component.type}]</span> : null}
          </span>
          <span className="val">{signed(component.value)}</span>
        </div>
      ))}
    </div>
  );
}
