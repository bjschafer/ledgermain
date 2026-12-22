import { describe, expect, it } from "bun:test";

import {
  clearsUnvisitedSites,
  describeExport,
  parseExportRecords,
} from "../src/model/storageSafety.js";

const UA = {
  iphone:
    "Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.5 Mobile/15E148 Safari/604.1",
  iphoneChrome:
    "Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/140.0 Mobile/15E148 Safari/604.1",
  mac: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.5 Safari/605.1.15",
  macChrome:
    "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36",
  edge: "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36 Edg/140.0.0.0",
  androidChrome:
    "Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Mobile Safari/537.36",
  firefox: "Mozilla/5.0 (X11; Linux x86_64; rv:153.0) Gecko/20100101 Firefox/153.0",
};

const clears = (userAgent: string, maxTouchPoints = 0, standalone = false) =>
  clearsUnvisitedSites({ userAgent, maxTouchPoints, standalone });

describe("clearsUnvisitedSites()", () => {
  it("covers Safari and every iOS browser", () => {
    expect(clears(UA.mac)).toBe(true);
    expect(clears(UA.iphone, 5)).toBe(true);
    expect(clears(UA.iphoneChrome, 5)).toBe(true);
  });

  it("recognizes an iPad that reports itself as a Mac, in any browser", () => {
    expect(clears(UA.macChrome, 5)).toBe(true);
  });

  it("leaves out browsers that only claim Safari for compatibility", () => {
    for (const ua of [UA.macChrome, UA.edge, UA.androidChrome, UA.firefox]) {
      expect(clears(ua)).toBe(false);
    }
  });

  it("exempts an app opened from the Home Screen", () => {
    expect(clears(UA.iphone, 5, true)).toBe(false);
  });
});

describe("describeExport()", () => {
  const now = new Date(2026, 11, 21, 9, 0);
  const at = (...date: [number, number, number, number]) => new Date(...date).toISOString();

  it("counts calendar days, not 24-hour spans", () => {
    // Ten hours earlier, but the evening before.
    expect(describeExport({ at: at(2026, 11, 20, 23), version: 4 }, 4, now)).toBe(
      "Last exported yesterday, and unchanged since.",
    );
    expect(describeExport({ at: at(2026, 11, 21, 1), version: 4 }, 4, now)).toStartWith(
      "Last exported today",
    );
    expect(describeExport({ at: at(2026, 11, 9, 12), version: 4 }, 4, now)).toStartWith(
      "Last exported 12 days ago",
    );
  });

  it("says when the character has been edited since", () => {
    expect(describeExport({ at: at(2026, 11, 21, 1), version: 4 }, 5, now)).toEndWith(
      "and changed since.",
    );
  });

  it("treats a missing or unreadable record as never exported", () => {
    expect(describeExport(undefined, 1, now)).toBe("Never exported from this browser.");
    expect(describeExport({ at: "soon", version: 1 }, 1, now)).toBe(
      "Never exported from this browser.",
    );
  });
});

describe("parseExportRecords()", () => {
  it("keeps good records and drops malformed ones", () => {
    const good = { at: "2026-12-21T00:00:00.000Z", version: 3 };
    expect(parseExportRecords(JSON.stringify({ a: good, b: { at: 5 }, c: null, d: "x" }))).toEqual({
      a: good,
    });
  });

  it("survives junk", () => {
    for (const raw of [null, "", "{", "null", "7"]) expect(parseExportRecords(raw)).toEqual({});
  });
});
