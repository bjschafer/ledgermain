import type { ImportReport } from "../model/externalImport.js";

const SOURCE_LABEL: Record<ImportReport["source"], string> = {
  pathbuilder: "Pathbuilder 1e",
  herolab: "Hero Lab classic",
  foundry: "Foundry VTT",
};

/**
 * Renders the mapped/unmapped tally + full lists from a Pathbuilder/Hero Lab
 * import — a native Ledgermain export never produces a report (see
 * `importPickedFile`), so this only ever appears after a best-effort
 * external import.
 */
export function ImportReportPanel({ report }: { report: ImportReport }) {
  return (
    <div className="import-report">
      <p className="hint">
        Imported from {SOURCE_LABEL[report.source]}: {report.mapped.length} mapped,{" "}
        {report.unmapped.length} not recognized.
      </p>
      {report.unmapped.length > 0 && (
        <details open>
          <summary className="hint">Not recognized ({report.unmapped.length})</summary>
          <ul>
            {report.unmapped.map((line, i) => (
              <li key={i} className="hint">
                {line}
              </li>
            ))}
          </ul>
        </details>
      )}
      {report.mapped.length > 0 && (
        <details>
          <summary className="hint">Mapped ({report.mapped.length})</summary>
          <ul>
            {report.mapped.map((line, i) => (
              <li key={i} className="hint">
                {line}
              </li>
            ))}
          </ul>
        </details>
      )}
    </div>
  );
}
