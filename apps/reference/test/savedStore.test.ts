import { describe, expect, it } from "bun:test";

import { parseHash } from "../src/hooks/useHashRoute.js";
import {
  clearRecents,
  decodeSaved,
  EMPTY_SAVED,
  encodeSaved,
  FAVORITES_LIMIT,
  isSaved,
  readSaved,
  RECENTS_LIMIT,
  recordRecent,
  refHref,
  refKey,
  refLabel,
  removeFavorite,
  removeRecent,
  resolveSavedRef,
  savedEntryRef,
  savedSummonRef,
  SAVED_BYTES_LIMIT,
  SAVED_CORRUPT_KEY,
  SAVED_STORAGE_KEY,
  setFavorite,
  totalRefs,
  writeSaved,
  type SavedData,
  type SavedEntryRef,
  type SavedStorage,
  type SavedSummonRef,
} from "../src/model/savedStore.js";
import type { SummonRouteParams } from "../src/hooks/useHashRoute.js";
import type { CollectionId } from "../src/shared/collections.js";
import type { RefIndex } from "../src/shared/indexCodec.js";

function entry(collection: CollectionId, id: string, section?: string): SavedEntryRef {
  return { kind: "entry", collection, id, ...(section === undefined ? {} : { section }) };
}

function summon(
  params: Partial<SummonRouteParams> = {},
  label = "Summon Monster III",
): SavedSummonRef {
  return {
    kind: "summon",
    spell: "sm",
    level: 3,
    params: { feats: [], evo: [], ...params },
    label,
  };
}

function fakeStorage(initial: Record<string, string> = {}): {
  storage: SavedStorage;
  map: Map<string, string>;
} {
  const map = new Map(Object.entries(initial));
  return {
    map,
    storage: {
      getItem: (key) => map.get(key) ?? null,
      setItem: (key, value) => {
        map.set(key, value);
      },
      removeItem: (key) => {
        map.delete(key);
      },
    },
  };
}

const blocked: SavedStorage = {
  getItem() {
    throw new Error("blocked");
  },
  setItem() {
    throw new Error("blocked");
  },
  removeItem() {
    throw new Error("blocked");
  },
};

const index = {
  meta: { contentVersion: "test", dataVersion: "test", generatedAt: "test" },
  entries: [
    {
      id: "fireball",
      name: "Fireball",
      collection: "spells",
      facet: "sorcerer/wizard 3",
      level: 3,
    },
    { id: "shield", name: "Shield", collection: "spells", facet: "sorcerer/wizard 1", level: 1 },
    { id: "shield", name: "Shield", collection: "items", facet: "", level: -1 },
    {
      id: "use-magic-device",
      name: "Use Magic Device",
      collection: "rules",
      facet: "",
      level: -1,
    },
    {
      id: "use-magic-device",
      name: "Use a Scroll",
      collection: "rules",
      facet: "",
      level: -1,
      anchor: "use-a-scroll",
    },
  ],
  buckets: {},
  ladders: [],
  rulesRoot: "",
  rulesChapters: [],
  classNames: {},
  classTags: [],
} satisfies RefIndex;

describe("saved ref identity", () => {
  it("keys entries by canonical route, not by their save-time label", () => {
    const fireball = entry("spells", "fireball");
    expect(refKey({ ...fireball, label: "Fire Ball" })).toBe(refKey(fireball));
    expect(refKey(entry("spells", "shield"))).not.toBe(refKey(fireball));
    // The same display name in two collections is two different lookups.
    expect(refKey(entry("spells", "shield"))).not.toBe(refKey(entry("items", "shield")));
  });

  it("keeps sections apart from the page top", () => {
    expect(refKey(entry("rules", "use-magic-device", "use-a-scroll"))).not.toBe(
      refKey(entry("rules", "use-magic-device")),
    );
    expect(refKey(entry("rules", "use-magic-device", "use-a-scroll"))).not.toBe(
      refKey(entry("rules", "use-magic-device", "magic-devices")),
    );
  });

  it("normalizes summon configuration order and duplicates", () => {
    const a = summon({
      feats: ["augment-summoning", "superior-summoning"],
      evo: ["bite", "claws"],
    });
    const b = summon({
      feats: ["superior-summoning", "augment-summoning", "augment-summoning"],
      evo: ["claws", "bite"],
    });
    expect(refKey(b)).toBe(refKey(a));
    expect(refKey(summon({ template: "celestial" }))).not.toBe(refKey(a));
    expect(refKey(summon({ creature: "dog" }))).not.toBe(refKey(a));
    expect(refKey(summon({ cl: 7 }))).not.toBe(refKey(a));
    expect(refKey(summon({}, "Another label"))).toBe(refKey(summon()));
  });
});

describe("saved hrefs and labels", () => {
  it("builds the same routes the rest of the site links to", () => {
    expect(refHref(entry("spells", "fireball"))).toBe("#/spells/fireball");
    expect(refHref(entry("rules", "charge", "movement-during-a-charge"))).toBe(
      "#/rules/charge?s=movement-during-a-charge",
    );
    expect(refHref(entry("spells", "50%"))).toBe("#/spells/50%25");
  });

  it("round-trips a configured summon through the summon route", () => {
    const ref = savedSummonRef(
      "sna",
      4,
      { feats: ["augment-summoning"], template: "celestial", creature: "dog", cl: 8, evo: [] },
      "Summon Nature's Ally IV: Dog",
    );
    expect(parseHash(refHref(ref))).toMatchObject({
      kind: "summon",
      spell: "sna",
      level: 4,
      params: { feats: ["augment-summoning"], template: "celestial", creature: "dog", cl: 8 },
    });
  });

  it("keeps an empty summon query so feats do not seed from this device", () => {
    const bare = savedSummonRef("sm", 3, { feats: [], evo: [] }, "Summon Monster III");
    expect(refHref(bare)).toBe("#/summon/sm/3?feats=");
    expect(parseHash(refHref(bare))).toMatchObject({
      kind: "summon",
      spell: "sm",
      level: 3,
      params: { feats: [] },
    });
    expect(refHref(summon({ feats: ["augment-summoning"] }))).toBe(
      "#/summon/sm/3?feats=augment-summoning",
    );
    expect(refHref({ kind: "summon", params: { feats: [], evo: [] }, label: "Summon" })).toBe(
      "#/summon",
    );
  });

  it("falls back to the id or a route summary when a label is missing", () => {
    expect(refLabel(entry("spells", "fireball"))).toBe("fireball");
    expect(refLabel({ ...entry("spells", "fireball"), label: "Fireball" })).toBe("Fireball");
    expect(refLabel({ ...summon(), label: "" })).toBe("Summon Monster III");
    expect(refLabel({ kind: "summon", params: { feats: [], evo: [] }, label: "" })).toBe("Summon");
  });
});

describe("favorites and recents", () => {
  it("sets one favorite by key and reports saved state", () => {
    const fireball = entry("spells", "fireball");
    const added = setFavorite(EMPTY_SAVED, fireball, true);
    expect(added.result).toBe("added");
    expect(isSaved(added.data, { ...fireball, label: "Fire Ball" })).toBe(true);
    const removed = setFavorite(added.data, { ...fireball, label: "Fire Ball" }, false);
    expect(removed.result).toBe("removed");
    expect(removed.data.favorites).toHaveLength(0);
  });

  it("keeps a favorite another tab saved when a stale button saves it again", () => {
    const fireball = entry("spells", "fireball");
    const saved = setFavorite(EMPTY_SAVED, fireball, true).data;
    const again = setFavorite(saved, fireball, true);
    expect(again.result).toBe("unchanged");
    expect(again.data).toBe(saved);
    expect(setFavorite(EMPTY_SAVED, fireball, false).result).toBe("unchanged");
  });

  it("keeps recents newest first and deduplicated", () => {
    const fireball = entry("spells", "fireball");
    const shield = entry("spells", "shield");
    let data = recordRecent(EMPTY_SAVED, fireball);
    data = recordRecent(data, shield);
    data = recordRecent(data, fireball);
    expect(data.recents.map(refKey)).toEqual([refKey(fireball), refKey(shield)]);
  });

  it("evicts the oldest recents at the cap and never touches favorites", () => {
    const favorites = [entry("spells", "fireball"), entry("spells", "shield")];
    let data: SavedData = { ...EMPTY_SAVED, favorites };
    for (let i = 0; i < RECENTS_LIMIT + 5; i++) data = recordRecent(data, entry("rules", `r${i}`));
    expect(data.recents).toHaveLength(RECENTS_LIMIT);
    expect(data.recents[0]?.kind).toBe("entry");
    expect(refKey(data.recents[0]!)).toBe(refKey(entry("rules", `r${RECENTS_LIMIT + 4}`)));
    expect(data.recents.at(-1)).toBeDefined();
    expect(refKey(data.recents.at(-1)!)).toBe(refKey(entry("rules", "r5")));
    expect(data.favorites).toEqual(favorites);
  });

  it("refuses a favorite at the cap instead of evicting one", () => {
    const favorites = Array.from({ length: FAVORITES_LIMIT }, (_, i) => entry("rules", `r${i}`));
    const data: SavedData = { ...EMPTY_SAVED, favorites };
    const result = setFavorite(data, entry("rules", "one-more"), true);
    expect(result.result).toBe("full");
    expect(result.data.favorites).toHaveLength(FAVORITES_LIMIT);
    expect(isSaved(result.data, entry("rules", "one-more"))).toBe(false);
  });

  it("respects the total ref cap, dropping recents before favorites or collections", () => {
    const favorites = Array.from({ length: 400 }, (_, i) => entry("rules", `f${i}`));
    const collections = Array.from({ length: 8 }, (_, c) => ({
      id: `c${c}`,
      name: `Collection ${c}`,
      entries: Array.from({ length: 200 }, (_, i) => entry("feats", `c${c}-${i}`)),
      createdAt: 0,
    }));
    const data: SavedData = { ...EMPTY_SAVED, favorites, collections };
    expect(totalRefs(data)).toBe(2_000);
    expect(setFavorite(data, entry("rules", "one-more"), true).result).toBe("full");

    const oldRecent = entry("rules", "old-recent");
    const withRecent: SavedData = {
      ...data,
      favorites: favorites.slice(1),
      recents: [oldRecent],
    };
    expect(totalRefs(withRecent)).toBe(2_000);
    const after = recordRecent(withRecent, entry("rules", "new-recent"));
    expect(after.favorites).toBe(withRecent.favorites);
    expect(after.collections).toBe(collections);
    expect(after.recents.map(refKey)).toEqual([refKey(entry("rules", "new-recent"))]);
  });

  it("refuses a favorite that would push the JSON past the size cap", () => {
    const huge: SavedEntryRef = { ...entry("rules", "huge"), label: "a".repeat(SAVED_BYTES_LIMIT) };
    expect(setFavorite(EMPTY_SAVED, huge, true).result).toBe("full");
  });

  it("drops a recent that cannot fit without evicting favorites", () => {
    const favorites = Array.from({ length: 120 }, (_, i) => ({
      ...entry("rules", `heavy-${i}`),
      label: "x".repeat(9_000),
    }));
    const data: SavedData = { ...EMPTY_SAVED, favorites };
    expect(recordRecent(data, { ...entry("rules", "huge"), label: "y".repeat(200_000) })).toBe(
      data,
    );
  });

  it("removes one ref or all recents independently", () => {
    const fireball = entry("spells", "fireball");
    const shield = entry("spells", "shield");
    let data = setFavorite(EMPTY_SAVED, fireball, true).data;
    data = recordRecent(data, fireball);
    data = recordRecent(data, shield);
    expect(removeFavorite(data, refKey(fireball)).favorites).toHaveLength(0);
    expect(removeFavorite(data, refKey(fireball)).recents).toHaveLength(2);
    expect(removeRecent(data, refKey(fireball)).recents.map(refKey)).toEqual([refKey(shield)]);
    expect(removeRecent(data, refKey(fireball)).favorites).toHaveLength(1);
    expect(clearRecents(data).recents).toHaveLength(0);
    expect(clearRecents(data).favorites).toHaveLength(1);
  });
});

describe("storage decoding", () => {
  it("treats missing storage as empty and quarantines unreadable JSON", () => {
    expect(decodeSaved(null)).toEqual({ data: EMPTY_SAVED, corrupt: false });
    expect(decodeSaved("{not json")).toEqual({ data: EMPTY_SAVED, corrupt: true });
    expect(decodeSaved("[]")).toEqual({ data: EMPTY_SAVED, corrupt: true });
    expect(decodeSaved(JSON.stringify({ version: 2, favorites: [] }))).toEqual({
      data: EMPTY_SAVED,
      corrupt: true,
    });

    const { storage, map } = fakeStorage({ [SAVED_STORAGE_KEY]: "{not json" });
    expect(readSaved(storage)).toEqual(EMPTY_SAVED);
    expect(map.get(SAVED_CORRUPT_KEY)).toBe("{not json");
    expect(map.has(SAVED_STORAGE_KEY)).toBe(false);
  });

  it("drops bad refs, deduplicates keys and keeps every valid ref on read", () => {
    const raw = JSON.stringify({
      version: 1,
      favorites: [
        { kind: "entry", collection: "nope", id: "x" },
        { kind: "entry", collection: "spells", id: "" },
        { kind: "summon", level: 3, params: {} },
        { kind: "entry", collection: "spells", id: "fireball" },
        { kind: "entry", collection: "spells", id: "fireball", label: "Fire Ball" },
      ],
      recents: [
        { kind: "entry", collection: "rules", id: "r1" },
        { kind: "entry", collection: "rules", id: "r1", label: "again" },
        { kind: "entry", collection: "rules", id: "r2" },
      ],
      collections: [
        {
          id: "tonight",
          name: "Tonight",
          entries: [{ kind: "entry", collection: "spells", id: "fireball" }],
          createdAt: 1,
        },
        { id: "tonight", name: "Duplicate id", entries: [], createdAt: 2 },
        { id: "", name: "No id", entries: [], createdAt: 3 },
      ],
    });
    const decoded = decodeSaved(raw);
    expect(decoded.corrupt).toBe(false);
    expect(decoded.data.favorites.map(refKey)).toEqual([refKey(entry("spells", "fireball"))]);
    expect(decoded.data.recents.map(refKey)).toEqual([
      refKey(entry("rules", "r1")),
      refKey(entry("rules", "r2")),
    ]);
    expect(decoded.data.collections).toHaveLength(1);
    expect(decoded.data.collections[0]?.name).toBe("Tonight");
    expect(decoded.data.collections[0]?.entries.map(refKey)).toEqual([
      refKey(entry("spells", "fireball")),
    ]);
  });

  it("drops route fields that cannot be encoded instead of throwing", () => {
    const raw = JSON.stringify({
      version: 1,
      favorites: [
        { kind: "entry", collection: "spells", id: "\uD800" },
        { kind: "entry", collection: "spells", id: "fireball", section: "\uDC00" },
        { kind: "entry", collection: "spells", id: "shield" },
      ],
      recents: [],
      collections: [
        {
          id: "\uD800",
          name: "Broken",
          entries: [{ kind: "entry", collection: "spells", id: "fireball" }],
          createdAt: 1,
        },
        {
          id: "ok",
          name: "Ok",
          entries: [{ kind: "entry", collection: "spells", id: "\uD800" }],
          createdAt: 2,
        },
      ],
    });
    const decoded = decodeSaved(raw);
    expect(decoded.corrupt).toBe(false);
    expect(decoded.data.favorites.map(refKey)).toEqual([refKey(entry("spells", "shield"))]);
    expect(decoded.data.collections.map((collection) => collection.id)).toEqual(["ok"]);
    expect(decoded.data.collections[0]!.entries).toEqual([]);
  });

  it("trims recents from a record written under a larger cap", () => {
    const raw = JSON.stringify({
      version: 1,
      favorites: [],
      recents: Array.from({ length: RECENTS_LIMIT + 3 }, (_, i) => ({
        kind: "entry",
        collection: "rules",
        id: `r${i}`,
      })),
      collections: [],
    });
    expect(decodeSaved(raw).data.recents).toHaveLength(RECENTS_LIMIT);
  });

  it("round-trips a valid record and survives blocked storage", () => {
    const data = recordRecent(
      setFavorite(EMPTY_SAVED, entry("spells", "fireball"), true).data,
      summon(),
    );
    const { storage, map } = fakeStorage();
    expect(writeSaved(data, storage)).toBe(encodeSaved(data));
    expect(map.get(SAVED_STORAGE_KEY)).toBe(encodeSaved(data));
    expect(readSaved(storage)).toEqual(data);

    expect(readSaved(null)).toEqual(EMPTY_SAVED);
    expect(readSaved(blocked)).toEqual(EMPTY_SAVED);
    expect(writeSaved(data, null)).toBeNull();
    expect(writeSaved(data, blocked)).toBeNull();
  });

  it("reports a rejected write when the quota is exceeded", () => {
    const quota: SavedStorage = {
      getItem: () => null,
      setItem: () => {
        throw new Error("QuotaExceededError");
      },
      removeItem: () => undefined,
    };
    expect(writeSaved(EMPTY_SAVED, quota)).toBeNull();
  });
});

describe("resolving saved refs", () => {
  it("uses the current indexed name, so a rename still opens", () => {
    const resolved = resolveSavedRef(index, { ...entry("spells", "fireball"), label: "Fire Ball" });
    expect(resolved).toMatchObject({
      name: "Fireball",
      href: "#/spells/fireball",
      badge: "Spell",
      missing: false,
    });
  });

  it("keeps duplicate display names distinct by collection", () => {
    const spell = resolveSavedRef(index, entry("spells", "shield"));
    const item = resolveSavedRef(index, entry("items", "shield"));
    expect(spell.name).toBe("Shield");
    expect(item.name).toBe("Shield");
    expect(spell.href).not.toBe(item.href);
    expect(spell.badge).toBe("Spell");
    expect(item.badge).toBe("Item");
  });

  it("opens a saved section at its anchor and names the page beneath it", () => {
    const resolved = resolveSavedRef(index, entry("rules", "use-magic-device", "use-a-scroll"));
    expect(resolved).toMatchObject({
      name: "Use a Scroll",
      href: "#/rules/use-magic-device?s=use-a-scroll",
      context: "Use Magic Device",
      missing: false,
    });
  });

  it("keeps an unindexed section's anchor and names its page", () => {
    const resolved = resolveSavedRef(index, entry("rules", "use-magic-device", "gone"));
    expect(resolved).toMatchObject({
      name: "Use Magic Device",
      href: "#/rules/use-magic-device?s=gone",
      context: "Use Magic Device",
      missing: false,
    });
  });

  it("prefers the saved label for an unindexed section when one is present", () => {
    const resolved = resolveSavedRef(index, {
      ...entry("rules", "use-magic-device", "gone"),
      label: "Gone Section",
    });
    expect(resolved).toMatchObject({
      name: "Gone Section",
      href: "#/rules/use-magic-device?s=gone",
      context: "Use Magic Device",
      missing: false,
    });
  });

  it("offers a search instead of a dead link when the entry is missing", () => {
    const resolved = resolveSavedRef(index, {
      ...entry("spells", "old-fireball"),
      label: "Old Fire Ball",
    });
    expect(resolved.missing).toBe(true);
    expect(resolved.name).toBe("Old Fire Ball");
    expect(resolved.searchHref).toBeDefined();
    expect(parseHash(resolved.searchHref!)).toMatchObject({
      kind: "search",
      filter: { query: "Old Fire Ball" },
    });
  });

  it("links a summon ref without needing a loaded shard", () => {
    const resolved = resolveSavedRef(
      index,
      savedSummonRef("sm", 3, { feats: [], evo: [], creature: "dog" }, "Summon Monster III: Dog"),
    );
    expect(resolved).toMatchObject({
      name: "Summon Monster III: Dog",
      href: "#/summon/sm/3?creature=dog",
      badge: "Summon",
      missing: false,
    });
  });

  it("names the summon configuration that distinguishes two saves", () => {
    const resolved = resolveSavedRef(
      index,
      savedSummonRef(
        "sm",
        3,
        {
          feats: ["augment-summoning", "versatile-summon-nature-s-ally"],
          template: "celestial",
          cl: 8,
          evo: ["bite"],
        },
        "Summon Monster III: Dog",
      ),
    );
    expect(resolved.context).toBe(
      "CL 8 · Celestial Creature · Augment Summoning · Versatile Summon Nature's Ally · Bite",
    );
    expect(resolved.href).toContain("?feats=augment-summoning%2Cversatile-summon-nature-s-ally");
  });

  it("leaves an unconfigured summon without a second line", () => {
    const resolved = resolveSavedRef(
      index,
      savedSummonRef("sm", 3, { feats: [], evo: [] }, "Summon Monster III"),
    );
    expect(resolved.context).toBeUndefined();
  });

  it("labels a saved section with its indexed title at save time", () => {
    expect(
      savedEntryRef(index, "rules", "use-magic-device", "use-a-scroll", "Use Magic Device").label,
    ).toBe("Use a Scroll");
    expect(savedEntryRef(index, "spells", "fireball", undefined, "Fireball").label).toBe(
      "Fireball",
    );
  });
});
