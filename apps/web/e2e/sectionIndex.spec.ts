import { expect, test, type Locator, type Page } from "@playwright/test";

/**
 * The narrow "Sections" control: one tap opens every destination of the
 * current tab, grouped, and choosing one lands its panel under the sticky
 * header with the matching chip active.
 */

const benign = (t: string) =>
  /fonts\.(googleapis|gstatic)|favicon|net::ERR_|Failed to load resource/i.test(t);

function guard(page: Page) {
  const errors: string[] = [];
  page.on("console", (m) => {
    if (m.type() === "error" && !benign(m.text())) errors.push(m.text());
  });
  page.on("pageerror", (e) => errors.push(e.message));
  return errors;
}

const seal = (page: Page) =>
  page.locator(".seal", { hasText: "Armor Class" }).locator(".seal-value");

async function openSample(page: Page, mode: "build" | "play", width: number, height = 844) {
  // Use a different URL for seeding so opening the sample is not a hash-only navigation.
  await page.goto("/?seed");
  await expect(seal(page)).toBeVisible({ timeout: 20_000 });
  await page.evaluate(() =>
    localStorage.setItem("pf1-tracker:activeCharacterId", "sample-kordrek-ironvein"),
  );
  await page.goto(`/#/${mode}`);
  await expect(seal(page)).toBeVisible({ timeout: 20_000 });
  await expect(page.getByRole("tab", { name: new RegExp(`^${mode}`, "i") })).toHaveAttribute(
    "aria-selected",
    "true",
  );
  await page.setViewportSize({ width, height });
}

const toggle = (page: Page) => page.getByRole("button", { name: /^Sections/ });
const index = (page: Page) => page.locator(".section-index");

async function choose(page: Page, label: string) {
  await toggle(page).click();
  await index(page)
    .getByRole("button", { name: new RegExp(`^(?:[ivx]+\\s*)?${label}`) })
    .click();
  await expect(index(page)).toHaveCount(0);
}

/**
 * The panel's top edge sits just under the sticky header, or the page has
 * run out (a short last panel can't climb that far) and the panel is on screen.
 */
async function expectUnderHeader(page: Page, target: Locator) {
  await expect
    .poll(
      async () => {
        const [top, line, atEnd] = await Promise.all([
          target.evaluate((el) => el.getBoundingClientRect().top),
          page.evaluate(() => {
            const nav = document.querySelector("nav.build-nav")!;
            const header = nav.closest(".mobile-build-header") ?? nav;
            return header.getBoundingClientRect().bottom;
          }),
          page.evaluate(
            () => window.scrollY + window.innerHeight >= document.documentElement.scrollHeight - 2,
          ),
        ]);
        return top >= line - 1 && (top <= line + 40 || (atEnd && top < 844));
      },
      { timeout: 10_000 },
    )
    .toBe(true);
}

for (const width of [360, 390]) {
  test(`${width}px: Build, Play and Settings jump from the Sections list`, async ({ page }) => {
    const errors = guard(page);
    await openSample(page, "build", width);

    await choose(page, "Feats");
    await expectUnderHeader(page, page.locator("#section-feats"));
    await expect(
      page.locator('nav[aria-label="Jump to build section"] .build-nav-item.active'),
    ).toContainText("Feats");

    await page.getByRole("tab", { name: "Play" }).click();
    // Log one event so the Session Log panel exists.
    await page.getByLabel("Amount").fill("3");
    await page.getByRole("button", { name: /^Damage$/ }).click();
    await choose(page, "Session Log");
    await expectUnderHeader(page, page.locator("#play-log"));
    await expect(
      page.locator('nav[aria-label="Jump to play section"] .build-nav-item.active'),
    ).toContainText("Session Log");

    await page.getByRole("tab", { name: "Settings" }).click();
    await choose(page, "Export / Import");
    await expectUnderHeader(page, page.locator(".settings-col [data-nav-label='Export / Import']"));
    expect(errors).toEqual([]);
  });
}

test("Escape and a backdrop tap cancel and return focus to the button", async ({ page }) => {
  await openSample(page, "play", 390);
  await toggle(page).focus();
  await page.keyboard.press("Enter");
  await expect(index(page)).toBeVisible();
  await expect(index(page).locator("[aria-current='true']")).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(index(page)).toHaveCount(0);
  await expect(toggle(page)).toBeFocused();

  await toggle(page).click();
  await page.mouse.click(5, 800);
  await expect(index(page)).toHaveCount(0);
  await expect(toggle(page)).toBeFocused();
});

test("the list follows the visible destinations and is absent on desktop", async ({ page }) => {
  await openSample(page, "play", 390);
  await toggle(page).click();
  const rail = page.locator('nav[aria-label="Jump to play section"] .build-nav-label');
  await expect(rail.first()).toBeAttached();
  await expect(index(page).locator(".section-index-label")).toHaveText(await rail.allInnerTexts());
  await page.keyboard.press("Escape");

  await page.setViewportSize({ width: 1280, height: 900 });
  await expect(toggle(page)).toHaveCount(0);
});

test("rotation and large text keep the list inside the screen", async ({ page }) => {
  await openSample(page, "play", 390);
  await page.evaluate(() => {
    document.documentElement.style.fontSize = "24px";
  });
  await toggle(page).click();
  await page.setViewportSize({ width: 844, height: 390 });
  const box = await index(page).boundingBox();
  expect(box!.y + box!.height).toBeLessThanOrEqual(390);
  expect(box!.x).toBeGreaterThanOrEqual(0);
  await index(page).locator(".section-index-item").last().click();
  await expect(index(page)).toHaveCount(0);
});
