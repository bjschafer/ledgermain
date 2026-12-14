import { isPlainClick, navigateHash } from "../hooks/useHashRoute.js";
import { snapshotState, type CollectionOrigin } from "../model/searchHistory.js";

export function CollectionBackLink({ origin }: { origin: CollectionOrigin }) {
  return (
    <a
      className="back-link"
      href={origin.snapshot.href}
      onClick={(event) => {
        if (!isPlainClick(event)) return;
        event.preventDefault();
        navigateHash(origin.snapshot.href, snapshotState(origin.snapshot));
      }}
    >
      ← {origin.name}
    </a>
  );
}
