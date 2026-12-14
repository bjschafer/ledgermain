/**
 * The sheet's links into the Reference site, held to the real thing: the
 * Reference index is generated from the same vendored data, so every target
 * the link builders produce over that data has to be a page the index lists,
 * and the Reference router has to read each URL back into the same page.
 */

import { afterAll, beforeAll, describe, expect, it } from "bun:test";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { CONDITION_IDS } from "@pf1/engine";
import { loadRefData } from "@pf1/data-pipeline";
import type { RefData, RuleEntry } from "@pf1/schema";

import { parseHash } from "../../reference/src/hooks/useHashRoute.js";
import { optionFacetKind } from "../../reference/src/shared/classOptions.js";
import {
  decodeIndex,
  type EncodedIndex,
  type RefIndex,
} from "../../reference/src/shared/indexCodec.js";
import { parseSearchQuery } from "../../reference/src/model/searchUrl.js";
import {
  armorReferenceHref,
  classFeatureReference,
  classOptionReference,
  conditionReferenceHref,
  entrySlug,
  featReferenceHref,
  itemReferenceHref,
  OPTION_CATALOGS,
  RULE_TARGETS,
  ruleReferenceHref,
  SKILL_RULE_PAGES,
  skillReferenceHref,
  spellListReferenceHref,
  spellReferenceHref,
  weaponReferenceHref,
  type OptionKind,
} from "../src/model/referenceLinks.js";
import { referenceHref } from "../src/model/referenceSite.js";
import { summonHelperHref } from "../src/model/summonLink.js";

const ref = loadRefData();
const referenceDir = join(import.meta.dir, "../../reference");
const dataDir = join(import.meta.dir, "../../../packages/data-pipeline/data");
const BASE = "https://ref.ledgermain.app/";

let index: RefIndex;
/** collection -> ids the index lists as entries (anchored section rows excluded). */
const ids = new Map<string, Set<string>>();

const outDir = mkdtempSync(join(tmpdir(), "lm-ref-index-"));

beforeAll(() => {
  execFileSync("bun", ["scripts/build-ref-index.ts"], {
    cwd: referenceDir,
    stdio: "ignore",
    env: { ...process.env, REF_INDEX_OUT_DIR: outDir },
  });
  const encoded = JSON.parse(readFileSync(join(outDir, "ref/index.json"), "utf8")) as EncodedIndex;
  index = decodeIndex(encoded);
  for (const row of index.entries) {
    if (row.anchor !== undefined) continue;
    if (!ids.has(row.collection)) ids.set(row.collection, new Set());
    ids.get(row.collection)!.add(row.id);
  }
});

afterAll(() => rmSync(outDir, { recursive: true, force: true }));

/** The route the Reference app reads out of a link's fragment. */
function route(href: string) {
  return parseHash(href.slice(href.indexOf("#")));
}

describe("base URL", () => {
  it("rides on the configured site, replacing any fragment it carries", () => {
    const saved = process.env.VITE_REFERENCE_URL;
    try {
      process.env.VITE_REFERENCE_URL = "http://localhost:5198";
      expect(referenceHref("#/spells/fireball")).toBe("http://localhost:5198#/spells/fireball");
      process.env.VITE_REFERENCE_URL = "http://localhost:5198/#/old";
      expect(referenceHref("#/spells/fireball")).toBe("http://localhost:5198/#/spells/fireball");
      expect(spellListReferenceHref(ref, "wizard", 3)).toBe(
        "http://localhost:5198/#/?c=spells&class=wizard&level=3",
      );
    } finally {
      if (saved === undefined) delete process.env.VITE_REFERENCE_URL;
      else process.env.VITE_REFERENCE_URL = saved;
    }
  });

  it("leaves the dedicated summon helper link in its own shape", () => {
    expect(summonHelperHref({ list: "sm", level: 3 }, ["augment-summoning"], 7)).toBe(
      `${BASE}#/summon/sm/3?feats=augment-summoning&cl=7`,
    );
  });
});

describe("spell links", () => {
  const fireball = Object.values(ref.spells).find((s) => s.name === "Fireball")!;

  it("carry the caster level the sheet cast at", () => {
    const href = spellReferenceHref(ref, fireball.id, 12);
    expect(href).toBe(`${BASE}#/spells/fireball?cl=12`);
    expect(route(href!)).toMatchObject({
      kind: "detail",
      collection: "spells",
      id: "fireball",
      cl: 12,
    });
  });

  it("drop a caster level the Reference site would not accept", () => {
    expect(spellReferenceHref(ref, fireball.id, 0)).toBe(`${BASE}#/spells/fireball`);
    expect(spellReferenceHref(ref, fireball.id, 41)).toBe(`${BASE}#/spells/fireball`);
    expect(spellReferenceHref(ref, fireball.id, Number.NaN)).toBe(`${BASE}#/spells/fireball`);
    expect(spellReferenceHref(ref, fireball.id)).toBe(`${BASE}#/spells/fireball`);
    expect(spellReferenceHref(ref, fireball.id, 11.6)).toBe(`${BASE}#/spells/fireball?cl=12`);
  });

  it("name nothing for homebrew or unknown ids", () => {
    expect(spellReferenceHref(ref, "hb-1234", 5)).toBeNull();
    expect(spellReferenceHref(ref, "not-a-spell", 5)).toBeNull();
    expect(spellReferenceHref(ref, undefined, 5)).toBeNull();
  });

  it("every vendored spell, feat and gear entry lands on exactly the page the index lists", () => {
    const collections = [
      ["spells", ref.spells],
      ["feats", ref.feats],
      ["weapons", ref.weapons],
      ["armors", ref.armors],
      ["items", ref.items],
    ] as const;
    for (const [collection, entries] of collections) {
      const produced = new Set<string>();
      for (const id of Object.keys(entries)) {
        const slug = entrySlug(ref, collection, id);
        expect(slug, `${collection} ${entries[id]!.name}`).not.toBeNull();
        expect(ids.get(collection)!.has(slug!), `${collection}/${slug}`).toBe(true);
        produced.add(slug!);
      }
      // One page per entry and one entry per page: a collision handled differently
      // on either side would leave pages unreachable or two entries sharing one.
      expect(produced.size).toBe(Object.keys(entries).length);
      expect(produced).toEqual(ids.get(collection)!);
    }
  });

  it("separates entries that share a name with each one's first source", () => {
    // The pinned data has no clashing spell, feat or gear names today, so a
    // clash is staged: the generator appends every clashing entry's first
    // source id, so neither gets the bare name and neither depends on order.
    const staged = {
      ...ref,
      feats: {
        a1: {
          ...ref.feats[Object.keys(ref.feats)[0]!]!,
          id: "a1",
          name: "Twin Feat",
          sources: [{ id: "PZO1110" }],
        },
        a2: {
          ...ref.feats[Object.keys(ref.feats)[0]!]!,
          id: "a2",
          name: "Twin Feat",
          sources: [{ id: "PZO9999" }],
        },
        a3: {
          ...ref.feats[Object.keys(ref.feats)[0]!]!,
          id: "a3",
          name: "Lone Feat",
          sources: [{ id: "PZO1110" }],
        },
      },
    } as RefData;
    expect(entrySlug(staged, "feats", "a1")).toBe("twin-feat-pzo1110");
    expect(entrySlug(staged, "feats", "a2")).toBe("twin-feat-pzo9999");
    expect(entrySlug(staged, "feats", "a3")).toBe("lone-feat");
  });

  it("is not thrown off by a homebrew feat that shares a name with a real one", () => {
    const powerAttack = Object.values(ref.feats).find((f) => f.name === "Power Attack")!;
    const withHomebrew: RefData = {
      ...ref,
      feats: { ...ref.feats, "hb-x": { ...powerAttack, id: "hb-x" } },
    };
    expect(featReferenceHref(withHomebrew, powerAttack.id)).toBe(
      featReferenceHref(ref, powerAttack.id),
    );
    expect(featReferenceHref(withHomebrew, "hb-x")).toBeNull();
  });

  it("produces readable detail routes for feats and gear", () => {
    const sword = Object.values(ref.weapons).find((w) => w.name === "Longsword")!;
    const route1 = route(weaponReferenceHref(ref, sword.id)!);
    expect(route1).toMatchObject({ kind: "detail", collection: "weapons" });
    const mail = Object.values(ref.armors)[0]!;
    expect(route(armorReferenceHref(ref, mail.id)!)).toMatchObject({ collection: "armors" });
    const potion = Object.values(ref.items)[0]!;
    expect(route(itemReferenceHref(ref, potion.id)!)).toMatchObject({ collection: "items" });
    expect(weaponReferenceHref(ref, undefined)).toBeNull();
  });
});

describe("spell list links", () => {
  it("open the filtered browser the search page reads", () => {
    const href = spellListReferenceHref(ref, "wizard", 3)!;
    expect(href).toBe(`${BASE}#/?c=spells&class=wizard&level=3`);
    const search = route(href);
    expect(search.kind).toBe("search");
    const parsed = parseSearchQuery(href.slice(href.indexOf("?") + 1));
    expect(parsed.collection).toBe("spells");
    expect(parsed.facets.spells).toMatchObject({ class: "wizard", level: 3 });
    expect(spellListReferenceHref(ref, "wizard")).toBe(`${BASE}#/?c=spells&class=wizard`);
    expect(spellListReferenceHref(ref, "wizard", null)).toBe(`${BASE}#/?c=spells&class=wizard`);
  });

  it("refuse a tag the search page could not read", () => {
    expect(spellListReferenceHref(ref, "wiz ard")).toBeNull();
    expect(spellListReferenceHref(ref, "")).toBeNull();
    expect(spellListReferenceHref(ref, "a&b=c")).toBeNull();
  });

  it("only name classes the index lists, including variant tags", () => {
    let linked = 0;
    for (const tag of Object.keys(ref.spellLists)) {
      const href = spellListReferenceHref(ref, tag);
      // A class no spell lists would open the browser unfiltered.
      expect(href !== null, tag).toBe(index.classTags.includes(tag));
      if (href) linked++;
    }
    expect(linked).toBeGreaterThan(20);
    expect(index.classTags).toContain("summonerUnchained");
    expect(spellListReferenceHref(ref, "summonerUnchained", 2)).toBe(
      `${BASE}#/?c=spells&class=summonerUnchained&level=2`,
    );
    expect(spellListReferenceHref(ref, "prophetOfKalistrade")).toBeNull();
  });
});

describe("condition links", () => {
  it("every sheet condition is a Reference condition page", () => {
    for (const id of CONDITION_IDS) {
      expect(ids.get("conditions")!.has(id), id).toBe(true);
      expect(route(conditionReferenceHref(id)!)).toMatchObject({
        kind: "detail",
        collection: "conditions",
        id,
      });
    }
  });

  it("name nothing for an unknown condition", () => {
    expect(conditionReferenceHref("not-a-condition")).toBeNull();
    expect(conditionReferenceHref("constructor")).toBeNull();
  });
});

describe("rules links", () => {
  const rules = JSON.parse(readFileSync(join(dataDir, "rules.json"), "utf8")) as Record<
    string,
    RuleEntry
  >;

  it("every pinned target is a rules page with that heading", () => {
    for (const [topic, target] of Object.entries(RULE_TARGETS)) {
      const t = target as { page: string; section?: string };
      expect(ids.get("rules")!.has(t.page), `${topic} page ${t.page}`).toBe(true);
      if (t.section) {
        expect(
          rules[t.page]!.sections.some((s) => s.id === t.section),
          `${topic} section ${t.section}`,
        ).toBe(true);
      }
    }
  });

  it("carries the section as the route's ?s=", () => {
    const href = ruleReferenceHref("fortitude");
    expect(href).toBe(`${BASE}#/rules/saving-throws?s=fortitude`);
    expect(route(href)).toMatchObject({
      kind: "detail",
      collection: "rules",
      id: "saving-throws",
      section: "fortitude",
    });
    expect(route(ruleReferenceHref("armorClass"))).toMatchObject({ id: "armor-class" });
  });

  it("every skill the sheet knows lands on a rules page", () => {
    for (const [skill, page] of Object.entries(SKILL_RULE_PAGES)) {
      expect(ids.get("rules")!.has(page), `${skill} -> ${page}`).toBe(true);
    }
    expect(skillReferenceHref("ste")).toBe(`${BASE}#/rules/stealth`);
    expect(skillReferenceHref("blf")).toBe(`${BASE}#/rules/skill-descriptions-bluff`);
    expect(skillReferenceHref("prf.oratory")).toBe(`${BASE}#/rules/perform`);
    expect(skillReferenceHref("not-a-skill")).toBeNull();
    expect(skillReferenceHref("constructor")).toBeNull();
  });

  it("covers every base skill id the vendored classes list", () => {
    const wanted = new Set<string>();
    for (const cls of Object.values(ref.classes)) {
      for (const skill of cls.classSkills ?? []) wanted.add(skill);
    }
    for (const skill of wanted) expect(skillReferenceHref(skill), skill).not.toBeNull();
  });
});

describe("class option links", () => {
  /** Index page rows (no anchor) by id, with the kind label their facet leads with. */
  const pageKind = (slug: string): string | undefined => {
    const row = index.entries.find(
      (r) => r.collection === "class-options" && r.id === slug && r.anchor === undefined,
    );
    return row ? optionFacetKind(row.facet) : undefined;
  };

  it("every option the sheet can name is the page of that name and kind", () => {
    let linked = 0;
    for (const kind of Object.keys(OPTION_CATALOGS) as OptionKind[]) {
      const catalog = ref[OPTION_CATALOGS[kind].key] as Record<string, { name: string }>;
      for (const doc of Object.values(catalog)) {
        const target = classOptionReference(ref, [kind], doc.name);
        if (!target) continue;
        linked++;
        const parsed = route(target.href);
        expect(parsed.kind).toBe("detail");
        if (parsed.kind !== "detail") continue;
        expect(parsed.collection).toBe("class-options");
        expect(pageKind(parsed.id), `${kind}: ${doc.name}`).toBe(OPTION_CATALOGS[kind].label);
        const row = index.entries.find(
          (r) => r.collection === "class-options" && r.id === parsed.id && r.anchor === undefined,
        );
        expect(row!.name).toBe(target.name);
      }
    }
    expect(linked).toBeGreaterThan(500);
  });

  it("names a clashing option only when the kind settles which one", () => {
    // "Aberrant" is a sorcerer bloodline, a bloodrager bloodline and an eidolon subtype.
    const both = classOptionReference(
      ref,
      ["sorcerer-bloodline", "bloodrager-bloodline"],
      "Aberrant",
    );
    expect(both).toBeNull();
    const sorcerer = classOptionReference(ref, ["sorcerer-bloodline"], "Aberrant")!;
    const bloodrager = classOptionReference(ref, ["bloodrager-bloodline"], "Aberrant")!;
    expect(sorcerer.href).not.toBe(bloodrager.href);
    expect(route(sorcerer.href)).toMatchObject({ collection: "class-options" });
  });

  it("links a granted feature to the option it came from, never to a guess", () => {
    const hex = classFeatureReference(ref, {
      name: "Evil Eye",
      classTag: "witch",
      origin: { kind: "hex", label: "Hex" },
    });
    expect(hex?.name).toBe("Evil Eye");
    const shaman = classFeatureReference(ref, {
      name: "Evil Eye",
      classTag: "shaman",
      origin: { kind: "hex", label: "Hex" },
    });
    expect(shaman?.href).toBe(`${BASE}#/class-options/evil-eye-shaman-hex`);
    expect(hex?.href).not.toBe(shaman?.href);
    expect(classFeatureReference(ref, { name: "Rage", origin: undefined })).toBeNull();
    expect(
      classFeatureReference(ref, {
        name: "Something Homebrew",
        origin: { kind: "custom", label: "Custom" },
      }),
    ).toBeNull();
    expect(
      classFeatureReference(ref, { name: "Not A Hex", origin: { kind: "hex", label: "Hex" } }),
    ).toBeNull();
    const power = classFeatureReference(ref, {
      name: "Strength Surge",
      classTag: "cleric",
      origin: { kind: "domain", label: "Strength Domain" },
    });
    expect(power?.name).toBe("Strength Domain");
    expect(route(power!.href)).toMatchObject({ collection: "class-options" });
  });
});
