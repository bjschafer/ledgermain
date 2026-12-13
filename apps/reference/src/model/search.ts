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
import { COLLECTIONS, collectionCode } from "../shared/collections.js";
import { featFacetTags } from "../shared/facets.js";
import type { IndexEntry } from "../shared/indexCodec.js";
import { SEARCH_ALIASES, TOKEN_ALIASES, type SearchAlias } from "./searchAliases.js";
import { EMPTY_FACETS, matchesFacets, spellSortLevel, type FacetState } from "./searchFacets.js";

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

/** Reused by the typo pass: `withinEditDistance` is synchronous and never re-enters. */
const editRow: number[] = [];

/** Bounded Levenshtein, giving up as soon as every path exceeds `max`. */
function withinEditDistance(a: string, b: string, max: number): boolean {
  if (Math.abs(a.length - b.length) > max) return false;
  const short = a.length <= b.length ? a : b;
  const long = a.length <= b.length ? b : a;
  // A single edit cannot change both ends of a word of two letters or more.
  if (
    max === 1 &&
    short.length >= 2 &&
    short[0] !== long[0] &&
    short[short.length - 1] !== long[long.length - 1]
  ) {
    return false;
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
    if (rowMin > max) return false;
  }
  return (editRow[long.length] ?? max + 1) <= max;
}

function typoTokenMatches(
  nameTokens: readonly string[],
  queryTokens: readonly QueryToken[],
): boolean {
  for (const queryToken of queryTokens) {
    const text = queryToken.text;
    const matched = nameTokens.some((nameToken) => {
      if (tokenMatches(nameToken, queryToken)) return true;
      if (text.length < MIN_TYPO_LENGTH || nameToken.length < MIN_TYPO_LENGTH) return false;
      return withinEditDistance(nameToken, text, text.length >= TWO_EDIT_LENGTH ? 2 : 1);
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

/**
 * Filter by query, collection and that collection's facets, then order: best
 * match rank, then `tieOrder`, then spell level (the chosen class's own when
 * there is one), then name. Without a query every rank is 0,
 * which reduces this to the plain browse ordering the empty-query view wants.
 */
export function searchIndex(
  entries: readonly IndexEntry[],
  filter: SearchFilter,
  limit: number,
): SearchResult {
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

  const matches: { entry: IndexEntry; rank: number; level: number }[] = [];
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
    const level =
      filter.collection === "spells" ? spellSortLevel(entry, filter.facets.spells) : entry.level;
    matches.push({ entry, rank, level });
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
      const level =
        filter.collection === "spells" ? spellSortLevel(entry, filter.facets.spells) : entry.level;
      matches.push({ entry, rank: RANK.typo, level });
    }
  }

  matches.sort(
    (a, b) =>
      a.rank - b.rank ||
      tieOrder(a.entry) - tieOrder(b.entry) ||
      a.level - b.level ||
      a.entry.name.localeCompare(b.entry.name),
  );

  return { entries: matches.slice(0, limit).map((m) => m.entry), total: matches.length };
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

/** Every class-option kind some page carries, by plural label, with its page count. */
export function optionKindCounts(
  entries: readonly IndexEntry[],
): { label: string; plural: string; count: number }[] {
  const counts = new Map<string, number>();
  for (const entry of entries) {
    if (entry.collection !== "class-options" || entry.anchor !== undefined) continue;
    const kind = optionFacetKind(entry.facet);
    counts.set(kind, (counts.get(kind) ?? 0) + 1);
  }
  return Object.values(KIND_INFO)
    .flatMap(({ label, plural }) => {
      const count = counts.get(label);
      return count === undefined ? [] : [{ label, plural, count }];
    })
    .sort((a, b) => a.plural.localeCompare(b.plural));
}
