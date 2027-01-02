export interface ChangelogEntry {
  /** `YYYY-MM-DD-slug`: the entry's own date, then a short name. Never rewrite a shipped id. */
  id: string;
  /** ISO date, `YYYY-MM-DD`. */
  date: string;
  title: string;
  note: string;
}

/** Newest first; `test/changelog.test.ts` enforces the id format, order, and house style. */
export const CHANGELOG: readonly ChangelogEntry[] = [
  {
    id: "2027-01-01-spell-see-also",
    date: "2027-01-01",
    title: "Links from Polymorph to the spells it uses",
    note: "Some spells borrow another for one use only: Polymorph acts as Beast Shape II, Elemental Body I or Alter Self, depending on the form. Their pages now have a See also line linking to each of those.",
  },
  {
    id: "2027-01-01-quoted-spells",
    date: "2027-01-01",
    title: "Spells that work like another spell show both",
    note: "When a spell says it functions like another, the other spell's text now follows on the same page and on the printed card. Restoration includes Lesser Restoration, and Beast Shape IV carries all three before it.",
  },
  {
    id: "2027-01-01-missing-daily-limits",
    date: "2027-01-01",
    title: "More class powers show their full daily limit",
    note: "Spirit of the Warrior, Dark Half, Rewind Time and others left out their daily limit, or the extra uses you gain with level. A few, such as Silencing Strike and Flicker, promised too many uses, so check yours.",
  },
  {
    id: "2027-01-01-daily-limits",
    date: "2027-01-01",
    title: "Daily limits in the right units",
    note: "About a hundred class powers now give their daily limit in the unit the rules use: minutes, hours or rounds. Some auras and other round-by-round powers wrongly said uses per day, so check yours if you have one.",
  },
  {
    id: "2027-01-01-combat-trick-labels",
    date: "2027-01-01",
    title: "Combat tricks say what they need",
    note: "The Combat Trick at the end of a feat is an extra for characters with the Combat Stamina feat, and its heading now says so. Without that feat, skip it: the rest of the feat works as written.",
  },
  {
    id: "2026-12-13-feat-and-class-option-filters",
    date: "2026-12-13",
    title: "Filter feats by their requirements",
    note: "Find feats that require Power Attack or an alternative, or fit a base attack or ability minimum, alongside type and name. Class options narrow to a class and the level recorded for them.",
  },
  {
    id: "2026-12-13-summon-compare",
    date: "2026-12-13",
    title: "Compare summons at a glance",
    note: "Each summon row shows HP, AC, movement, senses and a few key abilities, as base values before templates and feats. Filter the lists for flight, swimming, climbing, burrowing, grab, scent, darkvision, blindsight or tremorsense.",
  },
  {
    id: "2026-12-13-show-changes",
    date: "2026-12-13",
    title: "See what a template changed",
    note: "On an adjusted summon or bestiary monster, Show changes lists each value as base to adjusted, names the template, feat or condition behind it, and keeps anything still left to do by hand separate.",
  },
  {
    id: "2026-12-13-gear-search-filters",
    date: "2026-12-13",
    title: "Shop gear by price, slot and proficiency",
    note: "Filter Items by price, body slot and magic status, and Weapons and Armor by proficiency, category and budget. Set a minimum, a maximum, or both; an exact price is the same value twice. Missing prices are not free.",
  },
  {
    id: "2026-12-13-open-at-caster-level",
    date: "2026-12-13",
    title: "Spells open at your caster level",
    note: "A link from the character sheet lands on the spell with range, duration and damage worked out for your caster level. A link to a page that has moved now offers a search instead of a dead end.",
  },
  {
    id: "2026-12-13-summon-rounds",
    date: "2026-12-13",
    title: "Count down the rounds on a summon",
    note: "A summon shows how many rounds are left, from your caster level or a number you type. Tap Next round as the fight goes, or Back a round to undo a slip. Only Start new casting refills it.",
  },
  {
    id: "2026-12-13-monster-search-filters",
    date: "2026-12-13",
    title: "Find monsters by CR, type, size and terrain",
    note: "Ask for a CR 5 undead or everything from CR 1/3 to 2 in the forests. Set a minimum, a maximum, or both, then narrow by creature type, size and environment.",
  },
  {
    id: "2026-12-13-summon-reveal",
    date: "2026-12-13",
    title: "Summons jump to your creature",
    note: "Pick a creature and the page scrolls to its statblock, with feats and template folded into a short summary you can edit. Change creature takes you back to the list, right where you were.",
  },
  {
    id: "2026-12-13-related-rules",
    date: "2026-12-13",
    title: "Related rules on the page you opened",
    note: "Grappled, Prone, Unconscious, Haste, Invisibility and Power Attack end with the rules players reach for next: escaping a grapple, standing from prone, countering haste, or stabilizing a dying character. Each link opens the exact passage.",
  },
  {
    id: "2026-12-13-spell-search-filters",
    date: "2026-12-13",
    title: "Find spells by school, casting time and save",
    note: "Look for a standard action that targets Will or a conjuration you can cast in rounds. These spell filters work alongside name, class and level. Open a spell to read what its save actually does.",
  },
  {
    id: "2026-12-13-feat-tree",
    date: "2026-12-13",
    title: "Explore feat trees",
    note: "Open Explore feat tree on a feat page to follow what it needs and what it leads to. Expand branches in place, see which feats are alternatives, or open any feat to read its full rules.",
  },
  {
    id: "2026-12-13-collections",
    date: "2026-12-13",
    title: "Collections for a session",
    note: "Gather monsters, spells and rules into named collections under Saved, in the order you'll run them. A backup file moves your saved pages and collections to another device, merging with what's already there.",
  },
  {
    id: "2026-12-13-print-cards",
    date: "2026-12-13",
    title: "Print cards",
    note: "Print one entry or a whole saved collection, in order, on half letter, A6, index card, Letter or A4 paper. Monster cards include marked conditions without showing live HP or damage taken.",
  },
  {
    id: "2026-12-13-feat-chains",
    date: "2026-12-13",
    title: "Feat chains",
    note: "Feat pages group requirements under Prerequisites, including character level, caster type and class levels, and list the feats that need the one you're reading.",
  },
  {
    id: "2026-12-13-saved",
    date: "2026-12-13",
    title: "Saved pages and recent lookups",
    note: "Save any page or summon setup with its Save button, find it again under Saved or on the front page, and see what you looked up recently. Clearing recents leaves your saved pages alone, and everything stays on this device.",
  },
  {
    id: "2026-12-13-summon-back-to-spell",
    date: "2026-12-13",
    title: "Back to the spell from the summon helper",
    note: "Open the summon helper from a Summon Monster or Summon Nature's Ally page and its back link returns to that spell, through feat changes and creature picks. A helper link opened on its own still backs out to Summons.",
  },
  {
    id: "2026-12-12-empty-results",
    date: "2026-12-12",
    title: "A way out of no results",
    note: "When a search finds nothing, Reference says which filter or collection got in the way and offers a one-tap way to widen it, plus a spelling suggestion when a name is close.",
  },
  {
    id: "2026-12-12-spoken-names",
    date: "2026-12-12",
    title: "Search the way you say it",
    note: "Search finds spells by their spoken names (lesser restoration, mass cure light wounds, summon monster 3), table shorthand like CLW, AoO and DR, and small misspellings such as magic missle.",
  },
  {
    id: "2026-12-12-phone-search-room",
    date: "2026-12-12",
    title: "More room for results on a phone",
    note: "Once you type or pick a collection on a phone, the collection grid shrinks to a picker and filters fold into a Filters menu, with whatever is active always shown above the results.",
  },
  {
    id: "2026-12-12-shareable-searches",
    date: "2026-12-12",
    title: "Shareable searches",
    note: "Searches live in the address bar, so a filtered search can be copied, reloaded or shared, and Back returns you to the exact result you opened instead of the top of the list.",
  },
  {
    id: "2026-12-12-summon-from-spell",
    date: "2026-12-12",
    title: "Summon helper from the spell",
    note: "Summon Monster and Summon Nature's Ally pages link straight to their level's summon helper, carrying the caster level you set and your remembered feats.",
  },
  {
    id: "2026-12-12-caster-level-editing",
    date: "2026-12-12",
    title: "Caster level editing",
    note: "Clearing the caster level box and typing a new number works as expected: range, duration and damage update once the number is valid, and the level settles when you leave the box or press Enter.",
  },
  {
    id: "2026-12-12-smite-charisma",
    date: "2026-12-12",
    title: "Smite and low Charisma",
    note: "A celestial or fiendish creature's smite adds only a Charisma bonus to attacks, so a creature with low Charisma no longer shows a smite penalty.",
  },
  {
    id: "2026-12-12-spell-class-levels",
    date: "2026-12-12",
    title: "Spells by class level",
    note: "Pick a class in spell search to filter and sort by that class's own spell level, so Haste shows up at summoner 2 and wizard 3.",
  },
  {
    id: "2026-11-28-class-options",
    date: "2026-11-28",
    title: "Class options",
    note: "Look up domains, bloodlines, mysteries, hexes, rage powers, and more. Choose Class Options to browse by kind, or search for a named power to jump straight to its text.",
  },
  {
    id: "2026-11-28-feat-types",
    date: "2026-11-28",
    title: "Feat types",
    note: "Choose Feats, then narrow the list to Combat, Teamwork, Style, Metamagic, and other feat types.",
  },
  {
    id: "2026-11-28-more-search-results",
    date: "2026-11-28",
    title: "More search results",
    note: "Use Show more to keep browsing past the first 50 results. The longer list stays in place when you open a result and come back.",
  },
  {
    id: "2026-11-26-readable-links",
    date: "2026-11-26",
    title: "Readable links",
    note: "Rules, spells, feats, and gear have URLs based on their names. If an older bookmark no longer opens, find the entry again in Search.",
  },
  {
    id: "2026-11-26-spell-class-names",
    date: "2026-11-26",
    title: "Spell class names",
    note: "Spell entries show the full class names next to their spell levels, including unchained classes.",
  },
  {
    id: "2026-11-23-game-rules",
    date: "2026-11-23",
    title: "Game rules",
    note: "Browse chapters from Rules or the Search home page. Searching for a topic like “Use a Scroll” can take you straight to the relevant paragraph.",
  },
  {
    id: "2026-11-23-easier-search-navigation",
    date: "2026-11-23",
    title: "Easier search navigation",
    note: "Press Enter in the search box to focus the first result. Your query and filters are still there when you return from an entry.",
  },
  {
    id: "2026-11-23-feedback",
    date: "2026-11-23",
    title: "Feedback",
    note: "Use Send feedback in the footer to report a problem or suggest a lookup improvement without leaving Reference.",
  },
];

const MONTH_NAMES = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
];

/**
 * `2026-07-24` -> `July 24, 2026`. Built from the string parts: `Date` parses an
 * ISO date as midnight UTC and would show the previous day west of UTC.
 */
export function formatEntryDate(iso: string): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  const name = match ? MONTH_NAMES[Number(match[2]) - 1] : undefined;
  return match && name ? `${name} ${Number(match[3])}, ${match[1]}` : iso;
}

export interface ChangelogDay {
  date: string;
  entries: ChangelogEntry[];
}

/** Consecutive entries sharing a date, in list order. */
export function groupByDate(entries: readonly ChangelogEntry[]): ChangelogDay[] {
  const days: ChangelogDay[] = [];
  for (const entry of entries) {
    const last = days[days.length - 1];
    if (last?.date === entry.date) last.entries.push(entry);
    else days.push({ date: entry.date, entries: [entry] });
  }
  return days;
}
