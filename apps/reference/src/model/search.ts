/**
 * Ranking and filtering for the one search box. Pure and DOM-free: the page
 * holds the filter state and renders whatever `searchIndex` hands back.
 *
 * Deliberately not a search library — the index is a flat array of ~17,000 short
 * names, and a single linear scan per keystroke is faster than the fetch that
 * would be needed to load anything cleverer.
 */

import { KIND_INFO, optionFacetKind } from "../shared/classOptions.js";
import type { CollectionId } from "../shared/collections.js";
import { COLLECTION_LABEL, COLLECTIONS, collectionCode } from "../shared/collections.js";
import { featFacetTags } from "../shared/facets.js";
import {
  ARMOR_PROFICIENCY_LABEL,
  ARMOR_SLOT_LABEL,
  ITEM_MAGIC_LABEL,
  ITEM_SLOT_LABEL,
  priceLabel,
  priceRangeProblem,
  WEAPON_CATEGORY_LABEL,
  WEAPON_PROFICIENCY_LABEL,
  type ArmorFacets,
  type ItemFacets,
  type PriceBounds,
  type PriceRangeProblem,
  type WeaponFacets,
} from "../shared/gearFacets.js";
import type { IndexEntry } from "../shared/indexCodec.js";
import {
  creatureTypeLabel,
  ENVIRONMENT_LABELS,
  monsterCrLabel,
  monsterCrProblem,
  type MonsterFacets,
} from "../shared/monsterFacets.js";
import { saveFact, SPELL_ACTION_FILTERS, spellFacetLabel } from "../shared/spellFacets.js";
import { SEARCH_ALIASES, TOKEN_ALIASES, type SearchAlias } from "./searchAliases.js";
import {
  classDisplayName,
  EMPTY_FACETS,
  featAbilityName,
  keepFacets,
  matchesFacets,
  monsterSortCr,
  optionMatchesClassLevel,
  spellSortLevel,
  type ClassOptionFacets,
  type FacetState,
  type FeatFacets,
} from "./searchFacets.js";

export interface SearchFilter {
  query: string;
  /** `null` means every collection. */
  collection: CollectionId | null;
  /** Per-collection dimensions; only the selected collection's apply. */
  facets: FacetState;
}

export const EMPTY_FILTER: SearchFilter = {
  query: "",
  collection: null,
  facets: EMPTY_FACETS,
};

/** Rows per page: enough to scroll through, few enough to stay instant on every keystroke. */
export const RESULT_PAGE = 50;

/**
 * The feat tags offered as filters: the rulebooks' feat types. Foundry also
 * tags some feats `Offensive`, `Defensive`, `Ranged` and the like, but applies
 * those to only a fraction of the feats they describe, so a filter on one
 * would silently miss most of its matches.
 */
export const FEAT_TYPES = [
  "Combat",
  "Critical",
  "Style",
  "Teamwork",
  "Metamagic",
  "Item Creation",
  "Grit",
  "Panache",
  "Performance",
  "Story",
  "Racial",
  "Mythic",
] as const;

export interface SearchResult {
  /** The rendered slice, capped at the caller's limit. */
  entries: IndexEntry[];
  /** How many entries matched in total, cap included. */
  total: number;
}

/** Name-match ranks. Lower sorts first; aliases fill the gaps from `searchAliases`. */
const RANK = {
  exact: 0,
  prefix: 1,
  boundary: 2,
  midWord: 3,
  reordered: 4,
  typo: 6,
} as const;

/** Typo recovery only touches words long enough that a one- or two-letter slip is likely. */
const MIN_TYPO_LENGTH = 5;
const TWO_EDIT_LENGTH = 8;

/** Enough for the spell and summon lists' roman-numeral suffixes. */
const ROMAN = [
  "",
  "i",
  "ii",
  "iii",
  "iv",
  "v",
  "vi",
  "vii",
  "viii",
  "ix",
  "x",
  "xi",
  "xii",
  "xiii",
  "xiv",
  "xv",
  "xvi",
  "xvii",
  "xviii",
  "xix",
  "xx",
] as const;

/**
 * The form both sides of a match are compared in: lowercased, apostrophes
 * dropped, and every other run of punctuation a single space, so "5 foot step"
 * finds Take 5-Foot Step and "natures ally" finds Summon Nature's Ally.
 */
function searchKey(text: string): string {
  return text
    .toLowerCase()
    .replace(/['’]/g, "")
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
}

interface PreparedName {
  key: string;
  tokens: readonly string[];
}

/** Names never change once decoded, so each is keyed and tokenized once per index load. */
const preparedNames = new WeakMap<IndexEntry, PreparedName>();

function preparedName(entry: IndexEntry): PreparedName {
  let prepared = preparedNames.get(entry);
  if (prepared === undefined) {
    const key = searchKey(entry.name);
    prepared = { key, tokens: key === "" ? [] : key.split(" ") };
    preparedNames.set(entry, prepared);
  }
  return prepared;
}

interface QueryToken {
  text: string;
  /** The roman numeral a bare number means, so "summon monster 3" reaches III. */
  roman?: string;
}

interface QueryPlan {
  /** The normalized query exactly as typed, for whole-query aliases. */
  key: string;
  /** Query tokens after word aliases, rejoined: what contiguous matching compares. */
  text: string;
  tokens: readonly QueryToken[];
  /** The tokens run together, so "fire ball" can meet Fireball. */
  joined: string | null;
  /** A word every all-token match must contain literally, to reject most names cheaply. */
  anchor: string | null;
  /** Whether any token is long enough for typo recovery. */
  typo: boolean;
}

function planQuery(text: string): QueryPlan {
  const key = searchKey(text);
  const words = key === "" ? [] : key.split(" ");
  const expanded = words.length > 1 ? words.map((word) => TOKEN_ALIASES[word] ?? word) : words;
  const tokens = expanded.map((word): QueryToken => {
    const roman = /^\d{1,2}$/.test(word) ? ROMAN[Number(word)] : undefined;
    return roman === undefined ? { text: word } : { text: word, roman };
  });
  return {
    key,
    text: expanded.join(" "),
    tokens,
    joined: expanded.length > 1 ? expanded.join("") : null,
    anchor: tokens.find((token) => token.roman === undefined)?.text ?? null,
    typo: expanded.some((word) => word.length >= MIN_TYPO_LENGTH),
  };
}

function tokenMatches(nameToken: string, queryToken: QueryToken): boolean {
  if (nameToken === queryToken.text) return true;
  if (queryToken.text.length >= 3 && nameToken.startsWith(queryToken.text)) return true;
  return queryToken.roman !== undefined && nameToken === queryToken.roman;
}

function allTokensMatch(
  nameTokens: readonly string[],
  queryTokens: readonly QueryToken[],
): boolean {
  for (const queryToken of queryTokens) {
    if (!nameTokens.some((nameToken) => tokenMatches(nameToken, queryToken))) return false;
  }
  return true;
}

/** Reused by the typo pass: `boundedEditDistance` is synchronous and never re-enters. */
const editRow: number[] = [];

/** Levenshtein distance, giving up as soon as every path exceeds `max`; then `max + 1`. */
function boundedEditDistance(a: string, b: string, max: number): number {
  if (Math.abs(a.length - b.length) > max) return max + 1;
  const short = a.length <= b.length ? a : b;
  const long = a.length <= b.length ? b : a;
  // A single edit cannot change both ends of a word of two letters or more.
  if (
    max === 1 &&
    short.length >= 2 &&
    short[0] !== long[0] &&
    short[short.length - 1] !== long[long.length - 1]
  ) {
    return max + 1;
  }
  editRow.length = long.length + 1;
  for (let j = 0; j <= long.length; j++) editRow[j] = j;
  for (let i = 1; i <= short.length; i++) {
    let diagonal = editRow[0] ?? 0;
    editRow[0] = i;
    let rowMin = i;
    for (let j = 1; j <= long.length; j++) {
      const above = editRow[j] ?? 0;
      const cost = short[i - 1] === long[j - 1] ? 0 : 1;
      const value = Math.min(above + 1, (editRow[j - 1] ?? 0) + 1, diagonal + cost);
      editRow[j] = value;
      diagonal = above;
      if (value < rowMin) rowMin = value;
    }
    if (rowMin > max) return max + 1;
  }
  const distance = editRow[long.length] ?? max + 1;
  return distance <= max ? distance : max + 1;
}

function typoTokenMatches(
  nameTokens: readonly string[],
  queryTokens: readonly QueryToken[],
): boolean {
  for (const queryToken of queryTokens) {
    const text = queryToken.text;
    const max = text.length >= TWO_EDIT_LENGTH ? 2 : 1;
    const matched = nameTokens.some((nameToken) => {
      if (tokenMatches(nameToken, queryToken)) return true;
      if (text.length < MIN_TYPO_LENGTH || nameToken.length < MIN_TYPO_LENGTH) return false;
      return boundedEditDistance(nameToken, text, max) <= max;
    });
    if (!matched) return false;
  }
  return true;
}

function rankKeys(name: string, tokens: readonly string[], query: QueryPlan): number {
  if (query.text === "") return RANK.exact;
  // Every multi-word match needs its anchor word literally present, so one
  // substring test rejects most names before the other scans.
  if (query.tokens.length > 1 && query.anchor !== null && !name.includes(query.anchor)) return -1;
  const at = name.indexOf(query.text);
  if (at === 0) return name.length === query.text.length ? RANK.exact : RANK.prefix;
  if (at > 0) return name[at - 1] === " " ? RANK.boundary : RANK.midWord;
  if (query.joined !== null && query.joined !== query.text) {
    const joinedAt = name.indexOf(query.joined);
    if (joinedAt === 0) {
      return name.length === query.joined.length ? RANK.exact : RANK.prefix;
    }
    if (joinedAt > 0) return name[joinedAt - 1] === " " ? RANK.boundary : RANK.midWord;
  }
  if (query.tokens.length > 1 && allTokensMatch(tokens, query.tokens)) return RANK.reordered;
  return -1;
}

/**
 * Rank buckets for a name against a query. Lower sorts first. A player typing
 * "mirror" wants Mirror Image before Wall of Mirrors, and "fire" should put
 * Fireball above Delayed Blast Fireball — so a match at a word boundary beats
 * one buried mid-word.
 */
export function matchRank(name: string, query: string): number {
  const key = searchKey(name);
  const tokens = key === "" ? [] : key.split(" ");
  const plan = planQuery(query);
  const rank = rankKeys(key, tokens, plan);
  if (rank >= 0) return rank;
  return plan.typo && typoTokenMatches(tokens, plan.tokens) ? RANK.typo : -1;
}

/**
 * Tie-break order between equally ranked rows. A rules page names a whole
 * concept ("Charge", "Scrolls"), so it leads; a section inside an entry
 * ("Holding the Charge", a domain's granted power) is the narrowest hit, so
 * it trails everything else.
 */
function tieOrder(entry: IndexEntry): number {
  if (entry.anchor !== undefined) return COLLECTIONS.length;
  return entry.collection === "rules" ? -1 : collectionCode(entry.collection);
}

const aliasesByQuery = new Map<string, SearchAlias>(
  SEARCH_ALIASES.map((alias) => [alias.query, alias]),
);

/** Built once per index load, and only when a whole-query alias needs it. */
const entryMaps = new WeakMap<readonly IndexEntry[], Map<string, IndexEntry>>();

function entryMap(entries: readonly IndexEntry[]): Map<string, IndexEntry> {
  let map = entryMaps.get(entries);
  if (map === undefined) {
    map = new Map();
    for (const entry of entries) {
      map.set(`${entry.collection}/${entry.id}/${entry.anchor ?? ""}`, entry);
    }
    entryMaps.set(entries, map);
  }
  return map;
}

interface RankedMatch {
  entry: IndexEntry;
  rank: number;
  /** Spell level or monster CR when the collection sorts on one; `entry.level` otherwise. */
  level: number;
}

function sortOrder(entry: IndexEntry, filter: SearchFilter): number {
  if (filter.collection === "spells") return spellSortLevel(entry, filter.facets.spells);
  if (filter.collection === "monsters") return monsterSortCr(entry);
  if (filter.collection === "class-options" && filter.facets["class-options"].level !== null) {
    return entry.optionLevel ?? Number.MAX_SAFE_INTEGER;
  }
  return entry.level;
}

/** Every match for `filter`, ranked but unsorted; `searchIndex` orders and slices, the empty-state diagnosis reuses them without sorting. */
function collectMatches(entries: readonly IndexEntry[], filter: SearchFilter): RankedMatch[] {
  const query = planQuery(filter.query);
  const alias = query.key === "" ? undefined : aliasesByQuery.get(query.key);
  const aliasRanks = new Map<IndexEntry, number>();
  if (alias !== undefined) {
    const byKey = entryMap(entries);
    for (const target of alias.targets) {
      const entry = byKey.get(`${target.collection}/${target.id}/${target.anchor ?? ""}`);
      if (entry !== undefined) {
        aliasRanks.set(entry, Math.min(aliasRanks.get(entry) ?? alias.rank, alias.rank));
      }
    }
  }

  const matches: RankedMatch[] = [];
  let strong = false;

  for (const entry of entries) {
    if (filter.collection !== null && entry.collection !== filter.collection) continue;
    if (!matchesFacets(entry, filter.collection, filter.facets)) continue;
    const prepared = query.key === "" ? undefined : preparedName(entry);
    let rank = prepared === undefined ? RANK.exact : rankKeys(prepared.key, prepared.tokens, query);
    const aliasRank = aliasRanks.get(entry);
    if (aliasRank !== undefined) rank = rank < 0 ? aliasRank : Math.min(rank, aliasRank);
    if (rank < 0) continue;
    if (rank <= RANK.reordered) strong = true;
    matches.push({ entry, rank, level: sortOrder(entry, filter) });
  }

  // Typo recovery runs only when no name or shorthand already covers the whole
  // query, so the extra pass stays off the normal typing path and its hits sort
  // below every strong match.
  if (!strong && aliasRanks.size === 0 && query.typo) {
    for (const entry of entries) {
      if (filter.collection !== null && entry.collection !== filter.collection) continue;
      if (!matchesFacets(entry, filter.collection, filter.facets)) continue;
      const prepared = preparedName(entry);
      if (rankKeys(prepared.key, prepared.tokens, query) >= 0) continue;
      if (!typoTokenMatches(prepared.tokens, query.tokens)) continue;
      matches.push({ entry, rank: RANK.typo, level: sortOrder(entry, filter) });
    }
  }

  return matches;
}

/**
 * Filter by query, collection and that collection's facets, then order: best
 * match rank, then `tieOrder`, then spell level or monster CR (the chosen
 * class's own level when there is one), then name. Without a query every rank
 * is 0, which reduces this to the plain browse ordering the empty-query view
 * wants.
 */
export function searchIndex(
  entries: readonly IndexEntry[],
  filter: SearchFilter,
  limit: number,
): SearchResult {
  const matches = collectMatches(entries, filter);
  matches.sort(
    (a, b) =>
      a.rank - b.rank ||
      tieOrder(a.entry) - tieOrder(b.entry) ||
      a.level - b.level ||
      a.entry.name.localeCompare(b.entry.name),
  );
  return { entries: matches.slice(0, limit).map((m) => m.entry), total: matches.length };
}

/** One step out of an empty search: a link that keeps the query and drops one constraint. */
export interface SearchRelaxation {
  /** What the link says; the view shows `count` beside it. */
  label: string;
  /** The filter the link opens. */
  filter: SearchFilter;
  /** Results the link opens with; absent when it opens the browse view instead. */
  count?: number;
}

/** A credible near name for a query nothing matched. */
export interface SearchSuggestion {
  name: string;
  filter: SearchFilter;
  count: number;
}

/** Why a search is empty, and the ways out that keep the query. */
export interface EmptySearch {
  /** Which constraint emptied the results, or that the query matched no name anywhere. */
  kind: "facets" | "collection" | "miss" | "empty-collection";
  /** One sentence naming the query and the constraint. */
  message: string;
  /** One-step relaxations, most specific first. */
  actions: SearchRelaxation[];
  /** A near name to offer instead; only for a genuine miss. */
  suggestion: SearchSuggestion | null;
  /** A practical line when there is no credible correction. */
  hint: string | null;
}

const MISS_HINT = "Try a shorter word from the name. Shorthand like CLW, DR or AoO works too.";

/** The monster facets as one sentence fragment, in control order. */
function monsterConstraint(facets: MonsterFacets): string | null {
  const { type, size, environment } = facets;
  const cr = monsterCrLabel(facets);
  const parts: string[] = [];
  if (cr !== null) parts.push(`at ${cr}`);
  if (type !== null) parts.push(`of the ${creatureTypeLabel(type).toLowerCase()} type`);
  if (size !== null) parts.push(`of ${size} size`);
  if (environment !== null) {
    parts.push(
      environment === "underground"
        ? "underground"
        : environment === "any"
          ? "anywhere"
          : `in ${ENVIRONMENT_LABELS[environment].toLowerCase()}`,
    );
  }
  return parts.length === 0 ? null : parts.join(", ");
}

/** The price bounds as one clause, e.g. `costing up to 50 gp`. */
function priceConstraint(bounds: PriceBounds): string | null {
  const label = priceLabel(bounds);
  return label === null ? null : `costing ${label}`;
}

/** The active facets of `filter` as one sentence fragment, or `null` when none apply. */
function constraintOf(
  filter: SearchFilter,
  classNames: Record<string, string>,
  featNames: ReadonlyMap<string, string>,
): string | null {
  switch (filter.collection) {
    case "spells": {
      const { class: tag, level, school, time, save } = filter.facets.spells;
      const parts: string[] = [];
      if (tag !== null) parts.push(`on the ${classDisplayName(tag, classNames)} list`);
      if (level !== null) parts.push(`at level ${level}`);
      const facts: string[] = [];
      if (school !== null) facts.push(`${spellFacetLabel("school", school)} as their school`);
      if (time !== null) facts.push(`casting time: ${spellFacetLabel("time", time)}`);
      if (save !== null) facts.push(saveFact(save));
      if (facts.length > 0) parts.push(`with ${facts.join(", ")}`);
      return parts.length === 0 ? null : parts.join(" ");
    }
    case "feats": {
      const { type, prereq, bab, ability, abilityMax } = filter.facets.feats;
      const parts: string[] = [];
      if (type !== null) parts.push(`with the ${type} type`);
      if (prereq !== null) {
        parts.push(`that require ${featNames.get(prereq) ?? prereq}`);
      }
      if (bab !== null) parts.push(`with a recorded base attack minimum of at most +${bab}`);
      if (ability !== null) {
        const name = featAbilityName(ability);
        parts.push(
          abilityMax === null
            ? `that require ${name}`
            : `whose recorded ${name} minimum is at most ${abilityMax}`,
        );
      }
      return parts.length === 0 ? null : parts.join(" ");
    }
    case "monsters":
      return monsterConstraint(filter.facets.monsters);
    case "class-options": {
      const { kind, classTag, level } = filter.facets["class-options"];
      const parts: string[] = [];
      if (kind !== null) parts.push(`of the ${kind} kind`);
      if (classTag !== null) parts.push(`for the ${classDisplayName(classTag, classNames)} class`);
      if (level !== null) parts.push(`at or below level ${level}`);
      return parts.length === 0 ? null : parts.join(" ");
    }
    case "items": {
      const { slot, magic } = filter.facets.items;
      const parts: string[] = [];
      if (magic !== null) parts.push(`that are ${ITEM_MAGIC_LABEL[magic].toLowerCase()}`);
      if (slot !== null) {
        parts.push(
          slot === "slotless"
            ? "that are slotless"
            : `in the ${ITEM_SLOT_LABEL[slot].toLowerCase()} slot`,
        );
      }
      const price = priceConstraint(filter.facets.items);
      if (price !== null) parts.push(price);
      return parts.length === 0 ? null : parts.join(", ");
    }
    case "weapons": {
      const { proficiency, category } = filter.facets.weapons;
      const kind = [
        proficiency === null ? null : WEAPON_PROFICIENCY_LABEL[proficiency].toLowerCase(),
        category === null ? null : WEAPON_CATEGORY_LABEL[category].toLowerCase(),
      ]
        .filter(Boolean)
        .join(" ");
      const parts: string[] = [];
      if (kind !== "") parts.push(`that are ${kind}`);
      const price = priceConstraint(filter.facets.weapons);
      if (price !== null) parts.push(price);
      return parts.length === 0 ? null : parts.join(", ");
    }
    case "armors": {
      const { slot, proficiency } = filter.facets.armors;
      const parts: string[] = [];
      if (slot !== null) parts.push(`of the ${ARMOR_SLOT_LABEL[slot].toLowerCase()} type`);
      if (proficiency !== null) {
        parts.push(`with ${ARMOR_PROFICIENCY_LABEL[proficiency].toLowerCase()} proficiency`);
      }
      const price = priceConstraint(filter.facets.armors);
      if (price !== null) parts.push(price);
      return parts.length === 0 ? null : parts.join(", ");
    }
    default:
      return null;
  }
}

/** Each active facet cleared on its own, keeping the others, when that finds anything. */
function facetRelaxations(
  entries: readonly IndexEntry[],
  filter: SearchFilter,
  classNames: Record<string, string>,
  featNames: ReadonlyMap<string, string>,
): SearchRelaxation[] {
  const relaxations: SearchRelaxation[] = [];
  const drop = (label: string, next: SearchFilter) => {
    const count = collectMatches(entries, next).length;
    if (count > 0) relaxations.push({ label, filter: next, count });
  };
  switch (filter.collection) {
    case "spells": {
      const { class: tag, level } = filter.facets.spells;
      if (tag !== null) {
        drop(`Clear ${classDisplayName(tag, classNames)}`, {
          ...filter,
          facets: { ...filter.facets, spells: { ...filter.facets.spells, class: null } },
        });
      }
      if (level !== null) {
        drop(`Clear level ${level}`, {
          ...filter,
          facets: { ...filter.facets, spells: { ...filter.facets.spells, level: null } },
        });
      }
      for (const { key } of SPELL_ACTION_FILTERS) {
        const value = filter.facets.spells[key];
        if (value === null) continue;
        drop(`Clear ${spellFacetLabel(key, value)}`, {
          ...filter,
          facets: { ...filter.facets, spells: { ...filter.facets.spells, [key]: null } },
        });
      }
      break;
    }
    case "feats": {
      const feats = filter.facets.feats;
      const clear = (patch: Partial<FeatFacets>) => ({
        ...filter,
        facets: { ...filter.facets, feats: { ...feats, ...patch } },
      });
      if (feats.prereq !== null) {
        drop(`Clear ${featNames.get(feats.prereq) ?? feats.prereq}`, clear({ prereq: null }));
      }
      if (feats.bab !== null) drop(`Clear BAB +${feats.bab}`, clear({ bab: null }));
      if (feats.ability !== null) {
        drop(`Clear ${featAbilityName(feats.ability)}`, clear({ ability: null, abilityMax: null }));
      }
      if (feats.type !== null) drop(`Clear ${feats.type}`, clear({ type: null }));
      break;
    }
    case "monsters": {
      const monsters = filter.facets.monsters;
      const clear = (patch: Partial<MonsterFacets>) => ({
        ...filter,
        facets: { ...filter.facets, monsters: { ...monsters, ...patch } },
      });
      const cr = monsterCrLabel(monsters);
      if (cr !== null) drop(`Clear ${cr}`, clear({ crMin: null, crMax: null }));
      if (monsters.type !== null) {
        drop(`Clear ${creatureTypeLabel(monsters.type)}`, clear({ type: null }));
      }
      if (monsters.size !== null) drop(`Clear ${monsters.size}`, clear({ size: null }));
      if (monsters.environment !== null) {
        drop(`Clear ${ENVIRONMENT_LABELS[monsters.environment]}`, clear({ environment: null }));
      }
      break;
    }
    case "class-options": {
      const options = filter.facets["class-options"];
      const clear = (patch: Partial<ClassOptionFacets>) => ({
        ...filter,
        facets: { ...filter.facets, "class-options": { ...options, ...patch } },
      });
      if (options.kind !== null) drop(`Clear ${options.kind}`, clear({ kind: null }));
      if (options.classTag !== null) {
        drop(`Clear ${classDisplayName(options.classTag, classNames)}`, clear({ classTag: null }));
      }
      if (options.level !== null) drop(`Clear level ${options.level}`, clear({ level: null }));
      break;
    }
    case "items": {
      const items = filter.facets.items;
      const clear = (patch: Partial<ItemFacets>) => ({
        ...filter,
        facets: { ...filter.facets, items: { ...items, ...patch } },
      });
      if (priceLabel(items) !== null) drop("Clear price", clear({ min: null, max: null }));
      if (items.slot !== null) drop(`Clear ${ITEM_SLOT_LABEL[items.slot]}`, clear({ slot: null }));
      if (items.magic !== null) {
        drop(`Clear ${ITEM_MAGIC_LABEL[items.magic]}`, clear({ magic: null }));
      }
      break;
    }
    case "weapons": {
      const weapons = filter.facets.weapons;
      const clear = (patch: Partial<WeaponFacets>) => ({
        ...filter,
        facets: { ...filter.facets, weapons: { ...weapons, ...patch } },
      });
      if (priceLabel(weapons) !== null) drop("Clear price", clear({ min: null, max: null }));
      if (weapons.proficiency !== null) {
        drop(
          `Clear ${WEAPON_PROFICIENCY_LABEL[weapons.proficiency]}`,
          clear({ proficiency: null }),
        );
      }
      if (weapons.category !== null) {
        drop(`Clear ${WEAPON_CATEGORY_LABEL[weapons.category]}`, clear({ category: null }));
      }
      break;
    }
    case "armors": {
      const armors = filter.facets.armors;
      const clear = (patch: Partial<ArmorFacets>) => ({
        ...filter,
        facets: { ...filter.facets, armors: { ...armors, ...patch } },
      });
      if (priceLabel(armors) !== null) drop("Clear price", clear({ min: null, max: null }));
      if (armors.slot !== null)
        drop(`Clear ${ARMOR_SLOT_LABEL[armors.slot]}`, clear({ slot: null }));
      if (armors.proficiency !== null) {
        drop(`Clear ${ARMOR_PROFICIENCY_LABEL[armors.proficiency]}`, clear({ proficiency: null }));
      }
      break;
    }
  }
  return relaxations;
}

/** The one name nearest the whole query, offered only when no other name ties it. */
function nearName(entries: readonly IndexEntry[], filter: SearchFilter): SearchSuggestion | null {
  const key = searchKey(filter.query);
  const words = key === "" ? [] : key.split(" ");
  // A single token keeps the ranker's typo pass for ordinary slips; the whole
  // name only adds a missing space ("magicmissile"), so keep names that start
  // with the token. A multi-word query keeps names holding its anchor word.
  const prefix = words.length === 1 ? key.slice(0, 4) : null;
  const anchor = planQuery(filter.query).anchor;
  const max = key.length >= TWO_EDIT_LENGTH ? 2 : 1;
  let best = max + 1;
  let name: string | null = null;
  let tied = false;
  for (const entry of entries) {
    const prepared = preparedName(entry);
    if (prefix !== null) {
      if (!prepared.key.startsWith(prefix)) continue;
    } else if (anchor !== null && anchor.length >= 3 && !prepared.key.includes(anchor)) {
      continue;
    }
    const distance = boundedEditDistance(prepared.key, key, max);
    if (distance > max) continue;
    if (distance < best) {
      best = distance;
      name = entry.name;
      tied = false;
    } else if (distance === best && entry.name !== name) {
      tied = true;
    }
  }
  if (name === null || tied) return null;
  const scoped: SearchFilter = { ...filter, query: name };
  const scopedCount = collectMatches(entries, scoped).length;
  if (scopedCount > 0) return { name, filter: scoped, count: scopedCount };
  const everywhere: SearchFilter = { query: name, collection: null, facets: EMPTY_FACETS };
  const everywhereCount = collectMatches(entries, everywhere).length;
  return everywhereCount > 0 ? { name, filter: everywhere, count: everywhereCount } : null;
}

/** The selected equipment collection's price bounds when they cannot overlap. */
function priceProblemOf(filter: SearchFilter): PriceRangeProblem | null {
  switch (filter.collection) {
    case "items":
      return priceRangeProblem(filter.facets.items);
    case "weapons":
      return priceRangeProblem(filter.facets.weapons);
    case "armors":
      return priceRangeProblem(filter.facets.armors);
    default:
      return null;
  }
}

/** The filter with only its equipment collection's price bounds cleared. */
function clearPriceBounds(filter: SearchFilter): SearchFilter {
  switch (filter.collection) {
    case "items":
      return {
        ...filter,
        facets: { ...filter.facets, items: { ...filter.facets.items, min: null, max: null } },
      };
    case "weapons":
      return {
        ...filter,
        facets: { ...filter.facets, weapons: { ...filter.facets.weapons, min: null, max: null } },
      };
    case "armors":
      return {
        ...filter,
        facets: { ...filter.facets, armors: { ...filter.facets.armors, min: null, max: null } },
      };
    default:
      return filter;
  }
}

/**
 * Why the result list is empty, computed only on that path: a facet hiding
 * matches, a query that lives in another collection, or a name that matches
 * nowhere. Every action keeps the query and names the results it will open.
 * Call only when `searchIndex` returned no rows.
 */
export function explainEmptyResults(
  entries: readonly IndexEntry[],
  filter: SearchFilter,
  classNames: Record<string, string>,
): EmptySearch {
  const query = filter.query.trim();
  const quoted = `“${query}”`;
  const collection = filter.collection;
  const label = collection === null ? null : COLLECTION_LABEL[collection];
  const featNames = new Map<string, string>();
  for (const entry of entries) {
    if (entry.collection === "feats" && entry.anchor === undefined) {
      featNames.set(entry.id, entry.name);
    }
  }
  const constraint = constraintOf(filter, classNames, featNames);
  const clearFilters: SearchFilter = { ...filter, facets: keepFacets(filter.facets, null) };
  const withClearFilters = (actions: SearchRelaxation[], count: number): SearchRelaxation[] => {
    const best = actions.reduce((most, action) => Math.max(most, action.count ?? 0), 0);
    if (count > best) actions.push({ label: "Clear filters", filter: clearFilters, count });
    return actions;
  };

  // Bounds that cannot overlap are a typo in the controls, not an empty
  // catalog, so the message says which one to fix and the fix clears both.
  if (collection === "monsters") {
    const problem = monsterCrProblem(filter.facets.monsters);
    if (problem !== null) {
      const cleared: SearchFilter = {
        ...filter,
        facets: {
          ...filter.facets,
          monsters: { ...filter.facets.monsters, crMin: null, crMax: null },
        },
      };
      const count = collectMatches(entries, cleared).length;
      const actions =
        count > 0 ? [{ label: "Clear challenge rating", filter: cleared, count }] : [];
      return {
        kind: "facets",
        message: problem.message,
        actions: withClearFilters(actions, count),
        suggestion: null,
        hint: null,
      };
    }
  }

  const priceProblem = priceProblemOf(filter);
  if (priceProblem !== null) {
    const cleared = clearPriceBounds(filter);
    const count = collectMatches(entries, cleared).length;
    const actions = count > 0 ? [{ label: "Clear price", filter: cleared, count }] : [];
    return {
      kind: "facets",
      message: priceProblem.message,
      actions: withClearFilters(actions, count),
      suggestion: null,
      hint: null,
    };
  }

  if (query === "") {
    if (collection === null || label === null) {
      return { kind: "miss", message: "No matches.", actions: [], suggestion: null, hint: null };
    }
    const scoped = collectMatches(entries, { ...filter, facets: EMPTY_FACETS });
    if (scoped.length === 0) {
      return {
        kind: "empty-collection",
        message: `No pages in ${label}.`,
        actions: [{ label: "Browse all collections", filter: EMPTY_FILTER }],
        suggestion: null,
        hint: null,
      };
    }
    return {
      kind: "facets",
      message:
        constraint === null
          ? `No ${label.toLowerCase()} with these filters.`
          : `No ${label.toLowerCase()} ${constraint}.`,
      actions: withClearFilters(
        facetRelaxations(entries, filter, classNames, featNames),
        scoped.length,
      ),
      suggestion: null,
      hint: null,
    };
  }

  const anywhere = collectMatches(entries, {
    query: filter.query,
    collection: null,
    facets: EMPTY_FACETS,
  });
  if (anywhere.length === 0) {
    const suggestion = nearName(entries, filter);
    return {
      kind: "miss",
      message: `No matches anywhere for ${quoted}.`,
      actions: [],
      suggestion,
      hint: suggestion === null ? MISS_HINT : null,
    };
  }
  if (collection === null || label === null) {
    return {
      kind: "miss",
      message: `No matches anywhere for ${quoted}.`,
      actions: [],
      suggestion: null,
      hint: MISS_HINT,
    };
  }

  const scoped = collectMatches(entries, { ...filter, facets: EMPTY_FACETS });
  if (scoped.length > 0) {
    return {
      kind: "facets",
      message:
        constraint === null
          ? `No matches in ${label} for ${quoted} with these filters.`
          : `No matches in ${label} for ${quoted} ${constraint}.`,
      actions: withClearFilters(
        facetRelaxations(entries, filter, classNames, featNames),
        scoped.length,
      ),
      suggestion: null,
      hint: null,
    };
  }

  const counts = new Map<CollectionId, number>();
  for (const match of anywhere) {
    const id = match.entry.collection;
    counts.set(id, (counts.get(id) ?? 0) + 1);
  }
  const ordered = [...counts].sort(
    ([a, aCount], [b, bCount]) => bCount - aCount || collectionCode(a) - collectionCode(b),
  );
  const actions = ordered.slice(0, 3).flatMap(([id]): SearchRelaxation[] => {
    const next: SearchFilter = { ...filter, collection: id, facets: keepFacets(filter.facets, id) };
    const count = collectMatches(entries, next).length;
    return count === 0 ? [] : [{ label: `Search ${COLLECTION_LABEL[id]}`, filter: next, count }];
  });
  if (actions.length === 0 || ordered.length > 1) {
    actions.push({
      label: "Search all collections",
      filter: { ...filter, collection: null, facets: keepFacets(filter.facets, null) },
      count: anywhere.length,
    });
  }
  const names = ordered.map(([id]) => COLLECTION_LABEL[id]);
  const listed =
    names.length === 1
      ? names[0]
      : names.length === 2
        ? `${names[0]} and ${names[1]}`
        : `${names[0]}, ${names[1]} and ${names.length - 2} more`;
  return {
    kind: "collection",
    message: `No matches in ${label} for ${quoted}. It appears in ${listed}.`,
    actions,
    suggestion: null,
    hint: null,
  };
}

/** How many entries each collection holds, for the empty-query overview. Sections aren't entries. */
export function countByCollection(
  entries: readonly IndexEntry[],
): Record<string, number | undefined> {
  const counts: Record<string, number | undefined> = {};
  for (const entry of entries) {
    if (entry.anchor === undefined) counts[entry.collection] = (counts[entry.collection] ?? 0) + 1;
  }
  return counts;
}

/** Each of `FEAT_TYPES` some feat carries, in that order, with its feat count. */
export function featTypeCounts(
  entries: readonly IndexEntry[],
): { featType: string; count: number }[] {
  const counts = new Map<string, number>();
  for (const entry of entries) {
    if (entry.collection !== "feats") continue;
    for (const tag of featFacetTags(entry.facet)) counts.set(tag, (counts.get(tag) ?? 0) + 1);
  }
  return FEAT_TYPES.flatMap((featType) => {
    const count = counts.get(featType);
    return count === undefined ? [] : [{ featType, count }];
  });
}

/**
 * Every class-option kind some page carries, by plural label, with its page
 * count. With `facets`, the counts narrow to the chosen class and level while
 * the kind list itself stays complete, so the selector never loses an option.
 */
export function optionKindCounts(
  entries: readonly IndexEntry[],
  facets?: Pick<ClassOptionFacets, "classTag" | "level">,
): { label: string; plural: string; count: number }[] {
  const present = new Set<string>();
  const counts = new Map<string, number>();
  for (const entry of entries) {
    if (entry.collection !== "class-options" || entry.anchor !== undefined) continue;
    const kind = optionFacetKind(entry.facet);
    present.add(kind);
    if (facets && !optionMatchesClassLevel(entry, facets)) continue;
    counts.set(kind, (counts.get(kind) ?? 0) + 1);
  }
  return Object.values(KIND_INFO)
    .flatMap(({ label, plural }) =>
      present.has(label) ? [{ label, plural, count: counts.get(label) ?? 0 }] : [],
    )
    .sort((a, b) => a.plural.localeCompare(b.plural));
}
