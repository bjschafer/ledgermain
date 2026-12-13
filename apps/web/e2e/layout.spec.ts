import { expect, test, type Page } from "@playwright/test";

/**
 * Cross-engine layout guard, run against the bundled sample character (whose
 * sheet is dense enough to exercise most control clusters).
 *
 * The rest of the suite asserts behavior, which barely differs between engines.
 * Sizing does: Firefox and WebKit leave an `appearance: none` <select>'s
 * horizontal padding out of the intrinsic contribution it makes to a
 * shrink-wrapping flex parent, so a select can paint past the box its parent
 * was measured at and whatever follows lands on top of it. Nothing about that
 * fails a functional assertion, and it is invisible in Chromium.
 *
 * So this sweeps the rendered page for the shape of the defect rather than for
 * any one instance of it: a laid-out box painting over its next sibling, or
 * past the content edge of the flex parent that was sized to hold it.
 */

const SAMPLE_ID = "sample-kordrek-ironvein";
const ACTIVE_ID_KEY = "pf1-tracker:activeCharacterId";

const acValue = (page: Page) =>
  page.locator(".seal", { hasText: "Armor Class" }).locator(".seal-value");

/**
 * Findings for the current DOM, as human-readable lines. Runs in the page, so
 * it must stay self-contained (no imports, no outer-scope references).
 *
 * Deliberately narrow to keep it honest: it only judges boxes that flow, and
 * only the ones a browser is supposed to keep apart. Positioned, transformed,
 * and negative-margin boxes are excluded because overlapping is what they are
 * for, and `display: inline` boxes are excluded because an inline that wraps
 * across lines has a bounding box that legitimately overlaps its neighbors.
 */
function auditLayout(): string[] {
  const findings: string[] = [];

  const label = (el: Element): string => {
    const cls = (el.getAttribute("class") ?? "").trim().split(/\s+/).filter(Boolean);
    return el.tagName.toLowerCase() + (cls.length ? `.${cls.slice(0, 2).join(".")}` : "");
  };

  // A bare class name is not enough to find the offender by hand: several rows
  // of the same kind render at once and typically only one of them is wrong.
  const where = (el: Element): string => {
    const trail: string[] = [];
    for (let node: Element | null = el; node && trail.length < 3; node = node.parentElement) {
      trail.unshift(label(node));
    }
    const text = (el.textContent ?? "").replace(/\s+/g, " ").trim().slice(0, 40);
    return `${trail.join(" > ")}${text ? ` ("${text}")` : ""}`;
  };

  const flows = (el: Element): boolean => {
    const cs = getComputedStyle(el);
    if (cs.display === "none" || cs.display === "inline" || cs.visibility === "hidden")
      return false;
    if (cs.position !== "static" || cs.transform !== "none" || cs.float !== "none") return false;
    if (parseFloat(cs.marginLeft) < 0 || parseFloat(cs.marginRight) < 0) return false;
    const r = el.getBoundingClientRect();
    return r.width > 0 && r.height > 0;
  };

  for (const parent of document.querySelectorAll("body *")) {
    // An <svg>'s children are drawing instructions, not laid-out boxes.
    if (parent.closest("svg")) continue;

    const kids = [...parent.children].filter(flows);

    kids.forEach((kid, i) => {
      const next = kids[i + 1];
      if (!next) return;
      const a = kid.getBoundingClientRect();
      const b = next.getBoundingClientRect();
      // Only siblings sharing a line can collide horizontally; stacked ones are
      // simply one above the other.
      const shared = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
      if (shared <= Math.min(a.height, b.height) / 2) return;
      const over = a.right - b.left;
      if (over > 1.5) {
        findings.push(`${where(kid)} overlaps ${label(next)} by ${Math.round(over)}px`);
      }
    });

    const pcs = getComputedStyle(parent);
    // A scroller is allowed to hold more than it shows; a flex parent that
    // clips or scrolls has said so on purpose.
    if (!pcs.display.includes("flex") || pcs.overflow !== "visible") continue;
    const pr = parent.getBoundingClientRect();
    const edge = pr.right - parseFloat(pcs.borderRightWidth) - parseFloat(pcs.paddingRight);
    for (const kid of kids) {
      const spill = kid.getBoundingClientRect().right - edge;
      if (spill > 1.5) {
        findings.push(`${where(kid)} spills ${Math.round(spill)}px past its flex parent`);
      }
    }
  }

  return [...new Set(findings)];
}

/** Point the store at the sample character (a blank one is active by default). */
async function gotoSample(page: Page) {
  await page.goto("/");
  await expect(acValue(page)).toBeVisible({ timeout: 20_000 });
  await page.evaluate(([key, id]: readonly [string, string]) => localStorage.setItem(key, id), [
    ACTIVE_ID_KEY,
    SAMPLE_ID,
  ] as const);
  await page.reload();
  // Kordrek is AC 19, not the blank character's 10 — confirms he's active.
  await expect(acValue(page)).not.toHaveText("10", { timeout: 20_000 });
}

/** Open every collapsed panel, so the sweep sees the controls inside them. */
async function expandPanels(page: Page) {
  const collapsed = page.locator("header[role='button'][aria-expanded='false']");
  // Expanding one panel can reveal another; bounded so a mis-toggling header
  // can't spin here.
  for (let i = 0; i < 40 && (await collapsed.count()) > 0; i++) {
    await collapsed.first().click();
    await page.waitForTimeout(50);
  }
}

for (const viewport of [
  { name: "desktop", width: 1440, height: 960 },
  { name: "phone", width: 390, height: 844 },
]) {
  test(`no control lands on its neighbor (${viewport.name})`, async ({ page }) => {
    // Load wide, then resize: the stat seal this waits on is desktop-only
    // chrome, so a phone-sized first paint has nothing to wait for.
    await gotoSample(page);
    await page.setViewportSize({ width: viewport.width, height: viewport.height });

    const findings: string[] = [];
    for (const tab of ["Build", "Play", "Settings"]) {
      await page.getByRole("tab", { name: tab }).click();
      await expandPanels(page);
      // Webfonts change every text-driven measurement in here.
      await page.waitForTimeout(400);
      for (const line of await page.evaluate(auditLayout)) findings.push(`[${tab}] ${line}`);
    }

    expect(findings, findings.join("\n")).toEqual([]);
  });
}

/**
 * Findings for every prepared-spell row: a control (buff, cast/recover,
 * conversion menu, unprepare, prepare) painting over the name or a stat chip,
 * a row whose name column was squeezed unreadable, or anything past the row's
 * edge. Runs in the page, so it must stay self-contained.
 */
function auditSpellRows(): string[] {
  const findings: string[] = [];
  const visible = (el: Element) => {
    const r = el.getBoundingClientRect();
    return r.width > 0 && r.height > 0;
  };
  const hits = (a: DOMRect, b: DOMRect) =>
    Math.min(a.right, b.right) - Math.max(a.left, b.left) > 1 &&
    Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 1;

  for (const row of document.querySelectorAll(".prep-row, .prep-add-row")) {
    if (!visible(row)) continue;
    const name = row.querySelector(".prep-name")?.textContent?.trim() ?? "?";
    const rowBox = row.getBoundingClientRect();
    const main = row.querySelector(":scope > .prep-row-main");
    if (main && main.getBoundingClientRect().width < 120) {
      findings.push(
        `${name}: name column squeezed to ${Math.round(main.getBoundingClientRect().width)}px`,
      );
    }
    const meta = [
      ...row.querySelectorAll(
        ":scope > .prep-row-main .prep-name, .spell-chip, .spell-detail-summary",
      ),
    ].filter(visible);
    const controls = [...row.querySelectorAll("button, summary, .prep-atwill, .prep-have")]
      .filter(visible)
      // The name column's own controls and the menus that open as overlays
      // are not part of the action cluster.
      .filter((c) => !c.closest(".prep-row-main, .buff-apply-list, .conversion-cast-list"));
    for (const c of controls) {
      const cb = c.getBoundingClientRect();
      const what = (c.getAttribute("aria-label") ?? c.textContent ?? "").trim();
      if (cb.right > rowBox.right + 1 || cb.left < rowBox.left - 1) {
        findings.push(`${name}: "${what}" sticks out of its row`);
      }
      for (const m of meta) {
        if (hits(cb, m.getBoundingClientRect())) {
          findings.push(`${name}: "${what}" covers "${(m.textContent ?? "").trim().slice(0, 30)}"`);
        }
      }
      for (const o of controls) {
        if (o !== c && hits(cb, o.getBoundingClientRect())) {
          const ow = (o.getAttribute("aria-label") ?? o.textContent ?? "").trim();
          findings.push(`${name}: "${what}" overlaps "${ow}"`);
        }
      }
    }
    for (const m of meta) {
      if (m.getBoundingClientRect().right > rowBox.right + 1) {
        findings.push(
          `${name}: "${(m.textContent ?? "").trim().slice(0, 30)}" sticks out of its row`,
        );
      }
    }
  }
  const doc = document.documentElement;
  if (doc.scrollWidth > doc.clientWidth + 1) {
    findings.push(`page scrolls horizontally (${doc.scrollWidth} > ${doc.clientWidth})`);
  }
  return [...new Set(findings)];
}

// The tracker column is narrow well above phone widths (372px of row at
// 1024), so the rows have to wrap on their own width, not the viewport's.
for (const { width, textSize } of [
  { width: 390, textSize: "default" },
  { width: 940, textSize: "default" },
  { width: 1024, textSize: "default" },
  { width: 1366, textSize: "default" },
  { width: 390, textSize: "xlarge" },
  { width: 1024, textSize: "xlarge" },
]) {
  test(`prepared spell actions leave the name and chips readable (${width}px, ${textSize} text)`, async ({
    page,
  }) => {
    await gotoSample(page);
    await page.evaluate((size) => localStorage.setItem("lm:textSize", size), textSize);
    await page.reload();
    await expect(acValue(page)).not.toHaveText("10", { timeout: 20_000 });
    await page.setViewportSize({ width, height: 900 });
    await page.getByRole("tab", { name: "Play" }).click();
    await expandPanels(page);
    await page.waitForTimeout(400);

    const audit = async (stage: string) => {
      const findings = await page.evaluate(auditSpellRows);
      expect(findings, `${stage}\n${findings.join("\n")}`).toEqual([]);
    };
    await audit("ready");

    // The ready row beside "Cast on self", "Cure/Inflict", Cast and unprepare.
    const row = page
      .locator(".prep-row")
      .filter({ has: page.locator(".prep-name", { hasText: /^Divine Favor$/ }) })
      .first();
    await expect(row.getByRole("button", { name: "Cast on self: Divine Favor" })).toBeVisible();
    await row.getByRole("button", { name: "Cast Divine Favor" }).click();
    await audit("after cast");
    await row.getByRole("button", { name: "Recover Divine Favor" }).click();
    await audit("after recover");

    // The Prepare view carries the per-instance rows and the pickers.
    await page.getByRole("tab", { name: /^Prepare/ }).click();
    // Prepare-from lists are collapsed by default and carry their own rows.
    for (const add of await page.locator("details.prep-add").all()) {
      await add.locator(":scope > summary").click();
    }
    await page.waitForTimeout(400);
    await audit("prepare view");
  });
}
