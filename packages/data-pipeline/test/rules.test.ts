import type { RuleEntry } from "@pf1/schema";
import { describe, expect, it } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";

import { loadRefData, OUTPUT_DIR } from "../src/index.js";
import { sectionedBody } from "../src/transform/rules.js";

/** The vendored rules sidecar (`rules.json`), read only by the reference site. */

const rules = JSON.parse(readFileSync(join(OUTPUT_DIR, "rules.json"), "utf8")) as Record<
  string,
  RuleEntry
>;
const meta = loadRefData().meta;
const all = Object.values(rules);
const byName = (name: string) => all.filter((rule) => rule.name === name);

describe("rules.json (sidecar)", () => {
  it("agrees with meta's counts and hashes", () => {
    expect(meta.counts.rules).toBe(all.length);
    expect(meta.counts.ruleSections).toBe(all.reduce((n, rule) => n + rule.sections.length, 0));
    expect(meta.hashes["rules.json"]).toBeDefined();
  });

  it("forms one tree whose paths agree with its child lists", () => {
    const parentOf = new Map<string, string>();
    for (const rule of all) {
      for (const child of rule.children) {
        expect(rules[child.id]?.name).toBe(child.name);
        expect(parentOf.has(child.id)).toBe(false);
        parentOf.set(child.id, rule.id);
      }
    }
    const roots = all.filter((rule) => !parentOf.has(rule.id));
    expect(roots.map((rule) => rule.name)).toEqual(["Rules"]);
    const rootId = roots[0]!.id;

    for (const rule of all) {
      const ancestors: string[] = [];
      for (let up = parentOf.get(rule.id); up && up !== rootId; up = parentOf.get(up)) {
        ancestors.unshift(up);
      }
      expect(rule.path.map((link) => link.id)).toEqual(ancestors);
    }
  });

  it("links only to pages that exist", () => {
    for (const rule of all) {
      for (const m of rule.html.matchAll(/data-rule="([^"]+)"/g))
        expect(rules[m[1]!]).toBeDefined();
    }
  });

  it("addresses pages by name slug, parent-prefixed only when names clash", () => {
    expect(byName("Use Magic Device").map((rule) => rule.id)).toEqual(["use-magic-device"]);
    expect(byName("Bluff").map((rule) => rule.id)).toEqual(
      expect.arrayContaining(["skill-descriptions-bluff", "skills-in-conflict-bluff"]),
    );
  });

  it("leaves no Foundry enricher syntax and no empty placeholder pages", () => {
    for (const rule of all) {
      expect(rule.html).not.toMatch(/@[A-Z][A-Za-z]*\[|\[\[/);
      expect(rule.html !== "" || rule.children.length > 0).toBe(true);
    }
  });

  it("Take 5-Foot Step: nav header gone, filed under Miscellaneous Actions (CRB p. 189)", () => {
    const [step] = byName("Take 5-Foot Step");
    expect(step!.path.map((link) => link.name)).toEqual([
      "Combat Rules",
      "Actions in Combat",
      "Miscellaneous Actions",
    ]);
    expect(step!.html.startsWith("<p>You can move 5 feet in any round")).toBe(true);
    expect(step!.sources).toEqual([{ id: "PZO1110", pages: "189" }]);
  });

  it("Charge carries its headings as deep-linkable sections (CRB p. 198)", () => {
    const [charge] = byName("Charge");
    expect(charge!.sections.map((s) => s.title)).toContain("Movement During a Charge");
    expect(charge!.html).toContain('<h2 data-section="movement-during-a-charge">');
  });

  it("Use Magic Device: a skill page with its run-in heads as sections (CRB p. 108)", () => {
    const [umd] = byName("Use Magic Device");
    expect(umd!.path.map((link) => link.name)).toEqual(["Skills", "Skill Descriptions"]);
    expect(umd!.sections).toContainEqual({ id: "use-a-scroll", title: "Use a Scroll" });
    expect(umd!.html).toContain('<p data-section="use-a-scroll"><strong>Use a Scroll');
  });

  it("files the quick-reference tables as their own chapter", () => {
    const [aoo] = byName("Combat Actions (AoO)");
    expect(aoo!.path.map((link) => link.name)).toEqual(["Quick Reference"]);
    expect(aoo!.html).toContain("Provokes an Attack of Opportunity");
  });

  it("drops the image-only Grapple Flow Chart section and keeps the actionable one", () => {
    const [grapple] = byName("Grapple");
    expect(grapple!.sections.map((section) => section.id)).not.toContain("grapple-flow-chart");
    expect(grapple!.html).not.toContain("grapple-flow-chart");
    expect(grapple!.sections).toContainEqual({
      id: "if-you-are-grappled",
      title: "If You Are Grappled",
    });
  });

  it("renders no images, so no remote or unlicensed illustration is fetched", () => {
    for (const rule of all) expect(rule.html).not.toContain("<img");
  });
});

describe("sectionedBody: empty sections", () => {
  it("drops a trailing heading whose only content was an image", () => {
    const { html, sections } = sectionedBody(
      `<p>Intro.</p><h2>Grapple Flow Chart</h2><img src="https://example.invalid/chart.png" alt="Grapple Flow Chart">`,
      "Grapple",
    );
    expect(html).toBe("<p>Intro.</p>");
    expect(sections).toEqual([]);
  });

  it("drops adjacent headings with nothing between or under them", () => {
    const { html, sections } = sectionedBody("<h2>One</h2><h3>Two</h3>", "Page");
    expect(html).toBe("");
    expect(sections).toEqual([]);
  });

  it("keeps a heading whose only content is a deeper heading with text", () => {
    const { html, sections } = sectionedBody("<h2>Parent</h2><h3>Child</h3><p>Body.</p>", "Page");
    expect(sections).toEqual([
      { id: "parent", title: "Parent" },
      { id: "child", title: "Child" },
    ]);
    expect(html).toContain('<h2 data-section="parent">');
    expect(html).toContain('<h3 data-section="child">');
  });

  it("drops an empty nested section without touching its siblings", () => {
    const { html, sections } = sectionedBody(
      "<h2>Parent</h2><h3>Kept</h3><p>Body.</p><h3>Dropped</h3><h4>Also dropped</h4>",
      "Page",
    );
    expect(sections.map((section) => section.title)).toEqual(["Parent", "Kept"]);
    expect(html).not.toContain("Dropped");
  });

  it("keeps a heading followed by real table content", () => {
    const { html, sections } = sectionedBody(
      "<h2>Actions</h2><table><tbody><tr><td>Provokes</td></tr></tbody></table>",
      "Page",
    );
    expect(sections).toEqual([{ id: "actions", title: "Actions" }]);
    expect(html).toContain("<table>");
  });

  it("keeps a run-in head whose body is the paragraph after it", () => {
    const { html, sections } = sectionedBody(
      "<p><strong>Method 1, The Static Assignment:</strong></p><p>All ioun stones react.</p>",
      "Page",
    );
    expect(sections).toEqual([
      { id: "method-1-the-static-assignment", title: "Method 1, The Static Assignment" },
    ]);
    expect(html).toContain("All ioun stones react.");
  });

  it("drops a run-in head with no body", () => {
    const { html, sections } = sectionedBody("<p><strong>Dangling:</strong></p>", "Page");
    expect(html).toBe("");
    expect(sections).toEqual([]);
  });

  it("keeps the anchor a surviving duplicate was already assigned", () => {
    const { sections } = sectionedBody("<h2>Check</h2><h2>Check</h2><p>Body.</p>", "Page");
    expect(sections).toEqual([{ id: "check-2", title: "Check" }]);
  });
});
