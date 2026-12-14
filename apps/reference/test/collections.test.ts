import { describe, expect, it } from "bun:test";

import {
  BACKUP_FORMAT,
  COLLECTION_ENTRIES_LIMIT,
  COLLECTION_NAME_LIMIT,
  COLLECTIONS_LIMIT,
  createCollection,
  decodeSavedBackup,
  deleteCollection,
  encodeSavedBackup,
  FAVORITES_LIMIT,
  findCollection,
  mergeSaved,
  moveCollectionEntry,
  RECENTS_LIMIT,
  refKey,
  removeCollectionEntry,
  renameCollection,
  SAVED_BYTES_LIMIT,
  savedBytes,
  setCollectionEntry,
  totalRefs,
  TOTAL_REFS_LIMIT,
  EMPTY_SAVED,
  type SavedCollection,
  type SavedData,
  type SavedEntryRef,
  type SavedRef,
  type SavedSummonRef,
} from "../src/model/savedStore.js";

const fireball: SavedEntryRef = {
  kind: "entry",
  collection: "spells",
  id: "fireball",
  label: "Fireball",
};
const shield: SavedEntryRef = {
  kind: "entry",
  collection: "spells",
  id: "shield",
  label: "Shield",
};
const dog: SavedSummonRef = {
  kind: "summon",
  spell: "sm",
  level: 3,
  params: { feats: [], evo: [], creature: "dog" },
  label: "Summon Monster III: Dog",
};

function collection(
  id: string,
  name: string,
  entries: SavedRef[] = [],
  createdAt = 1,
): SavedCollection {
  return { id, name, entries, createdAt };
}

function saved(collections: SavedCollection[], extras: Partial<SavedData> = {}): SavedData {
  return { ...EMPTY_SAVED, collections, ...extras };
}

/** A record with exactly `room` bytes of headroom left under the size cap. */
function recordWithRoom(room: number): SavedData {
  const base = saved([collection("existing", "Existing")], {
    favorites: [{ ...fireball, label: "" }],
  });
  const label = "x".repeat(SAVED_BYTES_LIMIT - savedBytes(base) - room);
  return saved([collection("existing", "Existing")], {
    favorites: [{ ...fireball, label }],
  });
}

describe("creating collections", () => {
  it("adds a trimmed name and no entries", () => {
    const { data, result } = createCollection(EMPTY_SAVED, "tonight", "  Tonight  ", 42);
    expect(result).toBe("created");
    expect(data.collections).toEqual([
      { id: "tonight", name: "Tonight", entries: [], createdAt: 42 },
    ]);
  });

  it("rejects a blank name and one past the limit", () => {
    expect(createCollection(EMPTY_SAVED, "a", "   ", 1).result).toBe("invalid");
    expect(
      createCollection(EMPTY_SAVED, "a", "x".repeat(COLLECTION_NAME_LIMIT + 1), 1).result,
    ).toBe("invalid");
    expect(createCollection(EMPTY_SAVED, "a", "x".repeat(COLLECTION_NAME_LIMIT), 1).result).toBe(
      "created",
    );
  });

  it("refuses an id already in the record", () => {
    const existing = saved([collection("tonight", "Tonight")]);
    expect(createCollection(existing, "tonight", "Again", 2).result).toBe("duplicate");
  });

  it("stops at the collection cap", () => {
    const full = saved(
      Array.from({ length: COLLECTIONS_LIMIT }, (_, i) => collection(`c${i}`, `Collection ${i}`)),
    );
    const { data, result } = createCollection(full, "one-more", "One more", 1);
    expect(result).toBe("full");
    expect(data).toBe(full);
  });

  it("refuses a collection that would push the record past the size cap", () => {
    const data = recordWithRoom(20);
    const { data: next, result } = createCollection(data, "one-more", "One more", 1);
    expect(result).toBe("full");
    expect(next).toBe(data);
  });

  it("creates a collection and its first ref in one step", () => {
    const { data, result } = createCollection(EMPTY_SAVED, "tonight", "Tonight", 42, fireball);
    expect(result).toBe("created");
    expect(data.collections).toEqual([collection("tonight", "Tonight", [fireball], 42)]);
  });

  it("refuses the whole create when the first ref cannot fit", () => {
    const data = recordWithRoom(20);
    const { data: next, result } = createCollection(data, "one-more", "One more", 1, fireball);
    expect(result).toBe("full");
    expect(next).toBe(data);
  });

  it("refuses a first ref at the total ref cap", () => {
    const entries = Array.from({ length: COLLECTION_ENTRIES_LIMIT }, (_, i) => ({
      ...fireball,
      id: `spell-${i}`,
    }));
    const full = saved(
      Array.from({ length: 10 }, (_, i) =>
        collection(
          `c${i}`,
          `Collection ${i}`,
          entries.map((ref) => ({ ...ref, id: `${ref.id}-${i}` })),
        ),
      ),
    );
    expect(totalRefs(full)).toBe(TOTAL_REFS_LIMIT);
    const { data, result } = createCollection(full, "one-more", "One more", 1, dog);
    expect(result).toBe("full");
    expect(data).toBe(full);
  });
});

describe("renaming and deleting collections", () => {
  it("renames in place, leaving entries alone", () => {
    const data = saved([collection("tonight", "Tonight", [fireball])]);
    const renamed = renameCollection(data, "tonight", "  Tonight's session ");
    expect(renamed.result).toBe("renamed");
    expect(findCollection(renamed.data, "tonight")).toEqual({
      id: "tonight",
      name: "Tonight's session",
      entries: [fireball],
      createdAt: 1,
    });
  });

  it("reports a missing collection and a blank name", () => {
    const data = saved([collection("tonight", "Tonight")]);
    expect(renameCollection(data, "gone", "Name").result).toBe("missing");
    expect(renameCollection(data, "tonight", " ").result).toBe("invalid");
  });

  it("refuses a rename that would push the record past the size cap", () => {
    const data = recordWithRoom(20);
    expect(renameCollection(data, "existing", "Existing!").result).toBe("renamed");
    const { data: next, result } = renameCollection(
      data,
      "existing",
      "x".repeat(COLLECTION_NAME_LIMIT),
    );
    expect(result).toBe("full");
    expect(next).toBe(data);
  });

  it("deletes only the collection; favorites and recents stay", () => {
    const data = saved(
      [collection("tonight", "Tonight", [fireball]), collection("later", "Later")],
      {
        favorites: [fireball],
        recents: [shield],
      },
    );
    const next = deleteCollection(data, "tonight");
    expect(next.collections.map((entry) => entry.id)).toEqual(["later"]);
    expect(next.favorites).toEqual([fireball]);
    expect(next.recents).toEqual([shield]);
  });

  it("leaves the record untouched when the id is unknown", () => {
    const data = saved([collection("tonight", "Tonight")]);
    expect(deleteCollection(data, "gone")).toBe(data);
  });
});

describe("collection entries", () => {
  it("appends in the order added and takes the same lookup back out", () => {
    const data = saved([collection("tonight", "Tonight")]);
    const first = setCollectionEntry(data, "tonight", fireball, true);
    expect(first.result).toBe("added");
    const second = setCollectionEntry(first.data, "tonight", dog, true);
    expect(second.data.collections[0]!.entries).toEqual([fireball, dog]);

    const removed = setCollectionEntry(
      second.data,
      "tonight",
      { ...fireball, label: "Fire Ball" },
      false,
    );
    expect(removed.result).toBe("removed");
    expect(removed.data.collections[0]!.entries).toEqual([dog]);
  });

  it("leaves a lookup another tab already added when a stale checkbox adds it again", () => {
    const data = saved([collection("tonight", "Tonight", [fireball])]);
    const again = setCollectionEntry(data, "tonight", fireball, true);
    expect(again.result).toBe("unchanged");
    expect(again.data).toBe(data);
    expect(
      setCollectionEntry(saved([collection("tonight", "Tonight")]), "tonight", dog, false),
    ).toMatchObject({ result: "unchanged" });
  });

  it("allows one ref in several collections", () => {
    let data = saved([collection("tonight", "Tonight"), collection("later", "Later")]);
    data = setCollectionEntry(data, "tonight", fireball, true).data;
    data = setCollectionEntry(data, "later", fireball, true).data;
    expect(data.collections[0]!.entries).toEqual([fireball]);
    expect(data.collections[1]!.entries).toEqual([fireball]);
  });

  it("reports a missing collection", () => {
    const data = saved([collection("tonight", "Tonight")]);
    expect(setCollectionEntry(data, "gone", fireball, true).result).toBe("missing");
  });

  it("refuses a collection past its entry cap", () => {
    const full = saved([
      collection(
        "tonight",
        "Tonight",
        Array.from({ length: COLLECTION_ENTRIES_LIMIT }, (_, i) => ({
          ...fireball,
          id: `spell-${i}`,
        })),
      ),
    ]);
    const { data, result } = setCollectionEntry(full, "tonight", fireball, true);
    expect(result).toBe("full");
    expect(data).toBe(full);
  });

  it("refuses when the whole record is at the ref cap", () => {
    const entries = Array.from({ length: COLLECTION_ENTRIES_LIMIT }, (_, i) => ({
      ...fireball,
      id: `spell-${i}`,
    }));
    const collections = Array.from({ length: 11 }, (_, i) =>
      collection(
        `c${i}`,
        `Collection ${i}`,
        entries
          .slice(0, i === 0 ? COLLECTION_ENTRIES_LIMIT - 1 : COLLECTION_ENTRIES_LIMIT)
          .map((ref) => ({ ...ref, id: `${ref.id}-${i}` })),
      ),
    );
    const full = saved(collections);
    expect(
      full.collections.reduce((sum, item) => sum + item.entries.length, 0),
    ).toBeGreaterThanOrEqual(TOTAL_REFS_LIMIT);
    expect(setCollectionEntry(full, "c0", dog, true).result).toBe("lists-full");
  });

  it("removes one key from one collection only", () => {
    const data = saved([
      collection("tonight", "Tonight", [fireball, dog]),
      collection("later", "Later", [fireball]),
    ]);
    const next = removeCollectionEntry(data, "tonight", refKey(fireball));
    expect(next.collections[0]!.entries).toEqual([dog]);
    expect(next.collections[1]!.entries).toEqual([fireball]);
  });
});

describe("reordering collections", () => {
  it("moves one slot and reports the new position", () => {
    const data = saved([collection("tonight", "Tonight", [fireball, shield, dog])]);
    const moved = moveCollectionEntry(data, "tonight", refKey(shield), -1);
    expect(moved.moved).toBe(true);
    expect(moved.index).toBe(0);
    expect(moved.data.collections[0]!.entries).toEqual([shield, fireball, dog]);

    const back = moveCollectionEntry(moved.data, "tonight", refKey(shield), 1);
    expect(back.index).toBe(1);
    expect(back.data.collections[0]!.entries).toEqual([fireball, shield, dog]);
  });

  it("leaves the order alone at either end", () => {
    const data = saved([collection("tonight", "Tonight", [fireball, shield])]);
    const top = moveCollectionEntry(data, "tonight", refKey(fireball), -1);
    expect(top.moved).toBe(false);
    expect(top.data).toBe(data);
    const bottom = moveCollectionEntry(data, "tonight", refKey(shield), 1);
    expect(bottom.moved).toBe(false);
    expect(bottom.index).toBe(1);
  });

  it("ignores an unknown collection or key", () => {
    const data = saved([collection("tonight", "Tonight", [fireball])]);
    expect(moveCollectionEntry(data, "gone", refKey(fireball), 1)).toMatchObject({
      moved: false,
      index: -1,
    });
    expect(moveCollectionEntry(data, "tonight", "entry/spells/nope", 1)).toMatchObject({
      moved: false,
      index: -1,
    });
  });
});

describe("backup files", () => {
  const data = saved([collection("tonight", "Tonight", [fireball, dog])], {
    favorites: [fireball],
    recents: [shield],
  });

  it("writes the format, version and lists", () => {
    const parsed = JSON.parse(encodeSavedBackup(data, Date.UTC(2026, 11, 13))) as Record<
      string,
      unknown
    >;
    expect(parsed.format).toBe(BACKUP_FORMAT);
    expect(parsed.version).toBe(1);
    expect(parsed.exportedAt).toBe("2026-12-13T00:00:00.000Z");
    expect(parsed.favorites).toEqual([fireball]);
    expect(parsed.recents).toEqual([shield]);
    expect(parsed.collections).toEqual([collection("tonight", "Tonight", [fireball, dog])]);
  });

  it("round-trips through decode", () => {
    const decoded = decodeSavedBackup(encodeSavedBackup(data, 1));
    expect(decoded).toEqual({ ok: true, data });
  });

  it("rejects a file that is not a backup, with a message", () => {
    for (const raw of [
      "not json",
      "[]",
      JSON.stringify({ format: "something-else", version: 1 }),
      JSON.stringify({
        format: BACKUP_FORMAT,
        version: 2,
        favorites: [],
        recents: [],
        collections: [],
      }),
      JSON.stringify({ format: BACKUP_FORMAT, version: 1, favorites: [] }),
    ]) {
      const decoded = decodeSavedBackup(raw);
      expect(decoded.ok).toBe(false);
      if (!decoded.ok) expect(decoded.error.length).toBeGreaterThan(0);
    }
  });

  it("keeps the good refs and drops malformed ones", () => {
    const raw = JSON.stringify({
      format: BACKUP_FORMAT,
      version: 1,
      favorites: [fireball, { kind: "entry", collection: "not-a-collection", id: "x" }],
      recents: [],
      collections: [{ id: "tonight", name: "Tonight", entries: [dog, { kind: "nope" }] }],
    });
    const decoded = decodeSavedBackup(raw);
    expect(decoded.ok).toBe(true);
    if (decoded.ok) {
      expect(decoded.data.favorites).toEqual([fireball]);
      expect(decoded.data.collections[0]!.entries).toEqual([dog]);
    }
  });

  it("drops malformed route ids from a backup before the merge sees them", () => {
    const raw = JSON.stringify({
      format: BACKUP_FORMAT,
      version: 1,
      favorites: [
        { kind: "entry", collection: "spells", id: "\uD800" },
        { kind: "entry", collection: "spells", id: "fireball", section: "\uDC00" },
        fireball,
      ],
      recents: [],
      collections: [
        { id: "\uD800", name: "Broken", entries: [dog], createdAt: 1 },
        { id: "ok", name: "Ok", entries: [dog], createdAt: 2 },
      ],
    });
    const decoded = decodeSavedBackup(raw);
    expect(decoded.ok).toBe(true);
    if (!decoded.ok) throw new Error("expected a decoded backup");
    expect(decoded.data.favorites).toEqual([fireball]);
    expect(decoded.data.collections.map((item) => item.id)).toEqual(["ok"]);
    const { data } = mergeSaved(EMPTY_SAVED, decoded.data);
    expect(data.favorites).toEqual([fireball]);
    expect(data.collections.map((item) => item.id)).toEqual(["ok"]);
  });

  it("counts favorites and recents the import caps leave out", () => {
    const raw = JSON.stringify({
      format: BACKUP_FORMAT,
      version: 1,
      favorites: Array.from({ length: FAVORITES_LIMIT + 1 }, (_, i) => ({
        ...fireball,
        id: `f${i}`,
      })),
      recents: Array.from({ length: RECENTS_LIMIT + 1 }, (_, i) => ({
        ...shield,
        id: `r${i}`,
      })),
      collections: [],
    });
    const decoded = decodeSavedBackup(raw);
    expect(decoded.ok).toBe(true);
    if (!decoded.ok) throw new Error("expected a decoded backup");
    expect(decoded.data.favorites).toHaveLength(FAVORITES_LIMIT + 1);
    expect(decoded.data.recents).toHaveLength(RECENTS_LIMIT + 1);
    const { data, summary } = mergeSaved(EMPTY_SAVED, decoded.data);
    expect(data.favorites).toHaveLength(FAVORITES_LIMIT);
    expect(data.recents).toHaveLength(RECENTS_LIMIT);
    expect(summary).toMatchObject({
      favorites: FAVORITES_LIMIT,
      recents: RECENTS_LIMIT,
      skipped: 2,
    });
  });

  it("imports a backup into an empty record unchanged", () => {
    const decoded = decodeSavedBackup(encodeSavedBackup(data, 1));
    if (!decoded.ok) throw new Error("expected a decoded backup");
    const { data: merged, summary } = mergeSaved(EMPTY_SAVED, decoded.data);
    expect(merged).toEqual(data);
    expect(summary).toEqual({
      favorites: 1,
      recents: 1,
      collections: 1,
      entries: 2,
      skipped: 0,
      skippedCollections: 0,
    });
  });
});

describe("merging a backup", () => {
  it("dedupes favorites and recents by key, keeping the local order first", () => {
    const local = saved([], { favorites: [fireball], recents: [shield] });
    const incoming = saved([], {
      favorites: [{ ...fireball, label: "Fire Ball" }, shield],
      recents: [fireball, dog],
    });
    const { data, summary } = mergeSaved(local, incoming);
    expect(data.favorites).toEqual([fireball, shield]);
    expect(data.recents).toEqual([shield, fireball, dog]);
    expect(summary).toMatchObject({ favorites: 1, recents: 2, collections: 0 });
  });

  it("keeps both collections when ids collide, giving the incoming one a new id", () => {
    const local = saved([collection("tonight", "Tonight", [fireball])]);
    const incoming = saved([collection("tonight", "Tonight", [shield], 9)]);
    const { data, summary } = mergeSaved(local, incoming);
    expect(data.collections.map((item) => item.id)).toEqual(["tonight", "tonight-2"]);
    expect(data.collections[1]).toEqual({
      id: "tonight-2",
      name: "Tonight",
      entries: [shield],
      createdAt: 9,
    });
    expect(summary).toMatchObject({ collections: 1, entries: 1 });
  });

  it("keeps same-named collections apart when their ids differ", () => {
    const local = saved([collection("aaa", "Tonight", [fireball])]);
    const incoming = saved([collection("bbb", "Tonight", [shield])]);
    const { data } = mergeSaved(local, incoming);
    expect(data.collections.map((item) => [item.id, item.name])).toEqual([
      ["aaa", "Tonight"],
      ["bbb", "Tonight"],
    ]);
  });

  it("finds a free suffix after several collisions", () => {
    const local = saved([collection("tonight", "Tonight"), collection("tonight-2", "Tonight")]);
    const incoming = saved([collection("tonight", "Tonight", [fireball])]);
    const { data } = mergeSaved(local, incoming);
    expect(data.collections.at(-1)!.id).toBe("tonight-3");
  });

  it("stops favorites at their own cap", () => {
    const local = saved([], {
      favorites: Array.from({ length: 500 }, (_, i) => ({ ...fireball, id: `f${i}` })),
    });
    const { data, summary } = mergeSaved(local, saved([], { favorites: [fireball] }));
    expect(data.favorites).toHaveLength(500);
    expect(summary.favorites).toBe(0);
    expect(summary.skipped).toBe(1);
  });

  it("stops favorites and recents when the whole record is at the ref cap", () => {
    const entries = Array.from({ length: COLLECTION_ENTRIES_LIMIT }, (_, i) => ({
      ...fireball,
      id: `spell-${i}`,
    }));
    const full = saved(
      Array.from({ length: 10 }, (_, i) =>
        collection(
          `c${i}`,
          `Collection ${i}`,
          entries.map((ref) => ({ ...ref, id: `${ref.id}-${i}` })),
        ),
      ),
    );
    const { data, summary } = mergeSaved(
      full,
      saved([], { favorites: [fireball], recents: [dog] }),
    );
    expect(data.favorites).toHaveLength(0);
    expect(data.recents).toHaveLength(0);
    expect(summary).toMatchObject({ favorites: 0, recents: 0, skipped: 2 });
  });

  it("stops an incoming collection at the per-collection entry cap", () => {
    const entries = Array.from({ length: COLLECTION_ENTRIES_LIMIT + 3 }, (_, i) => ({
      ...fireball,
      id: `spell-${i}`,
    }));
    const { data, summary } = mergeSaved(EMPTY_SAVED, saved([collection("big", "Big", entries)]));
    expect(data.collections[0]!.entries).toHaveLength(COLLECTION_ENTRIES_LIMIT);
    expect(summary).toMatchObject({
      collections: 1,
      entries: COLLECTION_ENTRIES_LIMIT,
      skipped: 3,
    });
  });

  it("counts what the caps leave out instead of silently dropping it", () => {
    const local = saved(
      Array.from({ length: COLLECTIONS_LIMIT }, (_, i) => collection(`c${i}`, `Collection ${i}`)),
      { recents: Array.from({ length: RECENTS_LIMIT }, (_, i) => ({ ...shield, id: `r${i}` })) },
    );
    const incoming = saved([collection("one", "One", [fireball, dog])], {
      favorites: [fireball],
      recents: [dog],
    });
    const { data, summary } = mergeSaved(local, incoming);
    expect(data.collections).toHaveLength(COLLECTIONS_LIMIT);
    expect(data.recents).toHaveLength(RECENTS_LIMIT);
    expect(summary).toMatchObject({
      favorites: 1,
      recents: 0,
      collections: 0,
      entries: 0,
      skipped: 3,
    });
  });

  it("skips an incoming ref too large to fit and keeps the ones after it", () => {
    const local = saved([]);
    const oversized: SavedEntryRef = {
      ...fireball,
      label: "x".repeat(SAVED_BYTES_LIMIT),
    };
    const incoming = saved([collection("tonight", "Tonight", [shield])], {
      favorites: [oversized, { ...shield, label: "Shield guardian" }],
    });
    const { data, summary } = mergeSaved(local, incoming);
    // The oversized favorite alone cannot fit, but the collection and the
    // ordinary favorite after it still land.
    expect(summary.skipped).toBe(1);
    expect(summary.favorites).toBe(1);
    expect(summary.collections).toBe(1);
    expect(summary.entries).toBe(1);
    expect(data.favorites.map((ref) => ref.label)).toEqual(["Shield guardian"]);
    expect(savedBytes(data)).toBeLessThanOrEqual(SAVED_BYTES_LIMIT);
  });

  it("admits an item that exactly fills the byte budget and skips the next", () => {
    const first: SavedEntryRef = { ...shield, label: "é🐉" };
    const second: SavedSummonRef = { ...dog, label: "second" };
    const base = saved([], { favorites: [{ ...fireball, label: "" }] });
    const firstDelta = new TextEncoder().encode(JSON.stringify(first)).length + 1;
    const room = SAVED_BYTES_LIMIT - savedBytes(base);
    const local = saved([], {
      favorites: [{ ...fireball, label: "x".repeat(room - firstDelta) }],
    });
    expect(savedBytes(local)).toBe(SAVED_BYTES_LIMIT - firstDelta);
    const { data, summary } = mergeSaved(local, saved([], { favorites: [first, second] }));
    expect(summary).toMatchObject({ favorites: 1, skipped: 1 });
    expect(data.favorites.at(-1)).toEqual(first);
    expect(savedBytes(data)).toBe(SAVED_BYTES_LIMIT);
  });

  it("reserves non-colliding incoming ids before re-keying the rest", () => {
    const local = saved([collection("abc", "Local", [fireball])]);
    const incoming = saved([
      collection("abc", "Incoming abc", [shield]),
      collection("abc-2", "Incoming abc-2", [fireball]),
    ]);
    const { data } = mergeSaved(local, incoming);
    const pairs = data.collections.map((collection) => [collection.id, collection.name]);
    expect(pairs).toContainEqual(["abc", "Local"]);
    // The colliding "abc" gets a fresh id rather than the suffix it would
    // have taken from the incoming "abc-2".
    expect(pairs).toContainEqual(["abc-2", "Incoming abc-2"]);
    expect(pairs).toContainEqual(["abc-3", "Incoming abc"]);
  });
});
