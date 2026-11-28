/**
 * Adapt each vendored class-option catalog into the uniform `OptionDraft` the
 * class-options builder takes. One row per catalog in `CATALOGS`; adding a
 * catalog is adding a row (and a kind in `src/shared/classOptions.ts`).
 */
import type { ClassFeatureGrant, SourceRef } from "@pf1/schema";

import type { ClassOptionKind, OptionDraft } from "../src/shared/classOptions.js";

/** The union of the fields any catalog carries; each catalog fills its own subset. */
interface CatalogDoc {
  id: string;
  name: string;
  description?: string;
  sources?: SourceRef[];
  features?: ClassFeatureGrant[];
  nameSuffix?: string;
  category?: string;
  tier?: string;
  tag?: string;
  kind?: string;
  parentDomainTags?: string[];
  parentTag?: string;
  parentBloodlineId?: string;
  infusionKind?: string;
  elements?: string[];
  level?: number;
  burn?: number;
}

type Shape = Pick<OptionDraft, "qualifiers" | "details">;

/** `(Ex, Su)` -> `Ex, Su`. */
const suffix = (doc: CatalogDoc) => doc.nameSuffix?.replace(/^\(|\)$/g, "");

/** Talent catalogs: grouping category (Foundry prefixes some rogue ones `R_`/`UR_`), then ability type. */
const talent = (doc: CatalogDoc): Shape => ({
  qualifiers: [doc.category?.replace(/^U?R_/, ""), suffix(doc)].filter((q) => q !== undefined),
  details: [],
});

const WILD_TALENT_TYPE: Record<string, string> = {
  simpleBlast: "simple blast",
  compositeBlast: "composite blast",
  defense: "defense",
  utility: "utility",
};

export const CATALOGS: [ClassOptionKind, string, ((doc: CatalogDoc) => Shape)?][] = [
  ["cleric-domain", "domains.json"],
  ["cleric-subdomain", "subdomains.json"],
  ["druid-domain", "druid-domains.json", (doc) => ({ qualifiers: [doc.kind!], details: [] })],
  ["inquisition", "inquisitions.json"],
  ["blessing", "blessings.json"],
  ["arcane-school", "wizard-schools.json"],
  ["focused-school", "focused-schools.json"],
  ["sorcerer-bloodline", "sorcerer-bloodlines.json"],
  ["bloodline-mutation", "sorcerer-bloodline-mutations.json"],
  ["bloodrager-bloodline", "bloodrager-bloodlines.json"],
  ["oracle-mystery", "oracle-mysteries.json"],
  ["oracle-curse", "oracle-curses.json"],
  ["witch-patron", "witch-patrons.json", talent],
  ["shaman-spirit", "shaman-spirits.json"],
  ["medium-spirit", "medium-spirits.json"],
  ["psychic-discipline", "psychic-disciplines.json"],
  ["cavalier-order", "cavalier-orders.json"],
  ["eidolon-subtype", "eidolon-subtypes.json"],
  ["occultist-implement", "occultist-implements.json"],
  ["shifter-aspect", "shifter-aspects.json"],
  ["alchemist-discovery", "alchemist-discoveries.json", talent],
  ["arcanist-exploit", "arcanist-exploits.json", talent],
  [
    "witch-hex",
    "hexes.json",
    (doc) => ({
      qualifiers: [doc.tier === "hex" ? undefined : doc.tier, suffix(doc)].filter(
        (q) => q !== undefined,
      ),
      details: [],
    }),
  ],
  ["shaman-hex", "shaman-hexes.json", talent],
  ["investigator-talent", "investigator-talents.json", talent],
  [
    "wild-talent",
    "kinetic-wild-talents.json",
    (doc) => ({
      qualifiers: [
        doc.kind === "infusion"
          ? `${doc.infusionKind ?? ""} infusion`.trim()
          : WILD_TALENT_TYPE[doc.kind!],
        suffix(doc),
      ].filter((q) => q !== undefined),
      details: [
        {
          label: "Element",
          value: (doc.elements ?? []).map((e) => e[0]!.toUpperCase() + e.slice(1)).join(", "),
        },
        ...(doc.level === undefined ? [] : [{ label: "Level", value: String(doc.level) }]),
        { label: "Burn", value: String(doc.burn ?? 0) },
      ],
    }),
  ],
  ["magus-arcana", "magus-arcana.json", talent],
  ["bold-stare", "mesmerist-bold-stares.json", talent],
  [
    "mesmerist-trick",
    "mesmerist-tricks.json",
    (doc) => ({ qualifiers: doc.tier === "masterful" ? ["masterful"] : [], details: [] }),
  ],
  ["ki-power", "monk-ki-powers.json", talent],
  ["style-strike", "monk-style-strikes.json", talent],
  ["ninja-trick", "ninja-tricks.json", talent],
  [
    "phrenic-amplification",
    "phrenic-amplifications.json",
    (doc) => ({ qualifiers: [doc.tier, suffix(doc)].filter((q) => q !== undefined), details: [] }),
  ],
  ["rage-power", "rage-powers.json", talent],
  ["rogue-talent", "rogue-talents.json", talent],
  ["slayer-talent", "slayer-talents.json", talent],
  ["social-talent", "vigilante-social-talents.json", talent],
  ["vigilante-talent", "vigilante-talents.json", talent],
];

export function classOptionDrafts(
  readCollection: (file: string) => Record<string, CatalogDoc>,
): OptionDraft[] {
  const drafts: OptionDraft[] = [];
  const byKind = new Map<ClassOptionKind, { doc: CatalogDoc; draft: OptionDraft }[]>();
  for (const [kind, file, shape] of CATALOGS) {
    const rows = Object.values(readCollection(file)).map((doc) => {
      const draft: OptionDraft = {
        kind,
        name: doc.name,
        description: doc.description ?? "",
        features: doc.features ?? [],
        parents: [],
        ...(shape ? shape(doc) : { qualifiers: [], details: [] }),
        ...(doc.sources ? { sources: doc.sources } : {}),
      };
      drafts.push(draft);
      return { doc, draft };
    });
    byKind.set(kind, rows);
  }

  /** Point each variant at the option(s) it modifies; throws on a dangling link. */
  const link = (
    child: ClassOptionKind,
    parent: ClassOptionKind,
    keyOf: (doc: CatalogDoc) => string | undefined,
    parentKeys: (doc: CatalogDoc) => string[],
  ) => {
    const parents = new Map<string, OptionDraft>();
    for (const { doc, draft } of byKind.get(parent) ?? []) {
      const key = keyOf(doc);
      if (key !== undefined) parents.set(key, draft);
    }
    for (const { doc, draft } of byKind.get(child) ?? []) {
      draft.parents = parentKeys(doc).map((key) => {
        const found = parents.get(key);
        if (!found) throw new Error(`[classOptions] ${doc.name}: no ${parent} "${key}"`);
        return found;
      });
    }
  };
  link(
    "cleric-subdomain",
    "cleric-domain",
    (d) => d.tag,
    (d) => d.parentDomainTags ?? [],
  );
  link(
    "focused-school",
    "arcane-school",
    (d) => d.tag,
    (d) => (d.parentTag ? [d.parentTag] : []),
  );
  link(
    "bloodline-mutation",
    "sorcerer-bloodline",
    (d) => d.id,
    (d) => (d.parentBloodlineId ? [d.parentBloodlineId] : []),
  );
  return drafts;
}
