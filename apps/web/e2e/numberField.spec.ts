import { expect, test, type Page } from "@playwright/test";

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

/** A Fighter 2 (d10) with Con 10, on the Build tab. */
async function buildFighter(page: Page) {
  await page.goto("/");
  const classes = page.locator(".panel").filter({
    has: page.getByRole("heading", { name: "Classes" }),
  });
  await classes.getByRole("button", { name: "Fighter", exact: true }).click({ timeout: 20_000 });
  await classes.getByRole("button", { name: "Increase Fighter level" }).click();
}

const hitPoints = (page: Page) =>
  page.locator(".panel").filter({ has: page.getByRole("heading", { name: "Hit Points" }) });

test("a typed HP roll can't pass the Hit Die", async ({ page }) => {
  const errors = guard(page);
  await buildFighter(page);
  await page.getByRole("tab", { name: "Settings" }).click();
  await page.getByRole("button", { name: "Rolled", exact: true }).click();
  await page.getByRole("tab", { name: /^Build/ }).click();

  const panel = hitPoints(page);
  const roll = panel.getByLabel("HP roll for level 2", { exact: true });
  await expect(roll).toHaveValue("6");

  // Level 1 is always 10, so the maximum is 10 + the roll.
  await roll.fill("11");
  await roll.press("Enter");
  await expect(roll).toHaveValue("10");
  await expect(panel).toContainText("rolled · max 20");

  // Already at 10: the stored value doesn't change, the field still has to.
  await roll.fill("11");
  await roll.blur();
  await expect(roll).toHaveValue("10");

  await roll.fill("0");
  await roll.blur();
  await expect(roll).toHaveValue("1");
  await expect(panel).toContainText("rolled · max 11");

  await roll.fill("9");
  await roll.blur();
  await expect(roll).toHaveValue("9");
  await expect(panel).toContainText("rolled · max 19");

  await roll.press("ArrowUp");
  await expect(roll).toHaveValue("10");
  await roll.press("ArrowUp");
  await roll.blur();
  await expect(roll).toHaveValue("10");
  await expect(panel).toContainText("rolled · max 20");

  expect(errors).toEqual([]);
});

test("emptying Max HP goes back to the average, and tabbing past sets nothing", async ({
  page,
}) => {
  const errors = guard(page);
  await buildFighter(page);
  const panel = hitPoints(page);
  const max = panel.getByLabel("Max HP override", { exact: true });
  await expect(max).toHaveValue("16");

  await max.focus();
  await max.blur();
  await expect(panel).toContainText("using average");

  await max.fill("30");
  await max.blur();
  await expect(panel).toContainText("override active");

  await max.fill("");
  await max.blur();
  await expect(max).toHaveValue("16");
  await expect(panel).toContainText("using average");

  expect(errors).toEqual([]);
});

test("emptying the hero point cap goes back to the default", async ({ page }) => {
  const errors = guard(page);
  await page.goto("/");
  await page.getByRole("tab", { name: "Settings" }).click({ timeout: 20_000 });
  const cap = page.getByLabel("Hero point cap", { exact: true });
  await expect(cap).toHaveValue("3");

  await cap.fill("5");
  await cap.blur();
  await expect(page.getByRole("button", { name: "reset to 3" })).toBeVisible();

  await cap.fill("");
  await cap.blur();
  await expect(cap).toHaveValue("3");
  await expect(page.getByRole("button", { name: "reset to 3" })).toBeHidden();

  expect(errors).toEqual([]);
});
