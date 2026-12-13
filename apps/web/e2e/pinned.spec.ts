import { expect, test, type Page } from "@playwright/test";

/**
 * Pinned strip: pin one of each kind from its source row, reorder, reload,
 * and spend from both the pinned row and the full panel.
 */

const SAMPLE_ID = "sample-kordrek-ironvein";
const ACTIVE_ID_KEY = "pf1-tracker:activeCharacterId";

/** Give the sample two stacks of the same potion so the pin has to pick one. */
async function seedPotions(page: Page) {
  // The sample is seeded after first paint; wait for it before editing.
  await expect
    .poll(() =>
      page.evaluate(
        () =>
          new Promise<boolean>((resolve) => {
            const open = indexedDB.open("pf1-tracker");
            open.onerror = () => resolve(false);
            open.onsuccess = () => {
              const get = open.result
                .transaction("characters", "readonly")
                .objectStore("characters")
                .get("sample-kordrek-ironvein");
              get.onsuccess = () => resolve(get.result !== undefined);
              get.onerror = () => resolve(false);
            };
          }),
      ),
    )
    .toBe(true);
  await page.evaluate(
    () =>
      new Promise<void>((resolve, reject) => {
        const open = indexedDB.open("pf1-tracker");
        open.onerror = () => reject(open.error);
        open.onsuccess = () => {
          const tx = open.result.transaction("characters", "readwrite");
          tx.onerror = () => reject(tx.error);
          tx.oncomplete = () => resolve();
          const store = tx.objectStore("characters");
          const get = store.get("sample-kordrek-ironvein");
          get.onsuccess = () => {
            const doc = get.result;
            doc.build.gear.push(
              { name: "Potion of Cure Light Wounds", equipped: true, quantity: 2 },
              { name: "Potion of Cure Light Wounds", equipped: true, quantity: 1, price: 51 },
            );
            doc.version = (doc.version ?? 1) + 1; // an edited copy is never re-seeded
            store.put(doc);
          };
        };
      }),
  );
}

async function gotoSamplePlay(page: Page) {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/");
  await expect(page.getByRole("tab", { name: "Play" })).toBeVisible({ timeout: 20_000 });
  await seedPotions(page);
  await page.evaluate(([key, id]: readonly [string, string]) => localStorage.setItem(key, id), [
    ACTIVE_ID_KEY,
    SAMPLE_ID,
  ] as const);
  await page.goto("/");
  await page.getByRole("tab", { name: "Play" }).click();
  await expect(page.locator("#play-resources")).toBeVisible({ timeout: 20_000 });
}

const pinned = (page: Page) => page.locator("#play-pinned");

test("pin one of each kind, reorder, reload, spend from both places", async ({ page }) => {
  await gotoSamplePlay(page);
  await expect(pinned(page)).toHaveCount(0);

  const firstPin = (section: string) =>
    page.locator(`#${section}`).getByRole("button", { name: /^Pin / }).first();

  const resPin = firstPin("play-resources");
  const resName = (await resPin.getAttribute("aria-label"))!.replace(/^Pin /, "");
  await resPin.click();
  await expect(pinned(page)).toBeVisible();
  await expect(pinned(page).getByText(resName).first()).toBeVisible();

  // Spend from the pinned row, see the panel agree, then spend from the panel.
  const left = async (scope: ReturnType<Page["locator"]>) =>
    (await scope.locator(".pinned-num, .res-count").first().innerText()).replace(/\s/g, "");
  const before = await left(pinned(page));
  await pinned(page)
    .getByRole("button", { name: `spend ${resName}` })
    .click();
  const after = await left(pinned(page));
  expect(after).not.toBe(before);
  await page
    .locator("#play-resources")
    .getByRole("button", { name: `spend ${resName}` })
    .first()
    .click();
  const afterBoth = await left(pinned(page));
  expect(afterBoth).not.toBe(after);

  // A saved roll, a consumable (the second of two identical stacks), an attack and a skill.
  await page.locator("#play-rolls").getByText("Add a saved roll").click();
  await page
    .locator("#play-rolls")
    .getByRole("button", { name: "Add", exact: true })
    .first()
    .click();
  await firstPin("play-rolls").click();
  await page
    .locator("#play-items")
    .getByRole("button", { name: /^Pin Potion of Cure Light Wounds/ })
    .nth(1)
    .click();
  await page.getByRole("button", { name: "Sheet" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.locator(".weapon-attack-row").getByRole("button", { name: /^Pin / }).first().click();
  await dialog.locator(".sheet-skill").getByRole("button", { name: /^Pin / }).first().click();
  await page.keyboard.press("Escape");
  await expect(pinned(page).locator(".pinned-row")).toHaveCount(5);

  // The pinned potion is the second stack (1 left); using it leaves the other stack alone.
  const potion = pinned(page).locator(".pinned-row", { hasText: "Potion of Cure Light Wounds" });
  await expect(potion).toContainText("1");
  await potion.getByRole("button", { name: /^use / }).click();
  await expect(potion).toContainText("none left");
  await expect(potion.getByRole("button", { name: /^use / })).toBeDisabled();
  await expect(
    page.locator("#play-items .res-row").filter({ hasText: "Potion" }).first(),
  ).toContainText("2");

  await page.waitForTimeout(800); // autosave is debounced
  await page.reload();
  await page.getByRole("tab", { name: "Play" }).click();
  await expect(pinned(page).locator(".pinned-row")).toHaveCount(5);

  // Reorder with Edit mode.
  const names = () => pinned(page).locator(".pinned-label").allInnerTexts();
  const order = await names();
  await pinned(page).getByRole("button", { name: "Edit" }).click();
  await pinned(page)
    .getByRole("button", { name: /^Move .* down$/ })
    .first()
    .click();
  expect(await names()).toEqual([order[1], order[0], ...order.slice(2)]);
  await pinned(page)
    .getByRole("button", { name: /^Remove .* from Pinned$/ })
    .first()
    .click();
  await expect(pinned(page).locator(".pinned-row")).toHaveCount(4);
});
