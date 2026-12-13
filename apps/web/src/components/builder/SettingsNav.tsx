import { SectionNav } from "../SectionNav.js";
import type { BuilderProps } from "./types.js";

/** Anchors the Settings rail lists; the Settings search reads the same set via `useNavSections`. */
export const SETTINGS_NAV_SELECTOR = ".settings-col [data-nav-label]";

/**
 * Section-jump navigation for the Settings tab — same rail as Build and Play.
 * Settings grew to ~17 panels, well past the point where finding one meant
 * scrolling the whole column looking for its heading.
 */
export function SettingsNav({
  doc,
  onActiveChange,
}: Pick<BuilderProps, "doc"> & { onActiveChange?: (sectionId: string) => void }) {
  return (
    <SectionNav
      containerSelector={SETTINGS_NAV_SELECTOR}
      revision={doc}
      ariaLabel="Jump to settings section"
      className="play-nav"
      onActiveChange={onActiveChange}
    />
  );
}
