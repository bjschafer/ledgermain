import type { CharacterDoc } from "@pf1/schema";

import type { PlayLayout } from "../state/usePlayLayout.js";
import type { SheetSide } from "../state/useSheetSide.js";
import type { TextSize } from "../state/useTextSize.js";

import { SettingsSearch } from "./builder/SettingsSearch.js";
import { SettingsNav } from "./builder/SettingsNav.js";
import { SettingsSection } from "./builder/SettingsSection.js";
import type { BuilderProps } from "./builder/types.js";

/**
 * Settings mode's render tree, split out for `React.lazy` alongside
 * `BuildMode`. It carries the changelog and coverage-notes prose and the
 * external-character importers, none of which a player opens mid-session.
 *
 * Settings has no stat strip to stack with, so the rail stands alone as the
 * first of this mode's two layout-grid children.
 */
export function SettingsMode({
  onActiveSection,
  onImportCharacter,
  onResetAll,
  onDeleteCharacter,
  onSignOut,
  actionPending,
  onOpenPrint,
  textSize,
  onTextSizeChange,
  playLayout,
  onPlayLayoutChange,
  sheetSide,
  onSheetSideChange,
  ...props
}: BuilderProps & {
  onActiveSection: (sectionId: string) => void;
  onImportCharacter: (doc: CharacterDoc) => void;
  onResetAll: () => void;
  onDeleteCharacter: (id: string) => void;
  onSignOut: () => void;
  actionPending: boolean;
  onOpenPrint: () => void;
  textSize: TextSize;
  onTextSizeChange: (size: TextSize) => void;
  playLayout: PlayLayout;
  onPlayLayoutChange: (layout: PlayLayout) => void;
  sheetSide: SheetSide;
  onSheetSideChange: (side: SheetSide) => void;
}) {
  return (
    <>
      <SettingsNav doc={props.doc} onActiveChange={onActiveSection} />
      <div className="build-col">
        <SettingsSearch revision={props.doc} />
        <SettingsSection
          {...props}
          onImportCharacter={onImportCharacter}
          onResetAll={onResetAll}
          onDeleteCharacter={onDeleteCharacter}
          onSignOut={onSignOut}
          actionPending={actionPending}
          onOpenPrint={onOpenPrint}
          textSize={textSize}
          onTextSizeChange={onTextSizeChange}
          playLayout={playLayout}
          onPlayLayoutChange={onPlayLayoutChange}
          sheetSide={sheetSide}
          onSheetSideChange={onSheetSideChange}
        />
      </div>
    </>
  );
}
