import type { Spell } from "@pf1/schema";

/** A spell another one's text is written against, as its page quotes it. */
interface SpellBasis {
  /** URL id. */
  id: string;
  name: string;
  description: string;
}

/**
 * A spell as the shards carry it: `basedOn` arrives as the quoted text and
 * `seeAlso` as `related`, with names, since those spells usually live in other shards.
 */
export type SpellEntry = Omit<Spell, "basedOn" | "seeAlso"> & {
  bases?: SpellBasis[];
  related?: Omit<SpellBasis, "description">[];
};
