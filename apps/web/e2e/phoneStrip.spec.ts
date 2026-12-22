import { expect, type Page, test } from "@playwright/test";

/**
 * The phone stat strip as a set of controls: a hit taken from the middle of the
 * spell list, and a breakdown opened without going to the sheet.
 */
test.use({ viewport: { width: 390, height: 844 } });

const benign = (t: string) =>
  /fonts\.(googleapis|gstatic)|favicon|net::ERR_|Failed to load resource/i.test(t);

function guard(page: Page) {
  const errors: string[] = [];
  page.on("console", (msg) => {
    if (msg.type() === "error" && !benign(msg.text())) errors.push(msg.text());
  });
  page.on("pageerror", (err) => errors.push(err.message));
  return errors;
}

const strip = (page: Page) => page.getByRole("group", { name: "Key stats" });

/** The sample cleric in Play: 34 of 48 HP, AC 19. */
async function openSampleInPlay(page: Page) {
  await page.goto("/");
  await expect(page.getByRole("tab", { name: /^Build/ })).toHaveAttribute("aria-selected", "true", {
    timeout: 20_000,
  });
  await page.locator(".char-switcher-trigger").click();
  await page.getByRole("option", { name: /Kordrek Ironvein sample/ }).click();
  await page.getByRole("tab", { name: "Play" }).click();
  await expect(strip(page).getByRole("button", { name: /^HP 34\/48/ })).toBeVisible();
}

test("tapping HP takes damage without leaving the spell list, and Undo takes it back", async ({
  page,
}) => {
  const errors = guard(page);
  await openSampleInPlay(page);
  const spell = page.getByRole("button", { name: "Cast Divine Favor", exact: true }).last();
  await spell.scrollIntoViewIfNeeded();
  const scrollY = await page.evaluate(() => window.scrollY);
  expect(scrollY).toBeGreaterThan(0);

  await strip(page)
    .getByRole("button", { name: /^HP 34\/48/ })
    .click();
  const dialog = page.getByRole("dialog", { name: "Hit Points" });
  // Ready to type: a hit is one number and one tap.
  await expect(dialog.getByLabel("Amount", { exact: true })).toBeFocused();
  await page.keyboard.type("12");
  await dialog.getByRole("button", { name: "Damage", exact: true }).click();

  await expect(dialog).toHaveCount(0);
  await expect(strip(page).getByRole("button", { name: /^HP 22\/48/ })).toBeVisible();
  expect(await page.evaluate(() => window.scrollY)).toBe(scrollY);

  // The toast's, not the session log's own Undo further down the page.
  await page.getByRole("status").getByRole("button", { name: "Undo" }).click();
  await expect(strip(page).getByRole("button", { name: /^HP 34\/48/ })).toBeVisible();
  expect(errors).toEqual([]);
});

test("tapping AC or a save shows its breakdown, and Escape returns to the strip", async ({
  page,
}) => {
  const errors = guard(page);
  await openSampleInPlay(page);

  const ac = strip(page).getByRole("button", { name: /^AC 19/ });
  await ac.click();
  const armor = page.getByRole("dialog", { name: "Armor Class" });
  await expect(armor.getByText("Chainmail")).toBeVisible();
  await expect(armor.getByText("Heavy Steel Shield")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(armor).toHaveCount(0);
  await expect(ac).toBeFocused();

  await strip(page)
    .getByRole("button", { name: /^Will \+9/ })
    .click();
  const will = page.getByRole("dialog", { name: "Will save" });
  await expect(will.getByText("Ability (wis)")).toBeVisible();
  await expect(will.getByText("Cloak of Resistance +1")).toBeVisible();
  expect(errors).toEqual([]);
});

test("in Build, HP opens its breakdown and offers no damage", async ({ page }) => {
  const errors = guard(page);
  await openSampleInPlay(page);
  await page.getByRole("tab", { name: /^Build/ }).click();
  await strip(page).getByRole("button", { name: /^HP/ }).click();
  const dialog = page.getByRole("dialog", { name: "Hit Points" });
  await expect(dialog.getByText("Where it comes from")).toBeVisible();
  await expect(dialog.getByRole("button", { name: "Damage", exact: true })).toHaveCount(0);
  expect(errors).toEqual([]);
});

test("a castable spell keeps Cast beside its name, and the name opens its details", async ({
  page,
}) => {
  const errors = guard(page);
  await openSampleInPlay(page);
  const row = page.getByRole("group", { name: "Align Weapon", exact: true });
  const name = row.getByRole("button", { name: "Align Weapon details" });
  const cast = row.getByRole("button", { name: "Cast Align Weapon", exact: true });

  const [nameBox, castBox] = [(await name.boundingBox())!, (await cast.boundingBox())!];
  expect(nameBox.y).toBeLessThan(castBox.y + castBox.height);
  expect(castBox.y).toBeLessThan(nameBox.y + nameBox.height);

  await expect(name).toHaveAttribute("aria-expanded", "false");
  await expect(row.getByText("Duration")).toHaveCount(0);
  await name.click();
  await expect(name).toHaveAttribute("aria-expanded", "true");
  await expect(row.getByText("Duration")).toBeVisible();
  expect(errors).toEqual([]);
});
