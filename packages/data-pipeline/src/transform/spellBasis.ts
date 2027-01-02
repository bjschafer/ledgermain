import type { Spell } from "@pf1/schema";

/**
 * Finds the spells another spell's text is written against ("This spell
 * functions like lesser restoration, except that..."), whose own text a reader
 * needs beside it. The source names them in prose, never as links.
 *
 * Only a sentence that defines the spell as a whole counts. A conditional one
 * ("If used on an undead creature, harm acts like heal") covers one use of the
 * spell, and a sentence about something it creates ("the servants function as
 * unseen servant spells") covers a part of it.
 */

/** Openers that still leave the sentence about the whole spell. */
const LEAD =
  String.raw`(?:(?:otherwise|when cast|while in effect|in all other respects|designed to [^,.\n]+` +
  String.raw`|(?:except|aside from|other than) [^,.\n]*),? )?`;

const VERB =
  String.raw`(?: otherwise| also)? (?:functions?|works?|acts?|operates?|behaves?|is)` +
  String.raw`(?: (?:otherwise|exactly|just|much|similarly|identically|identical|similar))*` +
  String.raw` (?:as|like|to)(?: per)? (?:an? |the )?`;

/** Longest spell name worth trying, in words. */
const MAX_NAME_WORDS = 8;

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
function buildNameIndex(spells: readonly Spell[]): Map<string, string> {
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

function directBasis(spell: Spell, index: ReadonlyMap<string, string>): string[] {
  const split = splitQualifier(spell.name);
  const ownNames = split ? [`${split[1]} ${split[0]}`, split[0]] : [spell.name];
  const subject = `(?:this(?: spell| power| effect)?|it|the spell|${ownNames.map(escapeRegExp).join("|")})`;
  const sentence = new RegExp(
    String.raw`(?:^|[.!?:)\n])\s*${LEAD}${subject}${VERB}([^.\n;:(]{3,90})`,
    "gi",
  );
  const out: string[] = [];
  for (const match of proseLines(spell.description ?? "").matchAll(sentence)) {
    const words = nameKey(match[1]!).split(" ");
    // "the spell dimension door", but "spell immunity" is a name in itself.
    const id =
      longestName(words, index) ?? (words[0] === "spell" && longestName(words.slice(1), index));
    if (id && id !== spell.id && !out.includes(id)) out.push(id);
  }
  return out;
}

function longestName(words: string[], index: ReadonlyMap<string, string>): string | undefined {
  for (let n = Math.min(MAX_NAME_WORDS, words.length); n > 0; n--) {
    const id = index.get(words.slice(0, n).join(" "));
    if (id) return id;
  }
  return undefined;
}

/** Sets {@link Spell.basedOn} on every spell whose text defines it by another's. */
export function applySpellBasis(spells: readonly Spell[]): void {
  const index = buildNameIndex(spells);
  const direct = new Map(spells.map((spell) => [spell.id, directBasis(spell, index)]));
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
  }
}
