import { expect, test, type Page } from "@playwright/test";

import { reload } from "./reload.js";

/**
 * The ability-score draft preview (#258): typing a new base score shows the
 * sheet's before/after block under the grid before anything is committed, and
 * blur remains the only commit.
 */

const SAMPLE_ID = "sample-kordrek-ironvein";
const ACTIVE_ID_KEY = "pf1-tracker:activeCharacterId";

const benign = (t: string) =>
  /fonts\.(googleapis|gstatic)|favicon|net::ERR_|Failed to load resource/i.test(t);

function guard(page: Page) {
  const consoleErrors: string[] = [];
  const pageErrors: string[] = [];
  page.on("console", (msg) => {
    if (msg.type() === "error" && !benign(msg.text())) consoleErrors.push(msg.text());
  });
  page.on("pageerror", (err) => pageErrors.push(err.message));
  return { consoleErrors, pageErrors };
}

const acValue = (page: Page) =>
  page.locator(".seal", { hasText: "Armor Class" }).locator(".seal-value");

/** Point the store at Kordrek, who carries an active Bull's Strength. */
async function gotoSampleBuild(page: Page) {
  await page.goto("/");
  await expect(acValue(page)).toBeVisible({ timeout: 20_000 });
  await page.evaluate(([key, id]) => localStorage.setItem(key, id), [
    ACTIVE_ID_KEY,
    SAMPLE_ID,
  ] as const);
  await reload(page);
  await expect(acValue(page)).not.toHaveText("10", { timeout: 20_000 });
  await page.getByRole("tab", { name: "Build" }).click();
}

test("an uncommitted ability draft previews the sheet; blur commits it (#258)", async ({
  page,
}) => {
  const { consoleErrors, pageErrors } = guard(page);
  await gotoSampleBuild(page);

  const abilities = page.locator(".panel").filter({
    has: page.getByRole("heading", { name: "Ability Scores" }),
  });
  const str = abilities.getByRole("spinbutton", { name: "STR base score" });
  const strMod = page.locator(".ability-strip .ability-pip").first().locator(".ap-mod");
  await expect(str).toHaveValue("14");
  await expect(strMod).toContainText("+4");

  await str.fill("16");
  const preview = abilities.locator(".delta");
  await expect(preview).toBeVisible();
  await expect(preview).toContainText("with current buffs and conditions");
  await expect(preview).toContainText("STR");
  // Base 14 -> 16, plus the active Bull's Strength +4.
  await expect(preview).toContainText("18 → 20");
  await expect(preview).toContainText("mod +4 → +5");
  // Still uncommitted: the sheet has not moved.
  await expect(strMod).toContainText("+4");

  // Blur is the commit; the draft block goes away and the sheet follows.
  await page.keyboard.press("Tab");
  await expect(preview).toHaveCount(0);
  await expect(str).toHaveValue("16");
  await expect(strMod).toContainText("+5");

  expect(pageErrors, pageErrors.join("\n")).toEqual([]);
  expect(consoleErrors, consoleErrors.join("\n")).toEqual([]);
});
