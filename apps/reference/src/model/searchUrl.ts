/**
 * The search page's state as a hash URL: `#/?q=fire&c=spells&class=wizard&level=3`.
 * Parameter names are a published contract (the sheet links in, people paste
 * these), so they are additive only. `q` is the query, `c` a collection id,
 * and each collection's facets use flat names that are read only when `c`
 * selects that collection. Unknown or stale values drop to "no restriction"
 * instead of erroring. Monsters use `crmin`, `crmax`, `type`, `size` and
 * `environment`; `type` is shared with feats because only the selected
 * collection's facets are read. Equipment shares `pmin`/`pmax` (an offered gp
 * breakpoint) and adds `slot`/`magic` for items, `prof`/`cat` for weapons, and
 * `kind`/`prof` for armor; `kind` is shared with class options because again
 * only the selected collection's facets are read.
 */

import { isCollectionId } from "../shared/collections.js";
import { SCHOOL_NAME } from "../shared/format.js";
import {
  knownArmorProficiency,
  knownArmorSlot,
  knownItemMagic,
  knownItemSlot,
  knownWeaponCategory,
  knownWeaponProficiency,
  priceChoice,
} from "../shared/gearFacets.js";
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
      case "items":
        if (facets.items.min !== null) params.set("pmin", String(facets.items.min));
        if (facets.items.max !== null) params.set("pmax", String(facets.items.max));
        if (facets.items.slot !== null) params.set("slot", facets.items.slot);
        if (facets.items.magic !== null) params.set("magic", facets.items.magic);
        break;
      case "weapons":
        if (facets.weapons.min !== null) params.set("pmin", String(facets.weapons.min));
        if (facets.weapons.max !== null) params.set("pmax", String(facets.weapons.max));
        if (facets.weapons.proficiency !== null) {
          params.set("prof", facets.weapons.proficiency);
        }
        if (facets.weapons.category !== null) params.set("cat", facets.weapons.category);
        break;
      case "armors":
        if (facets.armors.min !== null) params.set("pmin", String(facets.armors.min));
        if (facets.armors.max !== null) params.set("pmax", String(facets.armors.max));
        if (facets.armors.slot !== null) params.set("kind", facets.armors.slot);
        if (facets.armors.proficiency !== null) {
          params.set("prof", facets.armors.proficiency);
        }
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
    case "items":
      return {
        ...EMPTY_FACETS,
        items: {
          min: priceChoice(params.get("pmin")),
          max: priceChoice(params.get("pmax")),
          slot: knownItemSlot(params.get("slot")),
          magic: knownItemMagic(params.get("magic")),
        },
      };
    case "weapons":
      return {
        ...EMPTY_FACETS,
        weapons: {
          min: priceChoice(params.get("pmin")),
          max: priceChoice(params.get("pmax")),
          proficiency: knownWeaponProficiency(params.get("prof")),
          category: knownWeaponCategory(params.get("cat")),
        },
      };
    case "armors":
      return {
        ...EMPTY_FACETS,
        armors: {
          min: priceChoice(params.get("pmin")),
          max: priceChoice(params.get("pmax")),
          slot: knownArmorSlot(params.get("kind")),
          proficiency: knownArmorProficiency(params.get("prof")),
        },
      };
    default:
      return EMPTY_FACETS;
  }
}

/** What the loaded index can say is real; a facet value outside it came from a stale link. */
export interface KnownFacetValues {
  classTags: readonly string[];
  optionKinds: readonly string[];
  itemSlots: readonly string[];
}

/** `filter` with facet values the index doesn't know cleared; the same object when nothing was stale. */
export function reconcileFilter(filter: SearchFilter, known: KnownFacetValues): SearchFilter {
  const { spells, items, "class-options": options } = filter.facets;
  const staleClass = spells.class !== null && !known.classTags.includes(spells.class);
  const staleKind = options.kind !== null && !known.optionKinds.includes(options.kind);
  const staleSlot = items.slot !== null && !known.itemSlots.includes(items.slot);
  if (!staleClass && !staleKind && !staleSlot) return filter;
  const facets = keepFacets(
    {
      ...filter.facets,
      spells: staleClass ? { ...spells, class: null } : spells,
      items: staleSlot ? { ...items, slot: null } : items,
      "class-options": staleKind ? { kind: null } : options,
    },
    filter.collection,
  );
  return { ...filter, facets };
}
