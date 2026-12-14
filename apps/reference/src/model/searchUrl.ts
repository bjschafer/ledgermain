/**
 * The search page's state as a hash URL: `#/?q=fire&c=spells&class=wizard&level=3`.
 * Parameter names are a published contract (the sheet links in, people paste
 * these), so they are additive only. `q` is the query, `c` a collection id,
 * and each collection's facets use flat names that are read only when `c`
 * selects that collection. Unknown or stale values drop to "no restriction"
 * instead of erroring. Monsters use `crmin`, `crmax`, `type`, `size` and
 * `environment`; `type` is shared with feats because only the selected
 * collection's facets are read. Feats add `preq` (a prerequisite feat id),
 * `bab` (the highest recorded base attack minimum to include), and
 * `abil`/`amin` (an ability and the highest recorded minimum to include).
 * Equipment shares `pmin`/`pmax` (an offered gp
 * breakpoint) and adds `slot`/`magic` for items, `prof`/`cat` for weapons, and
 * `kind`/`prof` for armor; `kind` is shared with class options, which also use
 * `class` and `level` (a recorded-level cutoff), because again only the
 * selected collection's facets are read.
 */

import { isCollectionId } from "../shared/collections.js";
import { FEAT_ABILITY_IDS } from "../shared/featFacets.js";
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
        if (facets.feats.prereq !== null) params.set("preq", facets.feats.prereq);
        if (facets.feats.bab !== null) params.set("bab", String(facets.feats.bab));
        if (facets.feats.ability !== null) params.set("abil", facets.feats.ability);
        if (facets.feats.abilityMax !== null) params.set("amin", String(facets.feats.abilityMax));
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
        if (facets["class-options"].classTag !== null) {
          params.set("class", facets["class-options"].classTag);
        }
        if (facets["class-options"].level !== null) {
          params.set("level", String(facets["class-options"].level));
        }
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

/** A feat URL id is a name slug; anything else cannot match a prerequisite. */
const FEAT_ID = /^[a-z0-9-]{1,80}$/;

/** A whole-number bound in `[min, max]`, or `null` for a missing or malformed value. */
function boundedInt(raw: string | null, min: number, max: number): number | null {
  if (raw === null || !/^\d{1,2}$/.test(raw)) return null;
  const value = Number.parseInt(raw, 10);
  return value >= min && value <= max ? value : null;
}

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
      const rawPrereq = params.get("preq");
      const prereq = rawPrereq !== null && FEAT_ID.test(rawPrereq) ? rawPrereq : null;
      const rawAbility = params.get("abil");
      const ability =
        rawAbility !== null && (FEAT_ABILITY_IDS as readonly string[]).includes(rawAbility)
          ? rawAbility
          : null;
      return {
        ...EMPTY_FACETS,
        feats: {
          type,
          prereq,
          bab: boundedInt(params.get("bab"), 0, 60),
          ability,
          abilityMax: ability === null ? null : boundedInt(params.get("amin"), 0, 50),
        },
      };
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
    case "class-options": {
      const tag = params.get("class");
      return {
        ...EMPTY_FACETS,
        "class-options": {
          kind: params.get("kind") || null,
          classTag: tag !== null && CLASS_TAG.test(tag) ? tag : null,
          level: boundedInt(params.get("level"), 1, 20),
        },
      };
    }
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
  /** Classes owning a page of the selected class-option kind. */
  optionClasses: readonly string[];
  /** Feat ids some feat names as a prerequisite. */
  featPrereqs: readonly string[];
}

/** `filter` with facet values the index doesn't know cleared; the same object when nothing was stale. */
export function reconcileFilter(filter: SearchFilter, known: KnownFacetValues): SearchFilter {
  const { spells, items, feats, "class-options": options } = filter.facets;
  const staleClass = spells.class !== null && !known.classTags.includes(spells.class);
  const staleKind = options.kind !== null && !known.optionKinds.includes(options.kind);
  const staleOptionClass =
    options.classTag !== null && !known.optionClasses.includes(options.classTag);
  const staleSlot = items.slot !== null && !known.itemSlots.includes(items.slot);
  const stalePrereq = feats.prereq !== null && !known.featPrereqs.includes(feats.prereq);
  if (!staleClass && !staleKind && !staleOptionClass && !staleSlot && !stalePrereq) return filter;
  const facets = keepFacets(
    {
      ...filter.facets,
      spells: staleClass ? { ...spells, class: null } : spells,
      items: staleSlot ? { ...items, slot: null } : items,
      feats: stalePrereq ? { ...feats, prereq: null } : feats,
      "class-options": {
        ...options,
        kind: staleKind ? null : options.kind,
        classTag: staleOptionClass ? null : options.classTag,
      },
    },
    filter.collection,
  );
  return { ...filter, facets };
}
