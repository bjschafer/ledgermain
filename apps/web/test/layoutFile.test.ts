import { loadRefData } from "@pf1/data-pipeline";
import { describe, expect, test } from "bun:test";

import { characterExportJson } from "../src/model/exportCharacter";
import { createEmptyDoc } from "../src/model/doc";
import { importCharacterFile } from "../src/model/importExternalFile";
import { layoutFileJson, parseLayoutFile, type LayoutChoices } from "../src/model/layoutFile";
import { isDefaultArrangement, placePanel, readArrangement } from "../src/model/playArrangement";

const layout: LayoutChoices = {
  arrangement: placePanel(readArrangement(null), "play-feats", "beside", "play-spells"),
  playLayout: "two-column",
  sheetSide: "left",
};

describe("layout files", () => {
  test("round-trip every choice", () => {
    expect(parseLayoutFile(layoutFileJson(layout))).toEqual(layout);
  });

  test("anything else is refused", () => {
    for (const text of ["", "nope", "null", "[]", characterExportJson(createEmptyDoc("abc"))]) {
      expect(() => parseLayoutFile(text)).toThrow("isn't a Ledgermain layout file");
    }
  });

  test("damaged choices fall back to their defaults", () => {
    const read = parseLayoutFile('{"ledgermainLayout":1,"arrangement":"x","sheetSide":9}');
    expect(isDefaultArrangement(read.arrangement)).toBe(true);
    expect(read.playLayout).toBe("wide");
    expect(read.sheetSide).toBe("right");
  });

  test("the character importer refuses one instead of making an empty character", async () => {
    const bytes = new TextEncoder().encode(layoutFileJson(layout));
    await expect(importCharacterFile(bytes, loadRefData())).rejects.toThrow("layout file");
  });
});
