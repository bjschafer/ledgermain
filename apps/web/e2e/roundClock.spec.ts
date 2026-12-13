import { expect, test, type Page } from "@playwright/test";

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
  await page.reload();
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

  // The increment button sits at the row's end, where clipping lands first;
  // a real click must still reach it.
  await page.setViewportSize({ width: 320, height: 740 });
  await control.getByRole("button", { name: "increment" }).click();
  await expect(step).toHaveValue("11");
});
