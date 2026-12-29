import { expect, test, type Page } from "@playwright/test";

import { reload } from "./reload.js";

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
  await reload(page);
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
  await reload(page);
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

/**
 * Spell pins ride the Cast view's grouping. Kordrek already carries the exact
 * fixture: Cure Light Wounds twice with one spent (so the pin reads "1
 * left"), a domain Magic Weapon, and a seeded empowered CLW variant for the
 * metamagic case.
 */
test("spell pins track the prepared group across surfaces, reload and character switch", async ({
  page,
}) => {
  await gotoSamplePlay(page);

  await page.evaluate(() => {
    const { promise, resolve, reject } = Promise.withResolvers<void>();
    const open = indexedDB.open("pf1-tracker");
    open.onerror = () => reject(open.error);
    open.onsuccess = () => {
      const tx = open.result.transaction("characters", "readwrite");
      tx.onerror = () => reject(tx.error);
      tx.oncomplete = () => resolve();
      const get = tx.objectStore("characters").get("sample-kordrek-ironvein");
      get.onsuccess = () => {
        const doc = get.result;
        doc.live.spells.prepared.push({
          spellId: "xoc3vhg3btmfjauq",
          expended: false,
          metamagic: [{ slug: "empower-spell" }],
        });
        doc.version = (doc.version ?? 1) + 1;
        tx.objectStore("characters").put(doc);
      };
    };
    return promise;
  });
  await reload(page);
  await page.getByRole("tab", { name: "Play" }).click();

  const spells = page.locator("#play-spells");
  await expect(spells).toBeVisible();
  const prepRow = (name: string) =>
    spells
      .locator(".prep-row")
      .filter({ has: page.locator(".prep-name", { hasText: new RegExp(`^${name}$`) }) })
      .first();

  // The plain group: two copies, one already spent.
  await expect(prepRow("Cure Light Wounds").locator(".prep-ready-count")).toContainText(
    "1/2 ready",
  );

  const pinRow = (label: string | RegExp) =>
    pinned(page)
      .locator(".pinned-row")
      .filter({ has: page.locator(".pinned-label", { hasText: label }) })
      .first();
  const clwPin = pinRow(/^Cure Light Wounds$/);
  const mwPin = pinRow(/^Magic Weapon$/);
  const variantPin = pinRow("Cure Light Wounds (Empower Spell)");

  // Pin the plain group, a domain slot, and a metamagic variant.
  await spells.getByRole("button", { name: "Pin Cure Light Wounds", exact: true }).click();
  await spells.getByRole("button", { name: "Pin Magic Weapon", exact: true }).click();
  await spells
    .getByRole("button", { name: "Pin Cure Light Wounds (Empower Spell)", exact: true })
    .click();

  await expect(clwPin).toContainText("1 left");

  // Cast from the pin: both surfaces agree, and the spell's other pinned
  // variants and neighbours are untouched.
  await clwPin.getByRole("button", { name: "cast Cure Light Wounds" }).click();
  await expect(clwPin).toContainText("none left");
  await expect(clwPin.getByRole("button", { name: "cast Cure Light Wounds" })).toBeDisabled();
  await expect(prepRow("Cure Light Wounds").locator(".prep-ready-count")).toContainText(
    "0/2 ready",
  );
  await expect(mwPin).toContainText("1 left");

  // Reload: all three spell pins survive with their live counts.
  await page.waitForTimeout(800); // autosave is debounced
  await reload(page);
  await page.getByRole("tab", { name: "Play" }).click();
  await expect(pinned(page).locator(".pinned-row")).toHaveCount(3);
  await expect(pinned(page).locator(".pinned-row").filter({ hasText: "none left" })).toHaveCount(1);

  // Switch to the blank character and back: the pins are per-character.
  const switchTo = async (name: string) => {
    await page.locator(".char-switcher-trigger").click();
    await page.locator(".char-switcher-list").getByRole("option").filter({ hasText: name }).click();
  };
  await switchTo("New Adventurer");
  await expect(pinned(page)).toHaveCount(0);
  await switchTo("Kordrek Ironvein");
  await expect(pinned(page).locator(".pinned-row")).toHaveCount(3);

  // The variant pin still has its own copy to spend, and spending it never
  // touches the plain group's spent copies.
  await expect(variantPin).toContainText("1 left");
  await variantPin.getByRole("button", { name: /^Cast / }).click();
  await expect(variantPin).toContainText("none left");
  await expect(variantPin.getByRole("button", { name: /^Cast / })).toBeDisabled();
});
