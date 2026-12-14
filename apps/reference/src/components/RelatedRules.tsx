import { useMemo } from "react";

import { detailHref } from "../hooks/useHashRoute.js";
import type { CollectionId } from "../shared/collections.js";
import type { RefIndex } from "../shared/indexCodec.js";
import { RELATED_RULES } from "../shared/relatedRules.js";

/**
 * The curated "what next" links for one entry, resolved against the index so a
 * stale map entry or a removed section never becomes a broken link. A page with
 * no curated links, or none that resolve, renders nothing at all.
 */
export function RelatedRules({
  collection,
  id,
  index,
}: {
  collection: CollectionId;
  id: string;
  index: RefIndex;
}) {
  const links = useMemo(() => {
    const curated = RELATED_RULES[`${collection}:${id}`] ?? [];
    if (curated.length === 0) return [];

    return curated.flatMap((link) => {
      const page = index.entries.find(
        (entry) =>
          entry.collection === link.collection &&
          entry.id === link.id &&
          entry.anchor === undefined,
      );
      if (!page) return [];
      const section = link.section
        ? index.entries.find(
            (entry) =>
              entry.collection === link.collection &&
              entry.id === link.id &&
              entry.anchor === link.section,
          )
        : undefined;
      if (link.section && !section) return [];
      return [{ ...link, target: section ? `${page.name} · ${section.name}` : page.name }];
    });
  }, [index, collection, id]);

  if (links.length === 0) return null;

  return (
    <nav className="related-rules" aria-labelledby="related-rules-title">
      <h2 className="related-rules-title" id="related-rules-title">
        Related rules
      </h2>
      <ul>
        {links.map((link) => (
          <li key={`${link.collection}/${link.id}/${link.section ?? ""}`}>
            <a href={detailHref(link.collection, link.id, link.section)}>
              <span className="related-rules-label">{link.label}</span>
              <span className="related-rules-target">{link.target}</span>
            </a>
          </li>
        ))}
      </ul>
    </nav>
  );
}
