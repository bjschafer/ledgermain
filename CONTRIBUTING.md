# Contributing to Ledgermain

Bug reports, rules corrections, and PRs are all welcome. This doc covers the
conventions that aren't obvious from the code. Orientation reading order:

1. [`README.md`](./README.md) -- what the project is and how to run it.
2. [`docs/design.md`](./docs/design.md) -- architecture rationale; the source of
   truth for _why_ things are shaped the way they are.
3. [`docs/engine-cookbook.md`](./docs/engine-cookbook.md) -- a maintainer's guide
   to the rules engine: the compute pipeline, the stacking and formula cores,
   and step-by-step recipes for the common kinds of change.

## Setup

The toolchain is [Bun](https://bun.sh) `1.3+` with workspaces.

```bash
bun install
bun run dev          # http://localhost:5173 (copies reference data, then starts Vite)
bun run dev:ref      # http://localhost:5174 the companion quick-reference site
```

Playwright's browsers are a separate download, needed only to run the browser
tests yourself: `bun run e2e:install`.

## The gates

CI runs all of these on every push and PR; they must stay green.

```bash
bun run typecheck    # tsc --noEmit across all packages — the primary gate
bun run lint         # oxlint (errors block; warnings tolerated — don't add new ones)
bun run fmt:check    # oxfmt --check
bun run knip         # unused exports and dependencies
bun run test         # unit tests (engine + data-pipeline + web + reference + api)
bun run e2e          # Playwright on the sheet: Chromium, Firefox, a WebKit layout check
bun run e2e:ref      # Playwright on the reference site: Chromium and Firefox
```

Run `bun run fmt` before committing. If you disagree with a formatting result,
change your code; don't fight the tool or hand-format around it.
`bun run lint:fix` auto-fixes the safe lint rules.

Both e2e suites boot their own dev server. WebKit needs system libraries that
Playwright can only install on Debian and Ubuntu; elsewhere its check is skipped
with a notice, and CI covers it.

`bun install` points git at `.githooks/`. The pre-push hook there does nothing
for a branch or a fork: open the PR and CI runs the gates. A push to this
repository's `main` runs every gate (each e2e suite only when something it
covers changed) against the commits being pushed, in a throwaway worktree, and
is refused if any fail. It's also refused onto a `main` whose latest CI run is
red; set `LM_PUSH_ON_RED=1` for the push that fixes it.

One wrinkle in `bun run test`: everything runs on `bun test` except `apps/api`,
whose Worker routes need a real Workers runtime
(`@cloudflare/vitest-plugin`). Its test script shells out to `vitest run`,
and the root script picks it up automatically.

## Deployment

There is no deploy command. All three Workers -- `apps/web`
(ledgermain.app), `apps/api` (api.ledgermain.app), and
`apps/reference` (ref.ledgermain.app) -- deploy from the `deploy` job in
`.github/workflows/ci.yml`, which runs only on a push to `main` and only after
the Checks and both E2E jobs pass. A red run deploys nothing. When runs finish out
of order, only the commit still at `main`'s tip deploys. Don't run
`wrangler deploy` by hand.

The job builds with the public `VITE_API_URL` and `VITE_TURNSTILE_SITEKEY` set
in the workflow, then runs the root `wrangler` against each app's
`wrangler.jsonc`. bun's isolated linker keeps a workspace's dependencies inside
that workspace, so `wrangler` must stay a **root** devDependency. Its
credential is the repo secret `CLOUDFLARE_API_TOKEN`, an account token defined
in the Cloudflare Terraform repo (`ledgermain_deploy.tf`) and scoped to these
Workers and their custom-domain zones.

## Where code goes

> **The client is authoritative for all game logic. The server is dumb
> persistence.**

That one rule governs everything (rationale in `docs/design.md` §2). In
practice:

- Game logic is pure and tested. It lives in `packages/engine` or
  `apps/web/src/model/`, never in React components. Components are thin views.
- Derived values are never stored. `CharacterDoc` holds build choices and live
  session state; `compute(doc, refData)` returns every displayed number.
  Recomputing is cheap, so recompute rather than memoize cleverly.
- Nothing that toggles a buff, applies damage, or computes a modifier may
  require a server round-trip. The Worker in `apps/api` stores opaque blobs; it
  must **never** grow game logic.

## Engine changes

- Add hand-computed fixture tests following the pattern in
  `packages/engine/test/`. They run against the real vendored data slice via
  `loadRefData()`.
- Cite the rulebook source for expected values in new fixtures (a Core Rulebook
  page, a rule name) so a future maintainer can re-derive the numbers instead of
  trusting them.
- Feat prerequisites are hybrid by policy: hard-block only on structured signals
  (ability minimums, BAB, caster level, required `@UUID` feats); prose-only
  prerequisites soft-warn and never block. Don't promise perfect prereq
  enforcement.

## Player-visible changes

Two ledgers track what players see, and both are easy to forget:

- The changelog. When a change alters what a player sees or can do, add an entry
  to `apps/web/src/model/changelog.ts`: id `YYYY-MM-DD-slug`, newest first,
  written in play language with no issue numbers. It renders as the "What's New"
  panel in Settings, and the Settings tab's notification dot keys off the top
  entry's id, so **never rewrite a shipped id**. Notable changes only: refactors,
  data regens, and internal fixes don't earn a line.
- The coverage notes. `apps/web/src/model/coverageNotes.ts` renders as the
  "What's Not Covered" panel in Settings: a short, player-facing list of gaps a
  player would notice. The full inventory is GitHub issues labeled `gap`.
  Filling a gap means closing its issue and deleting (or cutting back) its
  panel entry; the file only ever shrinks.

## Reference data

The Foundry reference data is pinned and vendored: normalized JSON under
`packages/data-pipeline/data/`, committed. Never regenerate it as a side effect
of another change. To bump the pin, follow
[`docs/refdata-update.md`](./docs/refdata-update.md). There's a formatting trap
that produces a thousands-of-lines spurious diff if the steps run out of order.

## Comments

Comments explain the unexpected, and are brief. Keep ephemeral context out of
code and committed docs: no pointers to dated audits, planning docs, or working
notes. A comment should say _why_ the code is surprising and stand on its own.
(A bare issue reference for still-open tracked work is fine.)

## Licensing -- clean-room discipline (important)

The engine is a **clean-room reimplementation** from the published PF1 rules,
licensed `AGPL-3.0-or-later` (see [`NOTICE.md`](./NOTICE.md) §1 for why).
Foundry's GPL-3.0 system code may be used **only as a behavioral test oracle --
never copied, transcribed, or ported**. When validating engine behavior, compare
_outputs_ (given input X, both produce Y), not code structure. Don't paste
upstream source into this repo, and don't read upstream source while
implementing. Compendium _data_ is used under the OGL and Paizo Community Use
Policy with attribution intact, which also means Ledgermain must stay free to
use, with no paywalls or sign-up gates.

## Commits and PRs

- History on `main` is linear; messages follow a light conventional style --
  `feat(web): …`, `fix(engine): …`, `chore(data): …` -- with the _why_ in the
  body when it isn't obvious.
- Provenance narrative (which audit found a bug, what plan phase a change belongs
  to) goes in the commit message, never in source comments.
- The PR template's checklist mirrors the conventions above. It exists because
  nothing else enforces the changelog and coverage-notes pairing.
