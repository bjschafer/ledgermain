import { describe, expect, it } from "bun:test";

import {
  CHANGELOG,
  formatEntryDate,
  groupByDate,
  type ChangelogEntry,
} from "../src/model/changelog.js";

/** Sized just above the longest shipped entry, so it ratchets. */
const NOTE_BUDGET = 40;
const TITLE_BUDGET = 8;

const wordCount = (text: string) => text.trim().split(/\s+/).filter(Boolean).length;

function entry(id: string, date: string): ChangelogEntry {
  return { id, date, title: "t", note: "n" };
}

describe("CHANGELOG", () => {
  it("is non-empty, with a non-blank title and note per entry", () => {
    expect(CHANGELOG.length).toBeGreaterThan(0);
    for (const e of CHANGELOG) {
      expect(e.title.trim().length, `${e.id} title`).toBeGreaterThan(0);
      expect(e.note.trim().length, `${e.id} note`).toBeGreaterThan(0);
    }
  });

  it("has unique ids, each a slug prefixed with its own ISO date", () => {
    const ids = CHANGELOG.map((e) => e.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const e of CHANGELOG) {
      expect(e.date).toMatch(/^\d{4}-\d{2}-\d{2}$/);
      expect(e.id).toMatch(/^\d{4}-\d{2}-\d{2}-[a-z0-9]+(-[a-z0-9]+)*$/);
      expect(e.id.startsWith(`${e.date}-`), `${e.id} date prefix`).toBe(true);
    }
  });

  it("is ordered newest first", () => {
    for (let i = 1; i < CHANGELOG.length; i++) {
      expect(CHANGELOG[i]!.date <= CHANGELOG[i - 1]!.date, CHANGELOG[i]!.id).toBe(true);
    }
  });

  it("never leaks an issue-tracker reference into player-facing copy", () => {
    for (const e of CHANGELOG) {
      expect(`${e.title} ${e.note}`, e.id).not.toMatch(/#\d+/);
    }
  });

  it("uses no em or en dashes", () => {
    for (const e of CHANGELOG) {
      for (const [field, text] of [
        ["title", e.title],
        ["note", e.note],
      ] as const) {
        const found = text.match(/[—–]/g);
        if (found) {
          throw new Error(
            `${e.id} (${field}): ${found.length} em/en dash(es); house style bans them in ` +
              `player-facing copy. Use a colon, a period, or commas instead.\n  ${text}`,
          );
        }
      }
    }
  });

  it("keeps entries short enough to skim", () => {
    for (const e of CHANGELOG) {
      expect(wordCount(e.title), `${e.id} title`).toBeLessThanOrEqual(TITLE_BUDGET);
      expect(wordCount(e.note), `${e.id} note`).toBeLessThanOrEqual(NOTE_BUDGET);
    }
  });
});

describe("formatEntryDate()", () => {
  it("renders an ISO date without a timezone shift", () => {
    expect(formatEntryDate("2026-11-28")).toBe("November 28, 2026");
    expect(formatEntryDate("2026-01-01")).toBe("January 1, 2026");
    expect(formatEntryDate("2026-12-31")).toBe("December 31, 2026");
  });

  it("passes through anything that isn't an ISO date", () => {
    expect(formatEntryDate("soon")).toBe("soon");
    expect(formatEntryDate("2026-13-01")).toBe("2026-13-01");
  });
});

describe("groupByDate()", () => {
  it("groups consecutive same-date entries and keeps list order", () => {
    const days = groupByDate([
      entry("2026-02-01-a", "2026-02-01"),
      entry("2026-02-01-b", "2026-02-01"),
      entry("2026-01-01-c", "2026-01-01"),
    ]);
    expect(days.map((d) => [d.date, d.entries.map((e) => e.id)])).toEqual([
      ["2026-02-01", ["2026-02-01-a", "2026-02-01-b"]],
      ["2026-01-01", ["2026-01-01-c"]],
    ]);
  });

  it("returns no days for an empty list", () => {
    expect(groupByDate([])).toEqual([]);
  });
});
