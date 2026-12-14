/**
 * The search page's state as a hash URL: `#/?q=fire&c=spells&class=wizard&level=3`.
 * Parameter names are a published contract (the sheet links in, people paste
 * these), so they are additive only. `q` is the query, `c` a collection id,
 * and each collection's facets use flat names that are read only when `c`
 * selects that collection. Unknown or stale values drop to "no restriction"
 * instead of erroring. Monsters use `crmin`, `crmax`, `type`, `size` and
 * `environment`; `type` is shared with feats because only the selected
 * collection's facets are read.
 */

import { isCollectionId } from "../shared/collections.js";
import { SCHOOL_NAME } from "../shared/format.js";
import {
  crChoice,
  knownCreatureType,
  knownEnvironment,
  knownSize,
} from "../shared/monsterFacets.js";
import { CASTING_LABELS, facetId, SAVE_LABELS } from "../shared/spellFacets.js";
import { FEAT_TYPES, type SearchFilter } from "./search.js";
import { EMPTY_FACETS, keepFacets, type FacetState } from "./searchFacets.js";

/** The hash that opens `filter`'s search; the bare `#/` for the empty one. Parameters are in a fixed order, so equal filters give equal strings. */
export function searchHref(filter: SearchFilter): string {
  const params = new URLSearchParams();
  if (filter.query !== "") params.set("q", filter.query);
  if (filter.collection !== null) {
    params.set("c", filter.collection);
    const { facets } = filter;
    switch (filter.collection) {
      case "spells":
        if (facets.spells.class !== null) params.set("class", facets.spells.class);
        if (facets.spells.level !== null) params.set("level", String(facets.spells.level));
        if (facets.spells.school !== null) params.set("school", facets.spells.school);
        if (facets.spells.time !== null) params.set("time", facets.spells.time);
        if (facets.spells.save !== null) params.set("save", facets.spells.save);
        break;
      case "feats":
        if (facets.feats.type !== null) params.set("type", facets.feats.type);
        break;
      case "monsters":
        if (facets.monsters.crMin !== null) params.set("crmin", facets.monsters.crMin);
        if (facets.monsters.crMax !== null) params.set("crmax", facets.monsters.crMax);
        if (facets.monsters.type !== null) params.set("type", facets.monsters.type);
        if (facets.monsters.size !== null) params.set("size", facets.monsters.size);
        if (facets.monsters.environment !== null) {
          params.set("environment", facets.monsters.environment);
        }
        break;
      case "class-options":
        if (facets["class-options"].kind !== null) params.set("kind", facets["class-options"].kind);
        break;
    }
  }
  const query = params.toString();
  return query ? `#/?${query}` : "#/";
}

/** A class tag is a camelCase identifier; anything else cannot match a spell. */
const CLASS_TAG = /^[A-Za-z0-9_-]{1,60}$/;

/** Parse the query string of a search hash (no leading `?`) into a filter. Never throws. */
export function parseSearchQuery(query: string): SearchFilter {
  const params = new URLSearchParams(query);
  const rawCollection = params.get("c");
  const collection = rawCollection !== null && isCollectionId(rawCollection) ? rawCollection : null;
  const facets = collection === null ? EMPTY_FACETS : readFacets(params, collection);
  return { query: params.get("q") ?? "", collection, facets };
}

function readFacets(params: URLSearchParams, collection: string): FacetState {
  switch (collection) {
    case "spells": {
      const tag = params.get("class");
      const rawLevel = params.get("level") ?? "";
      return {
        ...EMPTY_FACETS,
        spells: {
          class: tag !== null && CLASS_TAG.test(tag) ? tag : null,
          level: /^[0-9]$/.test(rawLevel) ? Number(rawLevel) : null,
          school: facetId(SCHOOL_NAME, params.get("school")),
          time: facetId(CASTING_LABELS, params.get("time")),
          save: facetId(SAVE_LABELS, params.get("save")),
        },
      };
    }
    case "feats": {
      const wanted = params.get("type")?.toLowerCase();
      const type = FEAT_TYPES.find((t) => t.toLowerCase() === wanted) ?? null;
      return { ...EMPTY_FACETS, feats: { type } };
    }
    case "monsters": {
      return {
        ...EMPTY_FACETS,
        monsters: {
          crMin: crChoice(params.get("crmin") ?? ""),
          crMax: crChoice(params.get("crmax") ?? ""),
          type: knownCreatureType(params.get("type")),
          size: knownSize(params.get("size")),
          environment: knownEnvironment(params.get("environment")),
        },
      };
    }
    case "class-options":
      return { ...EMPTY_FACETS, "class-options": { kind: params.get("kind") || null } };
    default:
      return EMPTY_FACETS;
  }
}

/** What the loaded index can say is real; a facet value outside it came from a stale link. */
export interface KnownFacetValues {
  classTags: readonly string[];
  optionKinds: readonly string[];
}

/** `filter` with facet values the index doesn't know cleared; the same object when nothing was stale. */
export function reconcileFilter(filter: SearchFilter, known: KnownFacetValues): SearchFilter {
  const { spells, "class-options": options } = filter.facets;
  const staleClass = spells.class !== null && !known.classTags.includes(spells.class);
  const staleKind = options.kind !== null && !known.optionKinds.includes(options.kind);
  if (!staleClass && !staleKind) return filter;
  const facets = keepFacets(
    {
      ...filter.facets,
      spells: staleClass ? { ...spells, class: null } : spells,
      "class-options": staleKind ? { kind: null } : options,
    },
    filter.collection,
  );
  return { ...filter, facets };
}
