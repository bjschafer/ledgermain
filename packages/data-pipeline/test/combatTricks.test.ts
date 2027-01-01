import { describe, expect, it } from "bun:test";

import { loadRefData } from "../src/index.js";

const HEADING = "<h3>Combat Trick (requires the Combat Stamina feat)</h3>";
const feats = Object.values(loadRefData().feats);

function trickOf(name: string): string | undefined {
  return feats.find((f) => f.name === name)?.description?.split(HEADING)[1];
}

describe("combat trick headings", () => {
  it("leaves no combat trick under a heading that hides its Combat Stamina requirement", () => {
    const unlabeled = feats
      .filter((f) =>
        /<(?:h\d|strong|b)>(?:\s|<br ?\/?>)*Combat Trick/i.test(
          f.description?.replaceAll(HEADING, "") ?? "",
        ),
      )
      .map((f) => f.name);
    expect(unlabeled).toEqual([]);
  });

  it("starts each trick's text right after the heading, with no leftover punctuation", () => {
    const tricks = feats.filter((f) => f.description?.includes(HEADING));
    expect(tricks.length).toBeGreaterThan(400);
    const malformed = tricks
      .filter((f) => !/^<p>[A-Z]/.test(f.description!.split(HEADING)[1]!))
      .map((f) => f.name);
    expect(malformed).toEqual([]);
  });

  // One feat per upstream markup shape: h3 with a stray colon, a bold lead-in,
  // a bold line of its own, a break inside the bold, and one mid-paragraph.
  it.each([
    ["Snapping Turtle Style", "<p>When using this style, as long as you have at least 1 stamina"],
    ["Shield Brace", "<p>You can spend 1 stamina point to negate the penalty"],
    ["Taskmaster", "<p>When using this feat, you can spend 5 stamina points"],
    ["Awe-Inspiring Smash", "<p>After successfully performing a bull rush"],
    ["Black Powder Spectacle", "<p>You can spend 2 stamina points when using"],
    ["Heroic Interposition", "<p>By spending 4 stamina points"],
  ])("%s", (name, start) => {
    expect(trickOf(name)).toStartWith(start);
  });
});
