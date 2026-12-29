import { expect, test, type Page } from "@playwright/test";

import { reload } from "./reload.js";

/**
 * The half of `model/appLocation` that only exists in a live browser: the URL
 * fragment actually being written, a reload landing where you left off, and a
 * pasted deep link opening the right tab. The parsing itself is pinned in
 * `test/appLocation.test.ts`.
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

// The seal renders before the active mode's lazy chunk lands. Navigating while
// that chunk is in flight makes Firefox reject the aborted module load, which
// the error boundary logs as a crash.
async function waitForSheet(page: Page) {
  await expect(
    page.locator(".seal", { hasText: "Armor Class" }).locator(".seal-value"),
  ).toBeVisible({ timeout: 15_000 });
  await expect(page.locator(".state-screen")).toHaveCount(0, { timeout: 15_000 });
}

async function bootApp(page: Page, path = "/") {
  await page.goto(path);
  await waitForSheet(page);
}

test("the tab you're on survives a reload", async ({ page }) => {
  const { consoleErrors, pageErrors } = guard(page);

  await bootApp(page);
  await expect(page.getByRole("tab", { name: /^Build/ })).toHaveAttribute("aria-selected", "true");

  await page.getByRole("tab", { name: "Play" }).click();
  await expect(page).toHaveURL(/#\/play/);

  await reload(page);
  await waitForSheet(page);
  await expect(page.getByRole("tab", { name: "Play" })).toHaveAttribute("aria-selected", "true");

  expect(consoleErrors, consoleErrors.join("\n")).toEqual([]);
  expect(pageErrors, pageErrors.join("\n")).toEqual([]);
});

test("a tab clicked the instant the character appears stays open", async ({ page }) => {
  // A mutation callback lands after React commits the default tab but before the
  // effect that records it, the narrowest moment a click can arrive.
  await page.addInitScript(() => {
    const observer = new MutationObserver(() => {
      if (!document.querySelector("#mode-tab-build[aria-selected=true]")) return;
      observer.disconnect();
      document.getElementById("mode-tab-settings")!.click();
    });
    observer.observe(document, { attributes: true, childList: true, subtree: true });
  });

  await bootApp(page);
  await expect(page.getByRole("tab", { name: /^Settings/ })).toHaveAttribute(
    "aria-selected",
    "true",
  );
  await expect(page).toHaveURL(/#\/settings/);
});

test("a fresh load of a built character opens on Play", async ({ page }) => {
  const { consoleErrors, pageErrors } = guard(page);

  await bootApp(page);
  await page.evaluate(() =>
    localStorage.setItem("pf1-tracker:activeCharacterId", "sample-kordrek-ironvein"),
  );
  // A fresh load, not a reload: the first load wrote `#/build` into the URL.
  await bootApp(page);
  await expect(page.getByRole("tab", { name: "Play" })).toHaveAttribute("aria-selected", "true");
  await expect(page).toHaveURL(/#\/play/);

  expect(consoleErrors, consoleErrors.join("\n")).toEqual([]);
  expect(pageErrors, pageErrors.join("\n")).toEqual([]);
});

test("the mode tabs can be browsed and opened with the keyboard", async ({ page }) => {
  const { consoleErrors, pageErrors } = guard(page);
  await bootApp(page);

  const build = page.getByRole("tab", { name: /^Build/ });
  const play = page.getByRole("tab", { name: "Play" });
  const settings = page.getByRole("tab", { name: /^Settings/ });

  await build.focus();
  await page.keyboard.press("ArrowLeft");
  await expect(settings).toBeFocused();
  await page.keyboard.press("ArrowLeft");
  await expect(play).toBeFocused();
  await expect(page.getByRole("tabpanel", { name: /^Build/ })).toBeVisible();
  await page.keyboard.press("Enter");
  await expect(
    page.getByRole("tabpanel", { name: "Play" }).getByRole("textbox", { name: "Amount" }),
  ).toBeVisible();
  await expect(page).toHaveURL(/#\/play/);

  expect(consoleErrors, consoleErrors.join("\n")).toEqual([]);
  expect(pageErrors, pageErrors.join("\n")).toEqual([]);
});

test("a section deep link opens its tab and scrolls to it", async ({ page }) => {
  const { consoleErrors, pageErrors } = guard(page);

  await bootApp(page, "/#/settings/settings-coverage");
  await expect(page.getByRole("tab", { name: /^Settings/ })).toHaveAttribute(
    "aria-selected",
    "true",
  );

  // Restored, not merely rendered: the anchor is near the top of the viewport
  // rather than wherever a fresh load would have left it.
  const top = await page
    .locator("#settings-coverage")
    .evaluate((el) => el.getBoundingClientRect().top);
  expect(top).toBeLessThan(200);

  expect(consoleErrors, consoleErrors.join("\n")).toEqual([]);
  expect(pageErrors, pageErrors.join("\n")).toEqual([]);
});

test("the whats-new alias lands on the What's New panel", async ({ page }) => {
  const { consoleErrors, pageErrors } = guard(page);

  await bootApp(page, "/#/whats-new");
  await expect(page.getByRole("tab", { name: /^Settings/ })).toHaveAttribute(
    "aria-selected",
    "true",
  );

  const panel = page.locator("section.panel").filter({
    has: page.getByRole("heading", { name: "What's New" }),
  });
  await expect(panel.locator("li").first()).toBeVisible();
  await expect(panel.getByRole("button", { name: /Copy link to What's New/ })).toBeVisible();

  expect(consoleErrors, consoleErrors.join("\n")).toEqual([]);
  expect(pageErrors, pageErrors.join("\n")).toEqual([]);
});

test("the masthead links out to the reference site in a new tab", async ({ page }) => {
  await bootApp(page);

  const link = page.getByRole("link", { name: "Reference site" });
  await expect(link).toBeVisible();
  await expect(link).toHaveAttribute("target", "_blank");
  await expect(link).toHaveAttribute("rel", /noopener/);
  await expect(link).toHaveAttribute("href", /^https?:\/\/.+/);
});

// --- section rail: active chip vs. the sticky header ------------------------

const PLAY_RAIL = 'nav[aria-label="Jump to play section"]';
const SETTINGS_RAIL = 'nav[aria-label="Jump to settings section"]';
const BUILD_RAIL = 'nav[aria-label="Jump to build section"]';

async function openSampleOn(page: Page, hash: string) {
  await bootApp(page);
  await page.evaluate(() =>
    localStorage.setItem("pf1-tracker:activeCharacterId", "sample-kordrek-ironvein"),
  );
  await bootApp(page, hash);
}

interface RailState {
  /** Bottom of the sticky chrome over the page; 0 when the rail is a side column. */
  headerBottom: number;
  /** Ids of the chips marked both `.active` and `aria-current`, plus any disagreement. */
  activeChips: string[];
  activeId: string;
  activeTop: number;
  nextTop: number | null;
  atEnd: boolean;
  offsetVar: number;
  /** Viewport top of the expected section, when one was given. */
  targetTop: number | null;
}

async function railState(
  page: Page,
  railSelector: string,
  anchorSelector: string,
  expectedId?: string,
) {
  return page.evaluate(
    ([rail, anchors, target]): RailState => {
      const nav = document.querySelector(rail)!;
      const header = nav.closest(".mobile-build-header") ?? nav;
      const narrow = getComputedStyle(header).position === "sticky" && header.clientWidth > 300;
      const labels = [...nav.querySelectorAll<HTMLElement>(".build-nav-item")];
      const current = labels.filter((b) => b.getAttribute("aria-current") === "true");
      const classed = labels.filter((b) => b.classList.contains("active"));
      const sections = [...document.querySelectorAll<HTMLElement>(anchors)].filter((el) =>
        el.querySelector(".panel"),
      );
      const names = sections.map((s) => s.dataset.navLabel ?? s.id);
      const chipName = (b: HTMLElement) =>
        b.querySelector(".build-nav-label")?.textContent?.trim() ?? "";
      const activeChip = current[0];
      const index = activeChip ? names.indexOf(chipName(activeChip)) : -1;
      const active = sections[index];
      const next = sections[index + 1];
      return {
        headerBottom: narrow
          ? (parseFloat(getComputedStyle(header).top) || 0) + header.getBoundingClientRect().height
          : 0,
        activeChips: [
          ...new Set(
            [...current, ...classed].map(
              (b) => `${chipName(b)}:${current.includes(b)}${classed.includes(b)}`,
            ),
          ),
        ],
        activeId: active?.id ?? "",
        activeTop: active?.getBoundingClientRect().top ?? NaN,
        nextTop: next ? next.getBoundingClientRect().top : null,
        atEnd:
          window.scrollY > 0 &&
          window.scrollY + window.innerHeight >= document.documentElement.scrollHeight - 2,
        offsetVar: parseFloat(
          getComputedStyle(document.documentElement).getPropertyValue("--section-scroll-offset"),
        ),
        targetTop: target
          ? (document.getElementById(target)?.getBoundingClientRect().top ?? null)
          : null,
      };
    },
    [railSelector, anchorSelector, expectedId ?? null] as const,
  );
}

/** The section marked active is the one at the reading line, and highlight and aria-current agree. */
async function expectReadingLine(page: Page, rail: string, anchors: string, expectedId?: string) {
  // Poll on the hook's own outputs rather than a fixed settle: under load
  // Firefox can sit still between the tap and the first frame of the smooth
  // scroll, so a stability heuristic alone can observe the pre-jump page.
  await expect
    .poll(
      async () => {
        const state = await railState(page, rail, anchors, expectedId);
        const positionOk =
          state.atEnd ||
          (state.activeTop <= state.headerBottom + 16 &&
            (state.nextTop === null || state.nextTop > state.headerBottom + 8));
        // A jump is only over once the target sits on the reading line
        // (the hook's own 2px tolerance; browsers snap scroll positions to
        // whole pixels, so sub-pixel offsets are normal).
        const landedOk =
          expectedId === undefined ||
          (state.targetTop !== null && Math.abs(state.targetTop - state.offsetVar) <= 2);
        return {
          chips: state.activeChips,
          positionOk,
          landedOk,
          idOk: expectedId === undefined || state.activeId === expectedId,
        };
      },
      { timeout: 10_000 },
    )
    .toMatchObject({
      chips: [expect.stringMatching(/:truetrue$/)],
      positionOk: true,
      landedOk: true,
      idOk: true,
    });
  // The active chip is kept inside the rail's own scroll area, clear of the
  // control pinned to the rail's start.
  await expect
    .poll(() =>
      page.evaluate((r) => {
        const nav = document.querySelector(r)!.getBoundingClientRect();
        const chipEl = document.querySelector(`${r} [aria-current="true"]`);
        if (!chipEl) return false;
        const chip = chipEl.getBoundingClientRect();
        const lead = document.querySelector(`${r} [data-nav-lead]`);
        const leadRight = lead ? lead.getBoundingClientRect().right : nav.left;
        return (
          chip.left >= leadRight - 1 &&
          chip.right <= nav.right + 1 &&
          chip.top >= nav.top - 1 &&
          chip.bottom <= nav.bottom + 1
        );
      }, rail),
    )
    .toBe(true);
  const final = await railState(page, rail, anchors);
  expect(
    final.activeChips,
    "exactly one chip is active, in both class and aria-current",
  ).toHaveLength(1);
  expect(final.activeChips[0]).toMatch(/:truetrue$/);
  return final;
}

async function tapChip(page: Page, rail: string, label: string) {
  await page
    .locator(`${rail} .build-nav-item`)
    .filter({ has: page.locator(".build-nav-label", { hasText: new RegExp(`^${label}$`) }) })
    .click();
}

const PLAY_ANCHORS = ".tracker-col [data-nav-label]";
const BUILD_ANCHORS = ".build-col [id^='section-']";

/** The Build rail's active chip, its hash, and where the target sits, read as one frame. */
async function buildState(page: Page, id: string) {
  return page.evaluate(
    ([rail, target]) => {
      const nav = document.querySelector(rail)!;
      const label = (b: HTMLElement) =>
        b.querySelector(".build-nav-label")?.textContent?.trim() ?? "";
      const el = document.getElementById(target);
      return {
        current: [...nav.querySelectorAll<HTMLElement>('[aria-current="true"]')].map(label),
        classed: [...nav.querySelectorAll<HTMLElement>(".build-nav-item.active")].map(label),
        hash: window.location.hash,
        top: el?.getBoundingClientRect().top ?? null,
        line: parseFloat(
          getComputedStyle(document.documentElement).getPropertyValue("--section-scroll-offset"),
        ),
        atEnd:
          window.scrollY > 0 &&
          window.scrollY + window.innerHeight >= document.documentElement.scrollHeight - 2,
      };
    },
    [BUILD_RAIL, id] as const,
  );
}

for (const viewport of [
  { name: "phone", width: 390, height: 844 },
  { name: "desktop", width: 1280, height: 900 },
]) {
  test(`${viewport.name}: Play rail highlights the section at the reading line`, async ({
    page,
  }) => {
    const { consoleErrors, pageErrors } = guard(page);
    await openSampleOn(page, "/");
    await page.setViewportSize({ width: viewport.width, height: viewport.height });
    await expect(page.locator(PLAY_RAIL)).toBeVisible();
    await expect(
      page.locator(PLAY_RAIL).getByRole("button", { name: "Ability DCs", exact: true }),
    ).toHaveCount(viewport.name === "phone" ? 1 : 0);

    // Taps: the tapped chip wins, and its section sits just under the header.
    for (const [label, id] of [
      ["Buffs", "play-buffs"],
      ["Spells", "play-spells"],
      ["Resources", "play-resources"],
      ["Stances", "play-stances"],
      ["Hit Points", "play-hp"],
    ] as const) {
      await tapChip(page, PLAY_RAIL, label);
      // Wait on the jumped section sitting on the reading line, then read.
      const s = await expectReadingLine(page, PLAY_RAIL, PLAY_ANCHORS, id);
      expect(s.activeId).toBe(id);
      const top = await page.locator(`#${id}`).evaluate((el) => el.getBoundingClientRect().top);
      // The same 2px band the hook treats as "on the line": scroll positions
      // snap to whole pixels, so a sub-pixel shortfall is not a bug.
      expect(Math.abs(top - s.offsetVar)).toBeLessThanOrEqual(2);
    }

    // Real wheel input releases a rail jump that is still settling.
    const wheelX = await page
      .locator(".tracker-col")
      .evaluate((el) => el.getBoundingClientRect().left + 2);
    await page.mouse.move(wheelX, viewport.height / 2);
    for (const delta of [900, 1500, 2800, -1500, -1200]) {
      const before = await page.evaluate(() => window.scrollY);
      await page.mouse.wheel(0, delta);
      await expect
        .poll(() => page.evaluate((y) => Math.sign(window.scrollY - y), before))
        .toBe(Math.sign(delta));
      await expectReadingLine(page, PLAY_RAIL, PLAY_ANCHORS);
    }

    // The very end of the page: whatever is last stays reachable and selected by tap.
    const lastLabel = await page.locator(`${PLAY_RAIL} .build-nav-label`).last().innerText();
    const lastId = await page
      .locator(PLAY_ANCHORS)
      .evaluateAll(
        (els, label) => els.find((el) => (el as HTMLElement).dataset.navLabel === label)?.id,
        lastLabel,
      );
    await tapChip(page, PLAY_RAIL, lastLabel);
    await expect
      .poll(async () => (await railState(page, PLAY_RAIL, PLAY_ANCHORS)).activeId)
      .toBe(lastId);
    await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
    await expect
      .poll(async () => (await railState(page, PLAY_RAIL, PLAY_ANCHORS)).atEnd)
      .toBe(true);

    expect(consoleErrors, consoleErrors.join("\n")).toEqual([]);
    expect(pageErrors, pageErrors.join("\n")).toEqual([]);
  });

  test(`${viewport.name}: every Build chip jump leaves its own section active`, async ({
    page,
  }) => {
    const { consoleErrors, pageErrors } = guard(page);
    await openSampleOn(page, "/");
    await page.setViewportSize({ width: viewport.width, height: viewport.height });
    await page.getByRole("tab", { name: /^Build/ }).click();
    await expect(page.locator(BUILD_RAIL)).toBeVisible();

    const chips = page.locator(`${BUILD_RAIL} .build-nav-item`);
    const ids = await page
      .locator(BUILD_ANCHORS)
      .evaluateAll((els) => els.filter((el) => el.querySelector(".panel")).map((el) => el.id));
    expect(ids.length).toBeGreaterThan(0);
    expect(await chips.count()).toBe(ids.length);

    for (let i = 0; i < ids.length; i++) {
      const label = (await chips.nth(i).locator(".build-nav-label").innerText()).trim();
      const id = ids[i]!;
      await tapChip(page, BUILD_RAIL, label);
      // The target settles on the reading line; the short tail can only reach
      // the end of the page, where the pin keeps it active.
      await expect
        .poll(
          async () => {
            const s = await buildState(page, id);
            return (
              (s.top !== null && Math.abs(s.top - s.line) <= 2) ||
              (s.atEnd && s.top !== null && s.top > s.line)
            );
          },
          { timeout: 10_000 },
        )
        .toBe(true);
      // The hash is written a frame after the spy's active change, so read the
      // three together rather than one-shot after the scroll.
      await expect
        .poll(
          async () => {
            const now = await buildState(page, id);
            return { current: now.current, classed: now.classed, hash: now.hash };
          },
          { timeout: 10_000 },
        )
        .toEqual({ current: [label], classed: [label], hash: `#/build/${id}` });
    }

    expect(consoleErrors, consoleErrors.join("\n")).toEqual([]);
    expect(pageErrors, pageErrors.join("\n")).toEqual([]);
  });
}

test("phone: the reading line follows the header when text size changes", async ({ page }) => {
  const { consoleErrors, pageErrors } = guard(page);
  await openSampleOn(page, "/");
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(page.locator(PLAY_RAIL)).toBeVisible();

  const before = await railState(page, PLAY_RAIL, PLAY_ANCHORS);
  await page.evaluate(() => {
    document.documentElement.style.fontSize = "125%";
  });
  await expect
    .poll(async () => (await railState(page, PLAY_RAIL, PLAY_ANCHORS)).offsetVar)
    .toBeGreaterThan(before.offsetVar);
  const grown = await railState(page, PLAY_RAIL, PLAY_ANCHORS);
  expect(grown.offsetVar).toBeGreaterThan(grown.headerBottom);

  await tapChip(page, PLAY_RAIL, "Resources");
  const s = await expectReadingLine(page, PLAY_RAIL, PLAY_ANCHORS, "play-resources");
  expect(s.activeId).toBe("play-resources");

  expect(consoleErrors, consoleErrors.join("\n")).toEqual([]);
  expect(pageErrors, pageErrors.join("\n")).toEqual([]);
});

test("phone: toggling a panel and switching tabs keeps the rail honest", async ({ page }) => {
  const { consoleErrors, pageErrors } = guard(page);
  await openSampleOn(page, "/");
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(page.locator(PLAY_RAIL)).toBeVisible();

  await tapChip(page, PLAY_RAIL, "Resources");
  await expectReadingLine(page, PLAY_RAIL, PLAY_ANCHORS, "play-resources");

  // Enabling XP in Settings adds an Experience panel to Play, shifting the rail's sections.
  await page.getByRole("tab", { name: /^Settings/ }).click();
  await expect(page.locator(SETTINGS_RAIL)).toBeVisible();
  await tapChip(page, SETTINGS_RAIL, "Experience");
  await page.locator("#settings-xp").getByRole("button", { name: "Enabled", exact: true }).click();
  await tapChip(page, SETTINGS_RAIL, "Not Covered");
  const settings = await expectReadingLine(
    page,
    SETTINGS_RAIL,
    ".settings-col [data-nav-label]",
    "settings-coverage",
  );
  expect(settings.activeId).toBe("settings-coverage");

  await page.getByRole("tab", { name: /^Build/ }).click();
  await expect(page.locator(BUILD_RAIL)).toBeVisible();
  await tapChip(page, BUILD_RAIL, "Skills");
  await expect(page.locator(`${BUILD_RAIL} [aria-current="true"]`)).toHaveText(/Skills/);
  // The jumped section sits on the reading line, just under the header.
  await expect
    .poll(() =>
      page.evaluate(() => {
        const header = document.querySelector(".mobile-build-header")!.getBoundingClientRect();
        return (
          document.getElementById("section-skills")!.getBoundingClientRect().top - header.bottom
        );
      }),
    )
    .toBeLessThanOrEqual(20);

  await page.getByRole("tab", { name: "Play" }).click();
  await expect(page.locator(PLAY_RAIL)).toBeVisible();
  await expect(
    page.locator(`${PLAY_RAIL} .build-nav-label`).filter({ hasText: /^Experience$/ }),
  ).toBeVisible();
  await tapChip(page, PLAY_RAIL, "Spells");
  const play = await expectReadingLine(page, PLAY_RAIL, PLAY_ANCHORS, "play-spells");
  expect(play.activeId).toBe("play-spells");

  expect(consoleErrors, consoleErrors.join("\n")).toEqual([]);
  expect(pageErrors, pageErrors.join("\n")).toEqual([]);
});
