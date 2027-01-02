import type { Spell } from "@pf1/schema";

/**
 * Finds the spells another spell's text leans on. The source names them in
 * prose, never as links, in two kinds of sentence:
 *
 * - One that defines the spell as a whole ("This spell functions like lesser
 *   restoration, except that..."). The reader needs that text beside this
 *   one's: {@link Spell.basedOn}.
 * - One about a single use of the spell ("If used against an undead creature,
 *   heal instead acts like harm") or something it creates ("the servants
 *   function as unseen servant spells"): {@link Spell.seeAlso}.
 */

/** Openers that still leave the sentence about the whole spell. */
const LEAD =
  String.raw`(?:(?:otherwise|when cast|while in effect|in all other respects|designed to [^,.\n]+` +
  String.raw`|(?:except|aside from|other than) [^,.\n]*),? )?`;

const VERB =
  String.raw`(?: otherwise| also)? (?:functions?|works?|acts?|operates?|behaves?|is)` +
  String.raw`(?: (?:otherwise|exactly|just|much|similarly|identically|identical|similar))*` +
  String.raw` (?:as|like|to)(?: per)? (?:an? |the )?`;

/**
 * Any subject at all. The name is captured in a lookahead because one sentence
 * can hold a second reference ("functions like magic circle against evil,
 * except that it is similar to protection from law").
 */
const ANY_REFERENCE = new RegExp(
  String.raw`\b(?:functions?|works?|acts?|operates?|behaves?|is|are|affected|treated)` +
    String.raw`(?: (?:otherwise|exactly|just|much|instead|similarly|identically|identical|similar))*` +
    String.raw` (?:as|like|(?<=(?:similar|similarly|identical|identically) )to)(?: per)?` +
    String.raw` (?:an? |the )?(?=([^.\n;:(]{3,200}))`,
  "gi",
);

/** Longest spell name worth trying, in words. */
const MAX_NAME_WORDS = 8;

/**
 * Words that can follow a spell's name. Anything else makes the name part of
 * another noun: "a light catapult", "the scrying sensor".
 */
const AFTER_NAME = new Set(
  "spell spells and or but except save instead against as at for in on upon that to when with any depending".split(
    " ",
  ),
);

/** Names the source gets wrong, by {@link nameKey}. */
const MISPRINTS: Record<string, string> = {
  // Shapechange.
  "beast form iv": "Beast Shape IV",
};

type NameIndex = ReadonlyMap<string, string>;

function nameKey(text: string): string {
  return text
    .toLowerCase()
    .replace(/['’]/g, "")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

/** "Restoration, Lesser" -> ["Restoration", "Lesser"]; null without a one-word qualifier. */
function splitQualifier(name: string): [base: string, qualifier: string] | null {
  const m = /^(.+), (\w+)$/.exec(name);
  return m ? [m[1]!, m[2]!] : null;
}

/** Every spelling prose uses for a spell name: "create lesser demiplane" and "lesser create demiplane" alike. */
function buildNameIndex(spells: readonly Spell[]): NameIndex {
  const index = new Map<string, string>();
  const add = (name: string, id: string) => {
    const key = nameKey(name);
    if (!index.has(key)) index.set(key, id);
  };
  for (const spell of spells) add(spell.name, spell.id);
  for (const spell of spells) {
    const split = splitQualifier(spell.name);
    if (!split) continue;
    const [base, qualifier] = split;
    add(`${qualifier} ${base}`, spell.id);
    add(base.replace(" ", ` ${qualifier} `), spell.id);
  }
  for (const [misprint, name] of Object.entries(MISPRINTS)) {
    const id = index.get(nameKey(name));
    if (id) add(misprint, id);
  }
  return index;
}

function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/** Description text with block boundaries kept as newlines, so they end a sentence. */
function proseLines(html: string): string {
  return html
    .replace(/<\/?(?:p|br|li|ul|ol|h\d|div|table|tr|td|th)\b[^>]*>/gi, "\n")
    .replace(/<[^>]+>/g, "")
    .replace(/&nbsp;/g, " ")
    .replace(/[ \t]+/g, " ");
}

/** The longest spell name `words` opens with, and the index of the word after it. */
function nameAt(
  words: readonly string[],
  start: number,
  index: NameIndex,
): { id: string; end: number } | null {
  for (let end = Math.min(start + MAX_NAME_WORDS, words.length); end > start; end--) {
    const id = index.get(words.slice(start, end).join(" "));
    if (id) return { id, end };
  }
  // "the spell dimension door", but "spell immunity" is a name in itself.
  return words[start] === "spell" ? nameAt(words, start + 1, index) : null;
}

/** Spells this one's text defines it by as a whole. */
function directBasis(spell: Spell, prose: string, index: NameIndex): string[] {
  const split = splitQualifier(spell.name);
  const ownNames = split ? [`${split[1]} ${split[0]}`, split[0]] : [spell.name];
  const subject = `(?:this(?: spell| power| effect)?|it|the spell|${ownNames.map(escapeRegExp).join("|")})`;
  const sentence = new RegExp(
    String.raw`(?:^|[.!?:)\n])\s*${LEAD}${subject}${VERB}([^.\n;:(]{3,90})`,
    "gi",
  );
  const out = new Set<string>();
  for (const match of prose.matchAll(sentence)) {
    const name = nameAt(nameKey(match[1]!).split(" "), 0, index);
    if (name) out.add(name.id);
  }
  out.delete(spell.id);
  return [...out];
}

/** Every spell this one says anything functions as, lists included, in reading order. */
function allReferences(prose: string, index: NameIndex): Set<string> {
  const out = new Set<string>();
  for (const match of prose.matchAll(ANY_REFERENCE)) {
    const words: string[] = [];
    /** Indexes of the words a comma follows. */
    const commas = new Set<number>();
    for (const part of match[1]!.split(",")) {
      const key = nameKey(part);
      if (key) words.push(...key.split(" "));
      commas.add(words.length - 1);
    }
    let at = 0;
    for (;;) {
      const name = nameAt(words, at, index);
      if (!name) break;
      let next = name.end;
      const ended = next === words.length || commas.has(next - 1);
      if (!ended && !AFTER_NAME.has(words[next]!)) break;
      out.add(name.id);
      // Carry on only through a list: "alter self, giant form II, and plant shape III".
      if (!ended && !/^(?:and|or)$/.test(words[next]!)) break;
      while (next < words.length && /^(?:and|or|an?|the)$/.test(words[next]!)) next++;
      if (next >= words.length) break;
      at = next;
    }
  }
  return out;
}

/** Sets {@link Spell.basedOn} and {@link Spell.seeAlso} on every spell whose text names another that way. */
export function applySpellBasis(spells: readonly Spell[]): void {
  const index = buildNameIndex(spells);
  const prose = new Map(spells.map((spell) => [spell.id, proseLines(spell.description ?? "")]));
  const direct = new Map(
    spells.map((spell) => [spell.id, directBasis(spell, prose.get(spell.id)!, index)]),
  );
  for (const spell of spells) {
    const chain = new Set<string>();
    const follow = (id: string) => {
      for (const next of direct.get(id)!) {
        if (next === spell.id || chain.has(next)) continue;
        chain.add(next);
        follow(next);
      }
    };
    follow(spell.id);
    if (chain.size > 0) spell.basedOn = [...chain];

    const others = [...allReferences(prose.get(spell.id)!, index)].filter(
      (id) => id !== spell.id && !chain.has(id),
    );
    if (others.length > 0) spell.seeAlso = others;
  }
}
