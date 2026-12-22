---
name: playwright
description: Set up and run this repo's Playwright e2e suite (apps/web/e2e). Use whenever running, writing, or debugging e2e tests, or verifying a UI change against a real browser via Playwright. Covers the bun-specific invocation, the pinned-port dev-server reuse gotcha (critical in worktrees / parallel agents), and browser installation.
---

# Playwright e2e (apps/web)

Config: `apps/web/playwright.config.ts`. Specs: `apps/web/e2e/*.spec.ts` (must
end `.spec.ts` — kept separate from `apps/web/test/`, which `bun test` owns).
Toolchain is **bun**, not npm/npx.

**Don't run `bunx playwright test`** — see the two-instances gotcha below. Use
the package scripts, or `apps/web/node_modules/.bin/playwright` directly.

The reference site has its own small suite in `apps/reference/e2e`, run from the
root with `bun run e2e:ref` (port `LM_REF_PORT`, default 5174). Everything below
about `bunx`, ports and browser installs applies to it too.

## First run in a new checkout or worktree

Playwright browsers are cached globally (`~/.cache/ms-playwright` on Linux,
`~/Library/Caches/ms-playwright` on macOS), so they usually don't need
reinstalling per-worktree — but `node_modules` is per-checkout and worktrees
don't have it.

```bash
bun install         # once per worktree — node_modules isn't shared
bun run e2e:install # browsers; idempotent, fast no-op if already cached
```

`e2e:install` pulls **all three** engines, matching both CI and the three
projects in `playwright.config.ts`. Installing only chromium leaves the
firefox and webkit projects failing with `browserType.launch: Executable
doesn't exist at …/firefox-<rev>/firefox` — which reads like a broken pin but
is just a browser that was never fetched. Firefox is not optional here: it is
the maintainer's own browser and the reason the cross-engine setup exists at
all.

### WebKit needs system libraries, and can't get them on Arch

The browser download is self-contained; its **host dependencies** are not.
`playwright install --with-deps` (what CI runs) shells out to `apt`, so on a
Debian/Ubuntu box it just works. On Arch/EndeavourOS there is no apt, and
WebKit wants old-ABI libraries the rolling repos no longer carry: `libicu*.so.74`
(Arch is on 78), `libxml2.so.2` (Arch is on .so.16), plus `libflite*.so.1`.
Neither the official repos nor the AUR carry ICU 74 or libjxl 0.8, so there is
no package route — and Playwright's launch check hard-fails on _any_ missing
entry, so partial coverage buys nothing.

**This is handled, and needs nothing from you day to day.**
`scripts/webkit-deps.ts` probes the host (it `ldd`s WebKit's `MiniBrowser` with
the launcher's own search path, so bundled libraries aren't miscounted as host
gaps), and:

- `bun run e2e` **drops** the `webkit-layout` project on such a host, printing a
  one-line notice, instead of failing it with a launch error that reads like a
  layout regression. On Ubuntu and in CI the project is present as always — the
  config is unchanged there.
- `bun run e2e:webkit` runs that project **natively where it can**, and only
  otherwise routes through an Ubuntu container. So on CI it is a plain
  `playwright test` with no indirection.

Verify what you're getting with `node_modules/.bin/playwright test --list`:
two projects on Arch, three on Ubuntu.

#### The container (one-time setup)

A [distrobox](https://distrobox.it/) box named `pf1-e2e`. distrobox shares
`$HOME`, so the checkout, its `node_modules`, and `~/.cache/ms-playwright` are
the _same files_ inside and out: nothing to sync, no second browser download.

```bash
sudo pacman -S podman distrobox    # rootless; no daemon, no docker group
distrobox create --yes --name pf1-e2e --image docker.io/library/ubuntu:24.04 \
  --additional-packages "nodejs npm curl ca-certificates"

# from the repo root; double quotes so $PWD and the pin expand on the host, not in the box
distrobox enter --name pf1-e2e -- bash -lc \
  "curl -fsSL https://deb.nodesource.com/setup_22.x | sudo -E bash - && sudo apt-get install -y nodejs \
   && sudo npm i -g --prefix /usr/local bun@$(cat .bun-version) \
   && cd $PWD/apps/web && sudo -E node_modules/.bin/playwright install-deps webkit"
```

Ubuntu 24.04 is the pin that matters: it's where `libicu74` and `libxml2.so.2`
come from, and it's what Playwright's own image uses. Its own `nodejs` is 18,
which Vite 8's engines reject (`^20.19.0 || >=22.12.0`), so the recipe installs
Node 22 from NodeSource. That matters because `bun run dev` executes Vite's
`node` shebang with the box's Node, not bun: on Node 18 the dev server dies at
startup with `SyntaxError: The requested module 'node:util' does not provide an
export named 'styleText'`, and Playwright reports it only as "webServer was not
able to start".

bun goes in via `npm i -g --prefix /usr/local` so it lands in the container's
`/usr/local` ahead of `/usr/bin`; Ubuntu's npm defaults its prefix to `/usr`, so
without `--prefix` an older `/usr/local/bin/bun` baked into the image shadows the
new one. The bun install script would put it in `~/.bun`, which is _shared_, and
could then shadow the host's `/usr/bin/bun`. `PF1_E2E_BOX` overrides the box
name.

After a Playwright version bump, re-run the `install-deps` line; the browsers
themselves come from the shared cache via the host's `bun run e2e:install`.

Two things to know about how the box runs: distrobox shares the host's network,
so the box and host contend for port 5173 — don't run both at once. And
`e2e-webkit.ts` sets `CI=1` for the inner run precisely because of that, so it
boots its own dev server rather than silently reusing the host's (see the
dev-server gotcha below).

## Running tests

```bash
bun run e2e                              # full suite, from repo root
bun run e2e -- e2e/smoke.spec.ts         # one file (note the `--`)
bun run e2e -- -g "toggling a condition" # by test name
bun run e2e -- --project=chromium        # one engine
bun run e2e:webkit                       # the webkit-layout project (see below)
cd apps/web && node_modules/.bin/playwright test   # equivalent, run directly
```

Runs headless — don't add `--headed`, there's no display in an agent session.
Every project the host can actually run goes by default, so a browser that was
never fetched surfaces as a failed project rather than a skipped one. The one
project that gets dropped rather than failed is `webkit-layout`, and only where
WebKit cannot launch at all — see the Arch section above.

## Never `bunx playwright test` (the two-instances gotcha)

`bunx` may resolve Playwright to its **own downloaded copy** rather than the
one in `node_modules` — it prints `Resolving dependencies / Saved lockfile`
and fetches a second install, even at the identical version. The runner is
then a different module instance than the one `playwright.config.ts` and the
specs import, so every spec fails to register with:

```text
Error: Playwright Test did not expect test() to be called here.
...
- You are calling test() from an async test.describe() block.
Error: No tests found.
```

That message is **misleading** — it points at `test()`/`test.use()` syntax,
so it reads like a broken spec. The spec is fine; the runner is the wrong
copy. It also bites intermittently: `bunx` can use the local copy for a few
runs and then switch to its own, so a spec that passed twice starts failing
untouched.

Use `bun run e2e` / `bun run screenshots`, or `apps/web/node_modules/.bin/playwright`
(verified working). `bunx playwright install` bites too, differently: when
bunx fetches its own (newer) copy, it downloads that version's browser
revisions, and the pinned `@playwright/test` then fails at launch with
`Executable doesn't exist … chromium_headless_shell-<rev>`. A warm global
browser cache masks this locally; a clean machine (CI runner, fresh
workstation) hits it every time. Install via the local bin path above.

## The dev-server gotcha (read this before trusting a green run)

`apps/web/vite.config.ts` pins `server: { port: 5173, strictPort: true }` —
deliberately, so the origin (and thus the IndexedDB store) stays stable
across restarts. `playwright.config.ts`'s `webServer` has
`reuseExistingServer: !process.env.CI`, meaning **locally it will happily
reuse whatever is already listening on 5173** rather than booting one from
the code you're testing.

This is silently wrong in exactly the situations this harness creates:
several worktrees/background jobs running concurrently, or the user's own
`bun run dev` already up. If some _other_ checkout's server is on 5173, your
test run passes or fails against **that** code, not the one in your working
tree, and nothing tells you.

- Before running e2e, check what's actually on the port:
  `lsof -i :5173 -sTCP:LISTEN` (matches the root CLAUDE.md rule: always check
  before killing/starting the dev server).
- To get a trustworthy run regardless, prefix with `CI=1`:
  `CI=1 bun run e2e`. This flips `reuseExistingServer` to `false`; combined
  with `strictPort: true` it now **fails loudly** ("port already in use")
  instead of silently testing the wrong code if 5173 is occupied, and
  otherwise boots a fresh server from your actual worktree.
- Parallel worktrees: give each its own port with `LM_WEB_PORT` (and
  `LM_REF_PORT` for the Reference dev server). Vite and Playwright both read
  it, so `LM_WEB_PORT=5181 CI=1 bun run e2e` boots and tests a private
  server. Different port means a different origin and an empty IndexedDB,
  which is what a test run wants anyway.
- The `dev`/`build` npm-lifecycle `predev`/`prebuild` hooks (which copy
  vendored RefData into `public/data/`) fire automatically when Playwright's
  `webServer` runs `bun run dev`, so you don't need to run
  `copy-refdata.ts` by hand.

## Regenerating the README screenshots

**Don't hand-roll a screenshot spec — this already exists.**
`docs/images/{tracker,builder}.png` are generated by
`apps/web/screenshots/capture.ts`:

```bash
bun run screenshots        # from the repo root or apps/web
```

It drives the real app against the bundled sample character (Kordrek
Ironvein, L5 cleric — `apps/web/src/data/sample-character.json`), repointing
the `pf1-tracker:activeCharacterId` localStorage key at it since a fresh
store seeds the sample but leaves a blank character active.

It has its **own** config (`screenshots/playwright.config.ts`, `testMatch:
capture.ts`) deliberately kept out of `testDir: ./e2e`, so `bun run e2e`
never runs it and rewrites the committed PNGs. It rewrites the PNGs in place
— always `git diff` / eyeball the results before committing.

Tracker is captured at 1440x1180 and builder at 1440x960; the tracker is
taller because HP + conditions + both timed buffs must fit its README
caption, and it asserts the buff rows are in viewport so a new panel pushing
them past the fold fails the run instead of committing a cropped image.

## Debugging a failure

- Traces are captured `on-first-retry`; artifacts land in `test-results/` /
  `playwright-report/` (gitignored). View with
  `bunx playwright show-trace test-results/<test>/trace.zip`.
- `bunx playwright test --debug` for step-through (needs a display — not
  useful in a headless agent session; prefer reading the trace/report).

## Writing new specs

Follow the existing pattern in `apps/web/e2e/tracker.spec.ts`:

- Every test wires up the `guard(page)` console/pageerror collector and
  asserts both arrays are empty at the end — an unexpected console error or
  uncaught exception should fail the test even if the assertions pass.
- Prefer `getByRole` / `getByText` locators over CSS; the sheet does use a
  couple of stable CSS hooks worth reusing (`.seal` / `.seal-value` for stat
  values) rather than reinventing a selector.
- `gotoPlay(page)` already encodes "wait for RefData to load, then switch to
  the Play tab" — reuse it instead of duplicating the wait.
