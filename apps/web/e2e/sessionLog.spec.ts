import { expect, test, type Page } from "@playwright/test";

import { reload } from "./reload.js";

/**
 * The player-polish pieces that only exist once the real app is running: the
 * session log filling itself from taps elsewhere in the tracker (including the
 * panels that are not the HP one, and the New Day that gets a single line for
 * everything it moves), undo walking back more than one of them and nothing
 * the log didn't record, and the level-up toast's jump landing on a build
 * section that actually has something outstanding.
 */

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

function sealValue(page: Page, label: string) {
  return page.locator(".seal", { hasText: label }).locator(".seal-value");
}

async function gotoPlay(page: Page) {
  await page.goto("/");
  await expect(sealValue(page, "Armor Class")).toBeVisible({ timeout: 15_000 });
  await page.getByRole("tab", { name: "Play" }).click();
}

/**
 * Take a fighter to 2nd. Picking the FIRST class is character creation and
 * stays quiet on purpose (`useCharacter.ts`), so the toast under test only
 * appears on the level after that.
 */
async function levelUpFighter(page: Page) {
  await page.goto("/");
  await expect(sealValue(page, "Armor Class")).toBeVisible({ timeout: 15_000 });
  await page.getByRole("tab", { name: "Build" }).click();
  const classes = page.locator(".panel", { hasText: "Classes" }).first();
  await classes.getByRole("button", { name: "Fighter", exact: true }).click();
  // The class-level field is stepper-only (NumberField `readOnly`), so 2nd
  // level is a click on its Increase button.
  await classes.getByRole("button", { name: "Increase Fighter level" }).first().click();
}

const logRows = (page: Page) => page.locator(".session-log-row");

test("the session log records damage and conditions, and undo walks back through them", async ({
  page,
}) => {
  const { consoleErrors, pageErrors } = guard(page);
  await gotoPlay(page);

  // Nothing has happened yet, so the panel isn't there at all.
  await expect(page.locator(".session-log")).toHaveCount(0);

  const hp = page.locator(".hp-big");
  const startHp = Number((await hp.innerText()).split("/")[0]!.trim());

  const amount = page.getByLabel("Amount");
  const damage = page.getByRole("button", { name: "Damage", exact: true });

  await amount.fill("3");
  await damage.click();
  await amount.fill("4");
  await damage.click();
  await page.getByRole("button", { name: "Prone" }).click();

  const log = page.locator("#play-log");
  await log.scrollIntoViewIfNeeded();
  await expect(logRows(page)).toHaveCount(3);
  // Newest first.
  await expect(logRows(page).first()).toContainText("Became Prone");
  await expect(logRows(page).nth(1)).toContainText("Took 4 damage");
  await expect(logRows(page).nth(2)).toContainText("Took 3 damage");

  await expect(hp).toContainText(String(startHp - 7));

  // Two damage taps used to leave only the second one undoable. Each press of
  // the log's Undo walks back one more step: the condition, then the 4, then
  // the 3, back to where the fight started.
  // Scoped to the panel: the damage toast is still up and carries its own Undo.
  const undo = page.locator("#play-log").getByRole("button", { name: "Undo" });
  // Each step takes its own line back out of the log with it.
  await undo.click();
  await expect(page.getByRole("button", { name: "Prone" })).not.toHaveClass(/active/);
  await expect(logRows(page)).toHaveCount(2);
  await expect(logRows(page).first()).toContainText("Took 4 damage");
  await undo.click();
  await expect(hp).toContainText(String(startHp - 3));
  await expect(logRows(page)).toHaveCount(1);
  await expect(logRows(page).first()).toContainText("Took 3 damage");
  await undo.click();
  await expect(hp).toContainText(String(startHp));
  // Last line gone, so the panel (and its Undo) hides like any empty panel.
  await expect(page.locator(".session-log")).toHaveCount(0);

  expect(pageErrors, pageErrors.join("\n")).toEqual([]);
  expect(consoleErrors, consoleErrors.join("\n")).toEqual([]);
});

test("undo walks back only what the log recorded, leaving edits made in between", async ({
  page,
}) => {
  const { consoleErrors, pageErrors } = guard(page);
  await gotoPlay(page);

  const hp = page.locator(".hp-big");
  const startHp = Number((await hp.innerText()).split("/")[0]!.trim());
  await page.getByLabel("Amount").fill("2");
  await page.getByRole("button", { name: "Damage", exact: true }).click();
  await expect(hp).toContainText(String(startHp - 2));

  // A rename writes no log line, so it is not an undo step of its own.
  await page.getByRole("tab", { name: "Build" }).click();
  const name = page.getByLabel("Character name");
  await name.fill("Undo Survivor");
  await page.getByRole("tab", { name: "Play" }).click();

  await page.locator("#play-log").getByRole("button", { name: "Undo" }).click();
  await expect(hp).toContainText(String(startHp));
  await expect(page.locator(".session-log")).toHaveCount(0);

  await page.getByRole("tab", { name: "Build" }).click();
  await expect(name).toHaveValue("Undo Survivor");

  expect(pageErrors, pageErrors.join("\n")).toEqual([]);
  expect(consoleErrors, consoleErrors.join("\n")).toEqual([]);
});

test("a round is a marker undo steps over, and the line undo takes next is marked", async ({
  page,
}) => {
  const { consoleErrors, pageErrors } = guard(page);
  await gotoPlay(page);

  const hp = page.locator(".hp-big");
  const startHp = Number((await hp.innerText()).split("/")[0]!.trim());
  await page.getByLabel("Amount").fill("3");
  await page.getByRole("button", { name: "Damage", exact: true }).click();
  await page.getByRole("button", { name: "Prone" }).click();
  await page.getByRole("button", { name: "Advance round" }).click();

  const log = page.locator("#play-log");
  await log.scrollIntoViewIfNeeded();
  const divider = log.locator(".session-log-divider");
  await expect(divider).toHaveText("Round 2");
  await expect(logRows(page)).toHaveCount(2);
  // The round never moved Prone, so Prone is still what Undo takes next.
  const marked = log.locator(".session-log-row--undo-next");
  await expect(marked).toContainText("Became Prone");

  const undo = log.getByRole("button", { name: "Undo" });
  await undo.click();
  await expect(page.getByRole("button", { name: "Prone" })).not.toHaveClass(/active/);
  await expect(marked).toContainText("Took 3 damage");
  await undo.click();
  await expect(hp).toContainText(String(startHp));

  // Both lines are gone; the marker stays, and so does the round it marks.
  await expect(logRows(page)).toHaveCount(0);
  await expect(divider).toHaveText("Round 2");
  await expect(undo).toBeDisabled();
  await expect(page.getByRole("button", { name: "Advance round" })).toBeVisible();
  await expect(page.locator(".round-now")).toContainText("2");

  expect(pageErrors, pageErrors.join("\n")).toEqual([]);
  expect(consoleErrors, consoleErrors.join("\n")).toEqual([]);
});

test("the log survives a reload, and Clear forgets it", async ({ page }) => {
  await gotoPlay(page);

  await page.getByLabel("Amount").fill("5");
  await page.getByRole("button", { name: "Damage", exact: true }).click();
  await page.locator("#play-log").scrollIntoViewIfNeeded();
  await expect(logRows(page)).toHaveCount(1);

  await reload(page);
  await expect(sealValue(page, "Armor Class")).toBeVisible({ timeout: 15_000 });
  await page.getByRole("tab", { name: "Play" }).click();
  await page.locator("#play-log").scrollIntoViewIfNeeded();
  await expect(logRows(page)).toHaveCount(1);
  await expect(logRows(page).first()).toContainText("Took 5 damage");

  await page.getByRole("button", { name: "Clear" }).click();
  await expect(page.locator(".session-log")).toHaveCount(0);
});

test("levelling up offers a jump to the first thing left to spend", async ({ page }) => {
  const { consoleErrors, pageErrors } = guard(page);
  await levelUpFighter(page);

  // The celebratory toast carries the jump.
  const spend = page.getByRole("button", { name: "Spend it" });
  await expect(spend).toBeVisible();
  await spend.click();

  // Lands on the topmost section that is actually flagged as outstanding. For
  // a 2nd-level fighter with no race picked that is Race: the review counts a
  // missing race as an outstanding decision and it sits above Skills (ranks
  // arrive every level, the 4th-level ability increase has not happened yet,
  // and Feats sits below Skills). Gold/warn only: the dim Traits badge is
  // informational, and deliberately not somewhere a level-up sends anyone.
  const flagged = page.locator(".build-nav-item", {
    has: page.locator(".build-nav-badge--gold, .build-nav-badge--warn"),
  });
  await expect(flagged.first()).toContainText("Race");
  await expect(page.locator("#section-race")).toBeInViewport();
  // The skills ranks the level just earned are flagged one chip down.
  await expect(flagged.nth(1)).toContainText("Skills");

  expect(pageErrors, pageErrors.join("\n")).toEqual([]);
  expect(consoleErrors, consoleErrors.join("\n")).toEqual([]);
});

test("the log records more than hit points, and a rest writes one line for the whole day", async ({
  page,
}) => {
  const { consoleErrors, pageErrors } = guard(page);
  await gotoPlay(page);

  await page.getByLabel("Amount").fill("5");
  await page.getByRole("button", { name: "Damage", exact: true }).click();

  // An affliction is not a hit point, and used to go by without a line.
  const afflictions = page.locator(".panel", { hasText: "Afflictions" }).first();
  await afflictions.scrollIntoViewIfNeeded();
  // Afflictions ships collapsed (`defaultCollapsed`).
  const caret = afflictions.locator(".panel-caret-btn");
  if ((await caret.getAttribute("aria-expanded")) === "false") await caret.click();
  await afflictions.getByLabel("Points", { exact: true }).fill("4");
  await afflictions.getByRole("button", { name: "Add 4 Strength damage" }).click();

  await page.locator("#play-log").scrollIntoViewIfNeeded();
  await expect(logRows(page).first()).toContainText("Took 4 Strength damage");

  // A New Day moves half of the live state at once and gets one line for it,
  // not one per field it touched.
  const rowsBefore = await logRows(page).count();
  await page.getByRole("button", { name: "New day" }).click();
  await expect(logRows(page)).toHaveCount(rowsBefore + 1);
  await expect(logRows(page).first()).toContainText("New day");

  expect(pageErrors, pageErrors.join("\n")).toEqual([]);
  expect(consoleErrors, consoleErrors.join("\n")).toEqual([]);
});

test("Cast on self logs the slot and the effect as one step that undo takes back together", async ({
  page,
}) => {
  const { consoleErrors, pageErrors } = guard(page);
  await page.goto("/");
  await expect(sealValue(page, "Armor Class")).toBeVisible({ timeout: 15_000 });
  await page.evaluate(() =>
    localStorage.setItem("pf1-tracker:activeCharacterId", "sample-kordrek-ironvein"),
  );
  await reload(page);
  await expect(sealValue(page, "Armor Class")).not.toHaveText("10", { timeout: 20_000 });
  await page.getByRole("tab", { name: "Play" }).click();

  const row = page
    .locator(".prep-row")
    .filter({ has: page.locator(".prep-name", { hasText: /^Divine Favor$/ }) })
    .first();
  await row.getByRole("button", { name: "Cast on self: Divine Favor" }).click();
  await expect(row.getByRole("button", { name: "End buff: Divine Favor" })).toBeVisible();
  await expect(row).toHaveClass(/is-expended/);

  // One tap, one line: the slot and the effect are a single transaction.
  await page.locator("#play-log").scrollIntoViewIfNeeded();
  await expect(logRows(page)).toHaveCount(1);
  await expect(logRows(page).first()).toContainText("Divine Favor");

  await page.locator("#play-log").getByRole("button", { name: "Undo" }).click();
  await expect(row).not.toHaveClass(/is-expended/);
  await expect(row.getByRole("button", { name: "Cast on self: Divine Favor" })).toBeVisible();
  await expect(row.getByRole("button", { name: "End buff: Divine Favor" })).toHaveCount(0);
  await expect(page.locator(".session-log")).toHaveCount(0);

  expect(pageErrors, pageErrors.join("\n")).toEqual([]);
  expect(consoleErrors, consoleErrors.join("\n")).toEqual([]);
});
