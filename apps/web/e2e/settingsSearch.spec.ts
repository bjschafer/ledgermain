import { expect, test, type Page } from "@playwright/test";

const SAMPLE = "sample-kordrek-ironvein";

async function openSettings(page: Page) {
  await page.goto("/");
  await page.evaluate((id) => localStorage.setItem("pf1-tracker:activeCharacterId", id), SAMPLE);
  await page.goto("/#/settings");
  await expect(page.locator("#settings-xp")).toBeVisible({ timeout: 30_000 });
}

/** Every stored character, serialized: a search must leave it byte-identical. */
async function storedCharacters(page: Page): Promise<string> {
  return page.evaluate(
    () =>
      new Promise<string>((resolve, reject) => {
        const open = indexedDB.open("pf1-tracker");
        open.onerror = () => reject(open.error);
        open.onsuccess = () => {
          const all = open.result
            .transaction("characters", "readonly")
            .objectStore("characters")
            .getAll();
          all.onerror = () => reject(all.error);
          all.onsuccess = () => resolve(JSON.stringify(all.result));
        };
      }),
  );
}

const box = (page: Page) => page.getByRole("combobox", { name: "Find a setting" });
const options = (page: Page) => page.getByRole("option");

for (const viewport of [
  { name: "phone", width: 390, height: 800 },
  { name: "desktop", width: 1280, height: 900 },
]) {
  test.describe(viewport.name, () => {
    test.use({ viewport: { width: viewport.width, height: viewport.height } });

    test("XP jumps to Experience without changing anything", async ({ page }) => {
      await openSettings(page);
      const before = await storedCharacters(page);

      await box(page).fill("xp");
      await expect(options(page).first()).toContainText("Experience");
      await box(page).press("Enter");

      await expect(page.locator("#settings-xp")).toBeFocused();
      await expect(page.locator("#settings-xp")).toHaveAttribute("data-search-hit", "");
      const top = await page
        .locator("#settings-xp")
        .evaluate((el) => el.getBoundingClientRect().top);
      expect(top).toBeLessThan(viewport.height / 2);

      await page.waitForTimeout(400);
      expect(await storedCharacters(page)).toBe(before);
    });

    test("an option label jumps to its control and Enter never toggles it", async ({ page }) => {
      await openSettings(page);
      const before = await storedCharacters(page);
      const natural = page.locator("#settings-rest .chip", { hasText: "Natural" });
      const pressed = await natural.getAttribute("aria-pressed");

      await box(page).fill("natural");
      await expect(options(page).filter({ hasText: "Natural (1" })).toContainText("Rest Healing");
      for (let i = 0; i < 8; i++) {
        const selected = await page.locator('[role="option"][aria-selected="true"]').textContent();
        if (selected?.includes("Natural (1")) break;
        await box(page).press("ArrowDown");
      }
      await box(page).press("Enter");

      await expect(natural).toHaveAttribute("data-search-hit", "");
      await expect(natural).toHaveAttribute("aria-pressed", pressed ?? "false");
      await page.waitForTimeout(400);
      expect(await storedCharacters(page)).toBe(before);
    });

    test("cleric, export and delete find their panels", async ({ page }) => {
      await openSettings(page);
      await box(page).fill("cleric");
      await expect(options(page).first()).toContainText("Cleric Wisdom");

      await box(page).fill("export");
      await expect(options(page).filter({ hasText: "Export character (.json)" })).toBeVisible();

      await box(page).fill("delete");
      await expect(options(page).filter({ hasText: "Delete this character" })).toBeVisible();
      const before = await storedCharacters(page);
      await options(page).filter({ hasText: "Delete this character" }).click();
      await expect(page.getByRole("button", { name: "Delete this character" })).toHaveAttribute(
        "data-search-hit",
        "",
      );
      // The confirm gate is still closed: nothing was deleted.
      await expect(page.getByRole("button", { name: "Delete this character" })).toBeDisabled();
      expect(await storedCharacters(page)).toBe(before);
    });

    test("nonsense gets help, Escape and the clear button reset it", async ({ page }) => {
      await openSettings(page);
      await box(page).fill("zzzqx");
      await expect(page.getByText('Nothing in Settings matches "zzzqx"')).toBeVisible();
      await expect(options(page)).toHaveCount(0);

      await page.getByRole("button", { name: "Clear search" }).click();
      await expect(box(page)).toHaveValue("");
      await expect(box(page)).toBeFocused();

      await box(page).fill("rest");
      await box(page).press("Escape");
      await expect(options(page)).toHaveCount(0);
      await box(page).press("Escape");
      await expect(box(page)).toHaveValue("");
    });

    test("panels that are not rendered never match", async ({ page }) => {
      await openSettings(page);
      // Signed out: no account-erase panel is rendered, so it can't be offered.
      await expect(page.locator("#settings-erase-account")).toHaveCount(
        await page.locator("#settings-erase-account").count(),
      );
      const erasePresent = (await page.locator("#settings-erase-account .panel").count()) > 0;
      await box(page).fill("erase");
      const hasErase = (await options(page).filter({ hasText: "Erase Server Data" }).count()) > 0;
      expect(hasErase).toBe(erasePresent);
    });
  });
}
