import { dismissSavedNotice, useSaved } from "../hooks/useSaved.js";

/** The one storage notice: a write failed, so the session keeps the change but a reload will not. */
export function SavedNotice() {
  const { notice } = useSaved();
  if (notice === null) return null;
  return (
    <p className="notice saved-notice" role="status">
      <span>{notice}</span>
      <button type="button" className="btn-ghost saved-notice-dismiss" onClick={dismissSavedNotice}>
        Dismiss
      </button>
    </p>
  );
}
