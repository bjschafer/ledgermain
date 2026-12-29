import { expect, test, type Page } from "@playwright/test";

import { reload } from "./reload.js";

/**
 * The round clock (`live.round`) has two faces that must agree: the tap-to-
 * advance chip in the phone stat strip (`StatStrip.tsx`) and the readout in
 * the Buffs panel header (`BuffsPanel.tsx`), which is where a desktop player
 * sees it since the strip is `display: none` above 940px.
 */

const PHONE = { width: 390, height: 844 };

const strip = (page: Page) => page.locator(".stat-strip-round");
const roundChip = (page: Page) => strip(page).locator(".round-advance .num");
const advance = (page: Page) => page.getByRole("button", { name: /Advance to round/ });
// Both clocks offer the reset, so scope it to the strip's copy.
const endCombat = (page: Page) => strip(page).getByRole("button", { name: /^End combat/ });

async function gotoPlay(page: Page) {
  await page.goto("/");
  // Same RefData wait the other tracker specs use before touching the UI.
  await expect(
    page.locator(".seal", { hasText: "Armor Class" }).locator(".seal-value"),
  ).toBeVisible({ timeout: 15_000 });
  await page.getByRole("tab", { name: "Play" }).click();
}

test("the phone stat strip advances and resets the round without opening Buffs", async ({
  page,
}) => {
  await gotoPlay(page);
  await page.setViewportSize(PHONE);

  // Starts on round 1, with no reset offered until the clock has moved.
  await expect(roundChip(page)).toHaveText("1");
  await expect(endCombat(page)).toHaveCount(0);

  await advance(page).click();
  await expect(roundChip(page)).toHaveText("2");
  await advance(page).click();
  await expect(roundChip(page)).toHaveText("3");

  await endCombat(page).click();
  await expect(roundChip(page)).toHaveText("1");
  await expect(endCombat(page)).toHaveCount(0);
});

test("the strip and the Buffs panel read the same clock", async ({ page }) => {
  await gotoPlay(page);
  await page.setViewportSize(PHONE);

  await advance(page).click();
  await advance(page).click();
  await expect(roundChip(page)).toHaveText("3");

  // The panel's own control advances the same counter the strip shows.
  await page.getByRole("button", { name: "Advance round" }).click();
  await expect(roundChip(page)).toHaveText("4");
  await expect(page.locator(".round-now")).toHaveText("Round 4");
});

test("the round controls stay inside the Buffs panel with extra-large text", async ({ page }) => {
  await gotoPlay(page);
  await page.evaluate(() => localStorage.setItem("lm:textSize", "xlarge"));
  await reload(page);
  await page.setViewportSize({ width: 360, height: 740 });
  await page.getByRole("tab", { name: "Play" }).click();

  const panel = page.locator(".panel", {
    has: page.locator("header h2", { hasText: "Buffs" }),
  });
  const control = panel.locator(".round-ctl");
  const step = control.getByRole("spinbutton", { name: "Rounds per advance" });
  const advanceRound = control.getByRole("button", { name: /^Advance/ });

  // Multi-digit round and step widen the clock label and the button label.
  for (let i = 0; i < 11; i++) await advanceRound.click();
  await step.fill("10");
  await step.blur();
  await expect(advanceRound).toHaveText("Advance 10 rds");

  // The disclosure control stays on the header's first row at every phone
  // width; the round control wraps beneath it.
  await expect(panel.getByRole("button", { name: "Buffs", exact: true })).toBeVisible();

  for (const width of [320, 360, 390]) {
    await page.setViewportSize({ width, height: 740 });
    const spills = await control.evaluate((el) => {
      const header = el.closest("header")!;
      const cs = getComputedStyle(header);
      const box = header.getBoundingClientRect();
      const left = box.left + parseFloat(cs.borderLeftWidth) + parseFloat(cs.paddingLeft);
      const right = box.right - parseFloat(cs.borderRightWidth) - parseFloat(cs.paddingRight);
      return [...header.querySelectorAll("button, input")].flatMap((node) => {
        const r = node.getBoundingClientRect();
        if (r.left >= left - 1.5 && r.right <= right + 1.5) return [];
        const name = node.getAttribute("aria-label") ?? node.textContent?.trim();
        return [`${name} at ${r.left}-${r.right}, panel content ${left}-${right}`];
      });
    });
    expect(spills, `${width}px`).toEqual([]);
  }

  // The Increase button sits at the row's end, where clipping lands first;
  // a real click must still reach it.
  await page.setViewportSize({ width: 320, height: 740 });
  await control.getByRole("button", { name: "Increase Rounds per advance" }).click();
  await expect(step).toHaveValue("11");
});

/**
 * The next-expiry line rides in the Buffs panel header, beside the round
 * control, so it has to agree with both clocks and survive the panel body
 * being collapsed. Kordrek is the fixture that makes the countdowns concrete:
 * Bless starts at 6 rounds, Bull's Strength at 42.
 */
const buffsPanel = (page: Page) =>
  page.locator(".panel").filter({ has: page.getByRole("heading", { name: "Buffs" }) });

const summary = (page: Page) => buffsPanel(page).locator(".round-next");

/** The section's top edge sits on the line the rails' scroll-spy calls reading. */
const atReadingLine = (page: Page, id: string) =>
  page.evaluate((sectionId) => {
    const offset = parseFloat(
      getComputedStyle(document.documentElement).getPropertyValue("--section-scroll-offset"),
    );
    const top = document.getElementById(sectionId)?.getBoundingClientRect().top ?? NaN;
    return Math.abs(top - offset) <= 2;
  }, id);

async function gotoKordrek(page: Page) {
  await gotoPlay(page);
  await page.evaluate(() =>
    localStorage.setItem("pf1-tracker:activeCharacterId", "sample-kordrek-ironvein"),
  );
  await reload(page);
  // Kordrek is AC 19; the blank character that loads first is 10.
  await expect(
    page.locator(".seal", { hasText: "Armor Class" }).locator(".seal-value"),
  ).not.toHaveText("10", { timeout: 20_000 });
  await page.getByRole("tab", { name: "Play" }).click();
}

test("the next-expiry line follows Kordrek's countdown to an empty clock", async ({ page }) => {
  await gotoKordrek(page);
  const panel = buffsPanel(page);
  const line = summary(page);
  const advanceRound = panel.getByRole("button", { name: /^Advance/ });
  const step = panel.getByRole("spinbutton", { name: "Rounds per advance" });

  await expect(line).toHaveText("Next Bless (6 rds)");

  // Five rounds later Bless is on its last round; the line says the advance
  // will end it.
  await step.fill("5");
  await step.blur();
  await expect(advanceRound).toHaveText("Advance 5 rds");
  await advanceRound.click();
  await expect(line).toHaveText("Ends Bless (1 rd)");

  // One more round and Bless is gone; Bull's Strength is next.
  await step.fill("1");
  await step.blur();
  await advanceRound.click();
  await expect(line).toHaveText("Next Bull's Strength (36 rds)");

  // A duration edit on the buff row moves the line with it.
  const duration = panel
    .locator(".buff-row")
    .filter({ hasText: "Bull's Strength" })
    .getByRole("spinbutton", { name: "Bull's Strength duration" });
  await duration.fill("20");
  await duration.blur();
  await expect(line).toHaveText("Next Bull's Strength (20 rds)");

  // A multi-round skip names what the step takes; the last effect leaving
  // hides the line.
  await step.fill("40");
  await step.blur();
  await expect(line).toHaveText("Ends Bull's Strength (20 rds)");
  await advanceRound.click();
  await expect(line).toHaveCount(0);
});

test("tied effects share the line, and each name links to its panel", async ({ page }) => {
  await gotoKordrek(page);
  const panel = buffsPanel(page);
  const conditions = page
    .locator(".panel")
    .filter({ has: page.getByRole("heading", { name: "Conditions" }) });

  await conditions.getByRole("button", { name: /^Shaken/ }).click();
  const rounds = conditions.getByRole("spinbutton", { name: "Shaken rounds left" });
  await rounds.fill("6");
  await rounds.blur();

  await expect(summary(page)).toHaveText("Next Bless, Shaken (6 rds)");

  // Collapsed Buffs still shows the warning, and the condition name jumps to
  // the panel that edits it.
  await panel.getByRole("button", { name: "Buffs", exact: true }).click();
  await expect(summary(page)).toBeVisible();
  await summary(page).getByRole("button", { name: "Shaken" }).click();
  await expect
    .poll(() => page.locator("#play-conditions").evaluate((el) => el.getBoundingClientRect().top))
    .toBeLessThan(120);

  // Turning the condition off drops it from the line immediately.
  await conditions.getByRole("button", { name: /^Shaken/ }).click();
  await expect(summary(page)).toHaveText("Next Bless (6 rds)");
});

test("a collapsed Buffs opens when its buff is tapped in the next-expiry line", async ({
  page,
}) => {
  await gotoPlay(page);
  const panel = buffsPanel(page);
  const line = summary(page);

  // A timed custom buff gives a blank sheet a name for the header line.
  await panel.locator("summary", { hasText: "Custom buff" }).click();
  await panel.getByPlaceholder("Name").fill("Haste");
  const duration = panel.getByRole("spinbutton", { name: "Duration value" });
  await duration.fill("3");
  await duration.blur();
  await panel.locator(".custom-buff").getByRole("button", { name: "Add", exact: true }).click();
  await expect(line).toHaveText("Next Haste (3 rds)");

  const caret = panel.getByRole("button", { name: "Buffs", exact: true });
  await caret.click();
  await expect(caret).toHaveAttribute("aria-expanded", "false");

  // Tapping the name opens the panel and lands its header on the line.
  await line.getByRole("button", { name: "Haste" }).click();
  await expect(caret).toHaveAttribute("aria-expanded", "true");
  await expect.poll(() => atReadingLine(page, "play-buffs")).toBe(true);
  // Opened for real: the buff's own row is there to edit.
  await expect(panel.locator(".buff-row").filter({ hasText: "Haste" })).toBeVisible();
});

test("a collapsed Conditions opens when its condition is tapped in the next-expiry line", async ({
  page,
}) => {
  await gotoKordrek(page);
  const conditions = page
    .locator(".panel")
    .filter({ has: page.getByRole("heading", { name: "Conditions" }) });

  await conditions.getByRole("button", { name: /^Shaken/ }).click();
  const rounds = conditions.getByRole("spinbutton", { name: "Shaken rounds left" });
  await rounds.fill("6");
  await rounds.blur();
  await expect(summary(page)).toHaveText("Next Bless, Shaken (6 rds)");

  const caret = conditions.getByRole("button", { name: "Conditions", exact: true });
  await caret.click();
  await expect(caret).toHaveAttribute("aria-expanded", "false");

  await summary(page).getByRole("button", { name: "Shaken" }).click();
  await expect(caret).toHaveAttribute("aria-expanded", "true");
  await expect.poll(() => atReadingLine(page, "play-conditions")).toBe(true);
  await expect(conditions.getByRole("button", { name: /^Shaken/ })).toBeVisible();
});

test("the next-expiry line fits the header at phone width and on desktop", async ({ page }) => {
  await gotoKordrek(page);
  const panel = buffsPanel(page);
  const line = summary(page);

  const spills = (width: number) =>
    panel.locator("header").evaluate((header) => {
      const cs = getComputedStyle(header);
      const box = header.getBoundingClientRect();
      const left = box.left + parseFloat(cs.borderLeftWidth) + parseFloat(cs.paddingLeft);
      const right = box.right - parseFloat(cs.borderRightWidth) - parseFloat(cs.paddingRight);
      return [...header.querySelectorAll("button, input")].flatMap((node) => {
        const r = node.getBoundingClientRect();
        if (r.left >= left - 1.5 && r.right <= right + 1.5) return [];
        const name = node.getAttribute("aria-label") ?? node.textContent?.trim();
        return [`${width}px: ${name} at ${r.left}-${r.right}, panel content ${left}-${right}`];
      });
    });

  // Extra-large text is the tight case: the longest fixture names have to wrap
  // rather than spill past the panel's clipped edge.
  await page.evaluate(() => localStorage.setItem("lm:textSize", "xlarge"));
  await reload(page);
  await page.locator(".seal", { hasText: "Armor Class" }).locator(".seal-value").waitFor({
    timeout: 20_000,
  });
  await page.getByRole("tab", { name: "Play" }).click();
  await page.setViewportSize({ width: 360, height: 740 });

  const step = panel.getByRole("spinbutton", { name: "Rounds per advance" });
  await step.fill("50");
  await step.blur();
  await expect(line).toHaveText("Ends Bless (6 rds), Bull's Strength (42 rds)");
  expect(await spills(360)).toEqual([]);

  // The strip's clock drives the same doc, so the line ticks with it.
  await page.getByRole("button", { name: /Advance to round/ }).click();
  await expect(line).toContainText("Bless (5 rds)");

  await page.setViewportSize({ width: 1280, height: 900 });
  await expect(line).toBeVisible();
  expect(await spills(1280)).toEqual([]);
});

test("the next-expiry line follows a character switch", async ({ page }) => {
  await gotoKordrek(page);
  await expect(summary(page)).toHaveText("Next Bless (6 rds)");

  const switchTo = async (name: string) => {
    await page.locator(".char-switcher-trigger").click();
    await page.locator(".char-switcher-list").getByRole("option").filter({ hasText: name }).click();
  };

  await switchTo("New Adventurer");
  await expect(summary(page)).toHaveCount(0);

  await switchTo("Kordrek Ironvein");
  await expect(summary(page)).toHaveText("Next Bless (6 rds)");
});
