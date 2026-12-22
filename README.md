# Ledgermain

**A rules-aware, in-play character sheet, tracker, and builder for Pathfinder 1e.**

Live at **[ledgermain.app](https://ledgermain.app)**

Ledgermain is built for _play_. It's a tracker that knows the rules well enough to recompute the right numbers as your session state changes. Take damage, fail a save, toggle a buff, spend a resource, gain a condition -- every derived value (AC, attack lines, saves, skills, CMB/CMD, DCs) updates on the spot. See [Comparison to other tools](#comparison-to-other-tools) for how it stacks up against PCGen, HeroLab, Pathbuilder, and Foundry.

![The live tracker: hit points, the full conditions grid, and typed buffs counting down by the round, with every toggle recomputing the gilded sheet on the right.](docs/images/tracker.png)

_The live tracker. Toggle a condition, tick a buff down, or take damage, and every derived number on the sheet recomputes._

![The builder: an identity/abilities/race form on the left with the recomputed character sheet on the right.](docs/images/builder.png)

_The builder. Every choice updates the same sheet the same engine drives at the table._

## Why it's different

- Tracker and builder, in one. The live sheet is, well, live. Buffs have durations that tick down, conditions cascade into the numbers that depend on them, and resources (spell slots, ki, rounds/day, charges) are tracked, wired up, and recover on rest.
- It actually does the math. An exhaustively-tested rules engine handles the two hard parts of _Mathfinder_: typed bonus stacking (highest-within-type, dodge and untyped stack, penalties always stack, with per-source provenance so overridden bonuses show struck through) and a formula evaluator. Both run locally, so they're fast.
- Deliberately not a dice roller. Ledgermain tells you what your modifiers _are_ and hands you clean, explained roll lines. It doesn't roll for you. It complements a physical table or a VTT instead of trying to replace them.
- Local and private. Your character lives in your browser (IndexedDB), and no number on the sheet ever waits on a server. Cloud sync is optional. Don't trust me? Run it locally and move your character around in JSON.

## Comparison to other tools

- **PCGen** -- a desktop character builder in Java. It's a build-then-print tool: once you've generated the sheet, nothing recomputes as session state changes, because it isn't tracking session state at all.
- **HeroLab** -- the closest thing to a real competitor in intent. It does try to track live session state (conditions, buffs, HP) rather than just building and printing a sheet. But it's expensive, clunky, and has weird edge cases for simple things.
- **Pathbuilder** -- a fast, mobile-friendly builder, popular for quick character creation and export. It doesn't track live session state: no condition toggles, no buff durations, no recompute once you leave the builder. And it's Android-exclusive.
- **Foundry VTT (PF1 system)** -- arguably the most capable in-play PF1e sheet that exists, and the source Ledgermain's reference data is mined from. But it wants you to run all of Foundry VTT: a license, a hosted or self-hosted server, usually a whole virtual-tabletop session, even when all you want is a sheet for a physical table. It also leaves a lot of content sitting as plain text rather than wiring it up.

## Features

**Builder**

- Full from-scratch character creation: race, ability scores, class levels (multiclass supported), skills, feats, and gear.
- All 44 classes and their subsystems: bloodlines, arcane schools, domains, hexes, rage powers, alchemist discoveries, rogue talents, oracle revelations, kineticist elements/wild talents, summoner eidolons, spiritualist phantoms, occultist implements, medium spirits, and more.
- Archetypes, with their numeric effects applied where the data supports it.
- Hybrid prerequisite validation: it hard-blocks only on _structured_ signals (ability minimums, BAB, caster level, required feats), and prose-only prerequisites show a soft warning that never blocks.

**Tracker (at the table)**

- Live HP (including temp and nonlethal), conditions, and typed buffs with round-based durations.
- Resource pools that spend and recover: spell slots (prepared and spontaneous), ki, rounds/day, uses/day, item charges, hero points.
- Explained numbers: tap any derived value to see exactly which bonuses and penalties compose it.
- Saved rolls and a printable character sheet, if you roll that way.

**Under the hood**

- Reference data (spells, feats, classes, items, buffs, …) mined from the Foundry VTT PF1 system and vendored as normalized JSON. The app builds and runs entirely offline from the vendored data.
- Optional cross-device sync via a thin Cloudflare Worker (Discord login). The server is dumb persistence and never computes game logic.

## Try it

The hosted instance is at **[ledgermain.app](https://ledgermain.app)**. No account needed. Start building, and your character autosaves locally in the browser.

Use **[Ledgermain Reference](https://ref.ledgermain.app)** to look up Pathfinder rules, spells, and creatures. Press Enter in the search box to focus the first result. Returning from an entry keeps your query and filters for the rest of the visit.
See [What's New](https://ref.ledgermain.app/#/whats-new) for recent changes to the reference site.

## Run it locally

Toolchain is [**Bun**](https://bun.sh) (workspaces). No other runtime needed.

```bash
bun install
bun run dev          # → http://localhost:5173  (copies reference data, then starts Vite)
bun run dev:ref      # → http://localhost:5174  the companion quick-reference site
```

By default the app runs **local-only** (IndexedDB, no cloud sync) -- leave `VITE_API_URL` unset. See [`apps/api/README.md`](./apps/api/README.md) to run the sync Worker.

## How it's built

Six Bun-workspace packages, one hard rule.

```text
packages/schema         shared types: CharacterDoc, DerivedSheet, RefData (the contracts everything imports)
packages/data-pipeline  pinned Foundry YAML → normalized JSON (vendored, committed)
packages/engine         pure rules engine — compute(doc, refData) → DerivedSheet (the crown jewel)
packages/tokens         shared design tokens, so the sheet and the reference site look like one product
apps/web                React + Vite builder + live tracker
apps/api                Cloudflare Worker: opaque CharacterDoc persistence + cross-device sync
apps/reference          the companion quick-reference site at ref.ledgermain.app
```

> **The client is authoritative for all game logic. The server is dumb persistence.**

Two objects drive everything: a serializable `CharacterDoc` (build choices plus live session state, but _never_ derived values), and a pure `compute(doc, refData) → DerivedSheet` that returns every displayed number. Toggle anything in the doc → recompute. That single rule is why the builder and tracker share one brain, and why sync and offline are cheap.

Yes, this is built with heavy AI assistance. There's just too much data to munge otherwise. I've wanted something like this for a long time, and it only became possible once something else was willing to do the munging.

## Project status & scope

Ledgermain is a **single-player** PF1e sheet, and that's the intended end state. It's used and actively developed, but it's a personal project, not a commercial product.

Deliberately out of scope, so you know what _not_ to expect:

- No dice roller. It computes and explains modifiers; it doesn't roll.
- No party, GM, or real-time multiplayer. The architecture keeps this cheap to add later, but it isn't on the roadmap.
- Not every published option moves numbers. The builder is honest about what it can't enforce rather than silently wrong: pickers mark the options that change your numbers with an "M", and the rest are rules text for you to apply.

Content breadth and known gaps are tracked in the [issue tracker](https://github.com/bjschafer/ledgermain/issues).

## Contributing

Contributions are welcome: bug reports, rules corrections, and PRs alike. See [`CONTRIBUTING.md`](./CONTRIBUTING.md) for the conventions. The short version:

- Prerequisites: [Bun](https://bun.sh) (`1.3+`). Everything else installs with `bun install`.
- The gates (CI runs these on every push and PR; all must stay green):

  ```bash
  bun run typecheck    # tsc --noEmit across all packages — the primary gate
  bun run lint         # oxlint (errors block; warnings tolerated)
  bun run fmt:check    # oxfmt --check
  bun run knip         # unused exports and dependencies
  bun run test         # unit tests (engine + data-pipeline + web + reference + api)
  bun run e2e          # Playwright on the sheet: Chromium and Firefox, plus a WebKit layout check
  bun run e2e:ref      # Playwright on the reference site: Chromium and Firefox
  ```

  The browser tests need `bun run e2e:install` once. You can leave them to CI on a pull request.

- Where logic goes: game logic is pure and tested, living in `packages/engine` or `apps/web/src/model/`, never in React components (which are thin views). Add a fixture/model test with any behavior change. [`docs/engine-cookbook.md`](./docs/engine-cookbook.md) walks through the engine's structure and the common kinds of change.
- Clean-room discipline, and this one matters: the rules engine is a clean-room reimplementation from the published PF1 rules. Foundry's GPL-3.0 system _code_ may be used **only as a behavioral test oracle** -- compare outputs, never copy, transcribe, or port. Do not paste upstream source into this repo. See [`NOTICE.md`](./NOTICE.md) §1.
- Reference data is vendored and pinned; never update it implicitly. To bump the pin, follow [`docs/refdata-update.md`](./docs/refdata-update.md).

## License & attribution

This repository ships under a **mixed license** -- the thing distributed decides which terms apply, not the file location. Full details and attribution in [`NOTICE.md`](./NOTICE.md).

- **Source code → [GNU AGPL v3.0-or-later](./LICENSE).** Engine, schema, pipeline scripts, web app, and config. The engine is a clean-room reimplementation of the PF1 rules; Foundry's GPL-3.0 system code is never copied in (its clone is gitignored and used only as a behavioral test oracle). AGPL is compatible with Foundry's GPL-3.0, and its network-copyleft ensures hosted forks share their source.
- **Vendored compendium data → [Open Game License v1.0a](./OGL.txt).** The normalized JSON under `packages/data-pipeline/data/` is Open Game Content mined from the pinned Foundry PF1 system, the `Tryss_Farron/pf1e-archetypes` dataset, the community `pf1-content` module's feats pack, and the `jasontankapps/pathfinder-data-1-e` dataset (the full rage-power, witch-hex, general shaman-hex, magus-arcana, mesmerist-trick, mesmerist-bold-stare, phrenic-amplification, psychic-discipline, occultist-implement, and Medium legendary-spirit catalogs), with OGL §15 attribution intact.
- **[Paizo Community Use Policy](https://paizo.com/licenses/communityuse)** covers references to Paizo Product Identity (deity names, Golarion places, etc.). It also fixes a hard constraint on the project: Ledgermain must stay free to use and free of paywalls, sign-up gates, and supporter-only features. See [`NOTICE.md`](./NOTICE.md) §3.

Ledgermain uses trademarks and/or copyrights owned by Paizo Inc., used under Paizo's Community Use Policy (paizo.com/licenses/communityuse). We are expressly prohibited from charging you to use or access this content. Ledgermain is not published, endorsed, or specifically approved by Paizo.

**Not affiliated with, endorsed by, or sponsored by Paizo Inc., Foundry Gaming LLC, or Wizards of the Coast.** "Pathfinder" is a trademark of Paizo Inc.

## Support

Ledgermain is free and stays free. The Community Use Policy requires it, and it's the right shape for the project anyway. If it's earned its keep at your table, there's a [Ko-fi](https://ko-fi.com/bjschafer) and [GitHub Sponsors](https://github.com/sponsors/bjschafer). Purely optional; no tier buys a feature.
