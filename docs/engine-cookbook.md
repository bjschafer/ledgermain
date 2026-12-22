# Engine Cookbook

A maintainer's guide to `packages/engine` -- the pure PF1 rules engine, `compute(doc, refData) -> DerivedSheet`. Read `docs/design.md` first for _why_ the architecture looks like this; this document is the _how_: the pipeline, the two hard cores, and copy-a-pattern recipes for the 40+ near-parallel per-class modules that make up most of the package's bulk.

Audience: a competent TypeScript developer who has never opened this repo and doesn't necessarily play Pathfinder. Game terms are glossed briefly on first use.

## 1. The 10,000-ft pipeline

Everything starts and ends in one function: `compute(doc: CharacterDoc, refData: RefData): DerivedSheet` in `packages/engine/src/compute.ts`. `CharacterDoc` (build choices + live session state, `packages/schema/src/character.ts`) and `RefData` (vendored Pathfinder content, `packages/schema/src/refdata.ts`) go in; `DerivedSheet` (every number the sheet displays) comes out. `compute()` is pure -- no I/O, no mutation of its inputs -- and the web app calls it on every state change rather than memoizing, so it has to stay cheap.

Reading `compute()` top to bottom, in the order it actually runs:

1. **BAB and base size first** (`computeBab()`, called at the top of the function). Base attack bonus (a class's per-level combat-effectiveness score) only depends on class levels, so it's computed before anything else needs it as an input. A monk's Flurry of Blows (`flurry.ts`) is resolved in the same place, off a second set of per-class BAB tiers: the chained monk flurries at a base attack bonus equal to her monk level, so the substitution has to happen where the tiers are still in hand. Base size comes from the race.
2. **Boot pass** -- `buildRollData()` (`rolldata.ts`) assembles the `@data.path` context formulas evaluate against, using base ability scores; `collectModifiers()` (`collect.ts`) runs every subsystem collector in `collect/` (race, gear, class features, archetypes, active buffs, conditions, traits, and ~30 more build-choice collectors) and evaluates each `Change`'s formula into a flat list of `CollectedModifier`s; `computeAbilities()` folds those through the stacking resolver to get real ability totals. This is a bootstrap because some formulas (e.g. carrying capacity, encumbrance-driven AC caps) need final Strength before they can run, but final Strength needs the same collect pass encumbrance depends on -- so the boot pass breaks the circularity by collecting once against base scores.
3. **Encumbrance** (`encumbrance.ts`, optional rule, off by default) is computed from the boot pass's ability/size results, since later roll data needs `@attributes.encumbrance.level`.
4. **Final pass** -- `buildRollData()` and `collectModifiers()` run again, this time with real abilities, encumbrance level, and BAB threaded in. `collected` from this point on is the canonical modifier list every subsequent section reads via `forTarget(collected, "<target>")`.
5. **Size, saves, proficiencies** -- size ladder shifts (Enlarge Person, polymorph forms) resolve; saving throws (Fortitude/Reflex/Will resistance rolls) are computed per class-level tables in `tables.ts`; `deriveProficiencies()` (`proficiency.ts`) determines what armor/weapons the character can use without penalty.
6. **Attack, AC, CMB/CMD** -- `computeAttackLines()` (base melee/ranged attack bonus, plus the flat armor/shield penalty the per-weapon lines reuse), `computeAc()` (armor class -- how hard the character is to hit), and `computeManeuvers()` (CMB/CMD -- the grapple-and-trip stat) are all built from `collected` plus the ability/size values above.
7. **Initiative, HP, speeds** -- straightforward modifier sums via `resolveStack`, and `computeSpeeds()` for the per-mode `applySpeedTarget` fan-out plus the armor/encumbrance land-speed reduction.
8. **Arcane spell failure, skills, per-weapon attacks, kinetic blasts** -- `computeSkills()` handles the parameterized-skill fan-out (Craft/Profession/Perform subtypes); `computeWeaponAttacks()` builds one resolved attack line per `build.weapons` entry, plus a flurry sequence for each unarmed strike or monk weapon when the character has a flurry; `computeKineticBlasts()` (`kinetic-blast.ts`) does the same for a kineticist's blasts, which have no gear entry to hang off and scale with the burn currently held, plus the per-activation loadout (`live.kineticistBlastLoadout`) resolved through `kineticist-infusions.ts`.
9. **Defenses, senses, active polymorph form** -- `computeDefenses()` (DR/energy resistance/spell resistance), `computeSenses()` (darkvision etc.), and `computeActiveForm()`, which resolves the natural-attack lines for a Wild Shape/Beast Shape transformation when `live.activeForm` is set.
10. **Class features and archetypes** -- `resolveClassFeatures()` (`archetypes.ts`) builds the display list of granted class features with archetype swap-strikethrough, plus `computeRanger()` for ranger-specific situational bonuses.
11. **Manual stat overrides** -- a small allowlisted set of `build.settings.statOverrides` keys (`hp.max`, `ac.normal`, `bab`, ...) is applied last, after the `sheet` object is assembled, so a player's manual override always wins.

Two collect passes, one stacking resolver, one formula evaluator -- that combination is the entire engine. Everything else in the package is _data_ (tables of `Change`s) that flows through one of `collectModifiers()`'s subsystem collectors.

## 2. The two hard cores

Everything else in the engine is well-trodden game-stats arithmetic. These two pieces are the ones clean-room reimplemented from PF1 rules text (never from Foundry's GPL source -- see §4's licensing note) and worth understanding before touching either.

### 2.1 Typed bonus stacking (`stacking.ts`)

PF1's central house rule: two bonuses of the **same named type** (e.g. two "morale" bonuses) don't add -- only the higher one counts. `resolveStack(mods: TypedModifier[]): StackResult` implements this:

- Same-type **bonuses** (positive values) compete; only the highest survives, others get `applied: false`.
- `dodge`, `untyped`, and `circumstance` (and an empty-string type) are exempt -- they always sum. `circumstance` has one further wrinkle: RAW says circumstance bonuses stack "unless from essentially the same source," so same-source circumstance bonuses still compete against each other (grouped by `TypedModifier.source`, the display-name string) even though circumstance-vs-circumstance from different sources sums freely.
- **Penalties** (negative values) always stack regardless of type -- PF1 never lets a bad guy's second curse cancel out because it shares a type with the first.
- Provenance survives the whole pipeline: every input modifier comes back out in `StackResult.modifiers` with its `applied` flag, so the UI can strike through a loser rather than silently dropping it.

If you're writing a new modifier source, the one decision that matters is: what `type` string does this bonus have? Get that wrong and it'll either wrongly stack with something it shouldn't, or wrongly get capped by something unrelated. `type: "untyped"` is the safe default for anything without a printed bonus-type name.

### 2.2 The formula DSL (`formula.ts`)

Every `Change.formula` in the vendored data (and in every hand-authored table in this package) is a string in Foundry's PF1 roll-formula dialect: `@data.paths`, arithmetic, functions (`if`, `gte`, `min`, `max`, `floor`, ...), and dice terms (`2d6`). `formula.ts` is a small hand-rolled recursive-descent parser + tree-walking evaluator -- no `eval`, no `Function`.

Three things to know before writing a formula:

- **Missing `@paths` resolve to `0`**, not an error (`resolvePath` in `formula.ts`) -- this matches Foundry's own behavior and means a formula referencing `@classes.witch.level` is safe to write even for a non-witch; it just evaluates to 0.
- **Dice terms parse but can't evaluate to a number.** `evaluateNode` throws `DiceTermError` the moment it hits a `dice` node. Static-sheet consumers (attack bonuses, AC, saves -- anything that needs one number) should call `tryEvaluateFormula(src, data)`, which catches `DiceTermError` and returns `null` instead of throwing, so a damage formula like `"1d6 + floor(@class.unlevel / 2)"` never crashes the sheet. `evaluateFormula` (no "try") throws on dice -- only use it where you've already confirmed the formula can't contain one.
- `collect/shared.ts`'s `evalChange` helper wraps every single `Change` evaluation in a try/catch and silently drops a modifier on `null`/`NaN`/thrown syntax error. A malformed formula anywhere in the vendored data degrades that one bonus to "not applied," never a crashed sheet.

`RollData` (the `@data.path` context) is assembled once per `compute()` pass by `buildRollData()` in `rolldata.ts` -- abilities, class levels, skill ranks, HD, caster level, speeds, armor type. If a formula you're writing needs a path that isn't there yet, add it in `rolldata.ts`, not by inventing an ad-hoc context object at the call site.

## 3. Cookbook

### 3.1 Add a class feature module

Worked example: **oracle's curse** (`oracle-curses.ts`), specifically the **Lame** curse, which reduces base land speed. This walks the full round trip from a player's build choice to a number on the sheet.

1. **The doc field.** `CharacterDoc.build.oracleCurse?: string` (`packages/schema/src/character.ts`) is a plain string tag, set by the builder UI (`apps/web/src/model/doc.ts`'s `setOracleCurse`). No validation lives in the schema -- free-choice, matching the project's soft-warning posture (§3.3 below covers the harder-validated feat case).
2. **The definition table.** `oracle-curses.ts` exports `ORACLE_CURSES: Record<string, OracleCurseDef>`, keyed by the same tag. Lame's entry:
   ```ts
   changes: [c("if(gte(@movement.land.total, 30), -10, -5)", "landSpeed")],
   ```
   `c()` is a tiny local helper building a `{ formula, target, type }` `Change` literal -- most tables in this package define one. The formula reads the character's own base land speed off `RollData` (populated by `buildRollData`, §2.2) to decide whether the penalty is -10 or -5, per RAW.
3. **Collection.** One function per build-choice field, each taking the shared `CollectContext` and pushing into its `out`; `collect.ts` holds nothing but the ordered `SUBSYSTEMS` list that calls them. `collectOracleCurse` (`collect/class-powers.ts`) is representative of the whole pattern:
   ```ts
   export function collectOracleCurse(ctx: CollectContext): void {
     const { doc, rollData, out } = ctx;
     const oracleLevel = classFeatureLevel(doc, "oracle");
     if (oracleLevel > 0 && doc.build.oracleCurse) {
       const curse = ORACLE_CURSES[doc.build.oracleCurse];
       if (curse) {
         for (const ch of curse.changes) {
           evalChange(
             ch.formula,
             rollData,
             ch.target,
             ch.type,
             curse.name,
             `curse:${curse.tag}`,
             out,
           );
         }
       }
     }
   }
   ```
   Note the gating: a non-oracle with a stale `oracleCurse` field (e.g. after switching classes) contributes nothing, because the level check runs first. This "gate on the granting class's level, never crash on an unknown/stale id" shape is universal across every collector in `collect/` -- copy it. Read a class's level for a class feature through `classFeatureLevel(doc, tag)` (`class-feature-level.ts`), or loop over `featureClasses(doc)`, never `identity.classes` directly: aligned-class prestige options (Mortal Talents, Aligned Class) add levels of class features without adding class levels. Hit Dice, BAB, saves, skill ranks, favored class bonuses, character level and class-level prerequisites keep the raw `identity.classes` level. A new subsystem is a new function in whichever `collect/*.ts` file it belongs to (a new file if none fits) plus one entry in `collect.ts`'s `SUBSYSTEMS`; forgetting the second half is the one way to write a collector that silently never runs.
4. **Consumption.** The `Change` targets `"landSpeed"`. `compute.ts`'s `applySpeedTarget(speeds, collected, "land", "landSpeed")` sums every modifier targeting `"landSpeed"` into `speeds.land`. This is the step that's easy to get wrong when adding a _new_ target: **`targets.ts`** is the single source of truth for which `Change.target` strings `compute.ts` actually reads (`APPLIED_TARGETS`/`APPLIED_TARGET_PREFIXES`, built by grepping every `forTarget(` call site). If you invent a new target string, it silently collects-and-does-nothing unless you also wire a consumer in `compute.ts` **and** register the target in `targets.ts` -- otherwise the UI's "partial application" badge lies. `oracle-curses.ts`'s own Wasting curse (`chaSkills` target) is a real, documented instance of this exact gap: the vendored data itself uses a `chaSkills` group target that `compute.ts` never fans out to individual `skill.*` entries, so that curse's -4 penalty is inert on the derived sheet today (see `medium-spirits.ts`'s doc comment, which cites it explicitly). Don't repeat it -- check `targets.ts` before picking a target string.
5. **Test.** `packages/engine/test/oracleMysteryCurse.test.ts` is the fixture: build a Level 5 oracle with `oracleCurse: "lame"`, `compute()` it, assert `speeds.land === 20` (30 base - 10). A second test asserts an unknown curse tag computes byte-identical output to no curse at all, and a third asserts a non-oracle with a stale curse field is likewise unaffected -- the same three-shape test pattern (real effect / unknown id / wrong class) is worth writing for any new module.

Most of the 40-odd per-class modules (`arcanist-exploits.ts`, `witch-hexes.ts`, `rage-powers.ts`, `magus-arcana.ts`, `alchemist-discoveries.ts`, ...) follow this exact five-step shape: schema field → definition table with `changes: Change[]` → a gated collector in `collect/` registered in `SUBSYSTEMS` → an existing consumer in `compute.ts` (or, if none exists yet, a new one plus a `targets.ts` entry) → a fixture test. Many entries in these tables are `changes: []` with only `contextNotes` (a prose reminder shown in the UI, never fed through the collectors) -- that's the honest choice for an ability that's genuinely conditional/situational/triggered rather than a flat always-on number (see `judgments.ts`'s Resistance/Smiting entries, or almost any `displayOnly` cavalier order ability in `cavalier-orders.ts`). Don't invent a `Change` for something that only sometimes applies; a note is more honest than a wrong number.

When such a note states a save DC, write it as one of the phrases `feature-save-dc.ts` already knows (`"DC = 10 + 1/2 witch level + Int mod"` and friends) rather than inventing a new spelling: `resolveClassFeatures` swaps every recognized phrase for the number it works out to for this character before the note reaches the UI. An unlisted phrasing isn't an error -- it just passes through as the formula, which is what the sheet used to show for all of them. Adding a class means adding one entry to `SAVE_DC_PHRASES`, not a parser.

One exception to "a note is more honest than a wrong number": a bonus that always applies but only against a _category of effects_ ("+2 vs. poison", "+4 vs. spells and spell-like abilities") is expressible. Give the `Change` a `saveCategories` list drawn from `save-categories.ts`'s vocabulary, and it stays out of the save's headline total while producing a situational total underneath it (`ResolvedStat.conditionals`). Only promote a bonus when the whole of it fits the vocabulary; where it reaches past what the vocabulary carries, apply the part that fits and leave the rest in the note. The tracked creatures (companion, eidolon, phantom, familiar) don't go through `computeSave`, so anything they need calls `resolveSave` directly.

The same shape exists for combat maneuvers: a bonus scoped to named maneuvers ("+2 on trip attempts", "+4 to CMD against disarm") takes a `maneuverCategories` list drawn from `maneuver-categories.ts`'s ten-key vocabulary, stays out of the cmb/cmd headline totals, and surfaces as `DerivedSheet.cmbConditionals`/`cmdConditionals`. Whether the bonus guards your attempt or your defense is the `Change`'s own `cmb`/`cmd` target, so unlike saves there is no confinement axis and no parent graph -- the vocabulary is just the ten maneuvers. Flat-footed CMD deliberately takes no conditional lines.

A second, less common shape is the **toggle-buff pool** (`judgments.ts`, wired through `resources.ts`'s `ToggleBuffOption`): instead of a `build.*` field selecting one fixed option, the player activates/deactivates entries at the table (like a buff), and each one's `changes[]` only takes effect while active. Use this shape when the class feature is RAW a stance/toggle (a Judgment, a Bold Stare) rather than a permanent build-time pick.

### 3.2 Add a buff or condition effect

Buffs (temporary magical/mundane effects) and conditions (afflictions like shaken or prone) are largely **already vendored** -- `RefData.buffs`/the `CONDITIONS` table in `conditions.ts` carry their own `changes[]` in the same `{ formula, target, type }` shape as everything else, because Foundry's own data model for these already matches this engine's typed-modifier model (see `docs/design.md` §4: "Buffs already ARE the typed-modifier model"). `collect/live-state.ts`'s `collectActiveBuffs` applies `doc.live.activeBuffs[*].changes` directly; `collectConditions` applies `CONDITIONS[condId].changes` directly. Most of the time, adding a new buff means nothing in the engine -- it's a data problem (is the buff correctly vendored?), not a code problem.

The recipe you actually need is for the case where a vendored buff's own `changes[]` is _missing_ a numeric effect its published description promises -- `buff-effects.ts`'s `BUFF_CHANGE_PATCHES`. Worked example: **Rage (Unchained)**, whose description text grants temporary HP per Hit Die, but the vendored `changes[]` never got a matching entry (a vendored-data gap, not an engine bug).

1. Author the missing `Change` as a `const`, with a doc comment citing the exact RAW text and the tier breakpoints (`buff-effects.ts`'s `RAGE_UNCHAINED_TEMP_HP`).
2. Register it in `BUFF_CHANGE_PATCHES`, **keyed by the buff's display `name`**, not its `RefData.buffs` id -- the id is a content hash that can shift on a data-pipeline rebuild (`refdata-update` skill), while `ActiveBuff.name` is a stable snapshot taken at activation time regardless of which UI path toggled the buff on.
3. `collectActiveBuffs` applies `BUFF_CHANGE_PATCHES[buff.name] ?? []` alongside the buff's own vendored `changes[]` automatically -- no new wiring needed once the entry exists.

Conditions follow the same "mostly vendored, patch only if truly missing" posture, though there's no per-condition patch table today since none has needed one yet -- if you find a gap, mirror `BUFF_CHANGE_PATCHES`'s shape (name-keyed, doc-commented with the RAW citation) rather than editing `conditions.ts`'s vendored data in place.

Buff-gated build choices are the other buff-adjacent pattern worth knowing: a hand-authored `Change` can carry `activeWhenBuff: { buffIds?, effectTags?, requiredEffectTags? }`, consulted by `collect/shared.ts`'s `buffGateSatisfied()` through the context's `gateOpen`. Use this when a permanent build choice's bonus should only apply while a _separate_ buff is active -- e.g. a barbarian rage power that only works "while raging" (`rage-powers.ts`'s Raging Climber). `buffIds`/`effectTags` are one OR group; `requiredEffectTags` is a separate AND group whose every entry must also be active, which is how a conjunction like "Crane Style is on AND you are fighting defensively or using total defense" is expressed without inventing a combined toggle (`feat-effects.ts`'s `crane-style`). A gated-but-inactive change is simply omitted from the collected list, not pushed through with a forced `applied: false` -- see `buffGateSatisfied`'s doc comment for why.

### 3.3 Add a feat effect

Feats are hand-authored in `feat-effects.ts`'s `FEAT_EFFECTS`, keyed by a normalized slug of the feat's name (`featNameSlug`, e.g. `"Iron Will"` → `"iron-will"`) rather than by `RefData.feats` id, because feat ids are opaque Foundry UUIDs that can shift between data versions while names are stable. Three entry shapes:

- **`StaticFeatEntry`** -- unconditional `changes[]`, applied whenever the character has the feat. Example: `toughness` (`+max(3, HD)` HP).
- **`ChoiceFeatEntry`** -- the feat needs a player-picked value. `collect/feats.ts` reads `doc.build.featChoices[featId]` and, if set, calls `entry.build(choiceId)` to get the changes; unset means "no changes yet," never a crash. The `choice.type` axes are `skill`/`weapon`/`school` (option lists built from refData/doc in `apps/web/src/model/feats.ts`), `options` (the entry carries its own fixed `{id,label}` list -- Angelic Flesh's four manifestations), `energy` (the shared `ENERGY_TYPES` five), and `craft`/`perform`/`profession` (the character's OWN skill instances of that family, so `build()` receives a full instance id like `crf.alchemy` and targets `skill.<id>`).
- **`SituationalFeatEntry`** -- attack/damage tweaks that only apply under a condition the player judges at the table (Power Attack's grip choice, a range requirement). These are **never** read by the collectors/`compute()` at all -- they live in a separate `SITUATIONAL_FEAT_EFFECTS` map, folded in only by `apps/web/src/model/savedRolls.ts` at resolve time, so it's structurally impossible for one to leak onto the always-on derived sheet.

Lookup precedence between the hand-verified table and the machine-extracted one (§3.4) goes through a single chokepoint, `resolveFeatEffect()` in `feat-effects-resolve.ts`: hand-verified wins whenever a slug exists in both, so the two tables can never double-apply the same feat. Both `collect/feats.ts` and the builder's choice-picker UI call this resolver rather than touching either table directly -- if you're adding a feat, you only ever add to `FEAT_EFFECTS`; you never need to check `FEAT_EFFECTS_EXTRACTED` for a collision.

**The hybrid prerequisite rule** (this is a builder/`apps/web` concern, not an engine one -- feat _mechanics_ live in the engine, feat _prerequisite gating_ lives in `apps/web/src/model/prereqs.ts`): PF1 feat prerequisites in the vendored data are free text (`<p>Prerequisites: Str 13, Power Attack, base attack bonus +1.</p>` -- no structured field at all, per `docs/design.md` §4). `prereqs.ts` hard-blocks selection only on prerequisites it can reliably parse as **structured signals** -- an ability-score minimum, a BAB threshold, a caster-level threshold, a class-level requirement ("fighter level 4th", optionally "or base attack bonus +6"), or a required feat (extractable from the vendored `@UUID[...]` reference embedded in the prose). Ability scores, required feats and class levels are read through the engine's prerequisite stand-ins (§3.11), so a brawler meets "fighter level 4th". Anything else -- skill ranks, a class feature, an alignment requirement -- is **soft-warned only**: shown to the player, never blocking the pick. `filterProseFragments` additionally suppresses a prose fragment once a matching structured check has confirmed it's met, so a satisfied `Dex 13` doesn't show both a green check and a redundant prose warning. **Never promise perfect prereq enforcement** when documenting or building against this -- the hybrid posture is deliberate, not a gap to be closed.

### 3.4 What the `*-extracted` files are

Two directories hold **machine-assisted, not machine-generated**, content: `feat-effects-extracted.ts` and `archetype-extracted/*.ts` (one file per class, plus `index.ts` aggregating them and `types.ts` holding shared types). These are the product of a one-time batch-extraction pass: an AI agent read every vendored feat/archetype-feature description in a class's slice, classified each into a bucket (`numeric` / `situational` / `subsystem` / `blocked` for archetype features -- see `archetype-extracted/fighter.ts`'s doc comment for the exact rubric), and, for the `numeric` bucket, wrote an ordinary hand-typed `Change` plus two extra fields: `confidence: "high" | "medium" | "low"` and `provenance: string` (the exact source sentence the number came from).

**There is no script that regenerates these files.** Don't confuse them with `packages/data-pipeline/data/*.json`, which genuinely _is_ machine-generated -- `bun run data:build` rebuilds every one of those from the vendored Foundry YAML, and hand-editing that JSON directly is the thing you must never do (edit `packages/data-pipeline/src/config.ts` or `supplements.ts`, then rebuild -- see the `refdata-update` skill). The `*-extracted.ts` files in `packages/engine/src` are the opposite: ordinary checked-in TypeScript source, written once by following a documented methodology, and extended the same way -- by hand (or by an AI agent repeating the same methodology) for a new class or a new feat, never by running a command. `archetype-extracted/index.ts`'s doc comment spells out the per-class file convention for anyone adding a class: one new `<class-tag>.ts` file exporting `<CLASS>_ARCHETYPE_EFFECTS_EXTRACTED` and `<CLASS>_ARCHETYPE_FEATURE_CLASSIFICATION`, plus one import + one object-spread line in `index.ts` -- no other file changes.

The rule that _does_ hold for these files: never add an entry without its own `provenance` quote and an honest `confidence` rating, and never promote a `situational`/`subsystem`/`blocked`-bucketed feature into a `Change` just because it would be convenient -- the classification audit is as much the deliverable as the effects table, since it's what lets a future pass (or a human reviewer) find what's still unmodeled.

**Three routes model an archetype's replacement of a scaling base feature** (fighter Armor Training is the archetype-dense case), and picking the wrong one double-counts, so check which already applies before adding anything:

1. **Whole-grant pairing** -- `pairedBaseFeatureUuid` suppresses the base grant entirely. Correct only when the archetype's features, in union, replace _every_ tier (most fighter archetypes do: each tier has its own replacing feature at 3rd/7th/11th/15th).
2. **Suppress + backfill** -- the pairing suppresses the whole grant AND the archetype's own vendored "Armor Training" row carries the kept/modified schedule as an extracted effect (dragoon, mobile fighter, tactician, rondelero duelist, weapon-bearer squire, cyber-soldier, child of Acavna and Amaznen). The vendored restatement row's truncated text usually _is_ the kept schedule -- read it before calling it a duplicate.
3. **`ARCHETYPE_TIER_REPLACEMENTS`** (`archetype-tier-replacements.ts`) -- for the residue where the base grant must stay live with individual tiers removed (Unbreakable, unarmed fighter): `collect/class-features.ts` substitutes the kept-tier count for the vendored formula. The same table's `"bonus feat"` kind subtracts single traded-away bonus-feat instances from the class's slot budget (`apps/web`'s `model/feats.ts`), unioned with vendored leveled `replacesSlot: { kind: "bonus feat" }` entries (monk/warpriest/swashbuckler archetypes carry those upstream). Entries key off the feature's own id, gate on the replaced tier's _gain_ level (not the feature's grant level), and claim conflict slot keys so two archetypes trading the same tier hard-block in the picker.

### 3.5 Add a granted-power patch (domain/school/inquisition)

A cleric/inquisitor domain, wizard arcane school (or focused school), and inquisitor inquisition all resolve their granted powers through one shared function, `collectGrantedFeatures()` (`archetypes.ts`) -- used for the class-feature display list and uses/day resource pools. It has the same shape `collectModifiers` does: one function per source under `granted-features/`, run from the ordered `GRANT_SOURCES` list, so adding a new source of grants means a function there plus one entry in that list. Unlike a base class feature's own `changes[]` (§3.1, walked directly by `collectGrantedClassFeatures`), nothing walked a _granted_ power's `changes[]` before `granted-power-effects/`: a domain power whose text plainly promises a bonus could sit inert forever.

Worked example: **Guarded Mind** (Void domain and its Isolation/Stars subdomains), "+2 insight bonus on saving throws against all mind-affecting effects" -- the same save-category shape §3.1 describes, just reached through a different collection path.

1. Author the `Change` in the right file under `granted-power-effects/`: `domains.ts` for cleric/inquisitor domains, subdomains, and druid nature-bond domain picks (all three resolve to `origin.kind: "domain"`); `schools.ts` for wizard arcane/focused schools (`origin.kind: "school"`); `inquisitions.ts` for inquisitor inquisitions (`origin.kind: "inquisition"`).
2. Key it by the granted power's `name`, matching `CLASS_FEATURE_CHANGE_PATCHES`'s rationale (§3.1) -- but the uniqueness check is wider here: the name has to be unique across _every_ catalog `collectGrantedFeatures` can reach (domains, subdomains, schools, focused schools, inquisitions), not just the one file being edited.
3. `collect/class-features.ts`'s `collectGrantedPowerPatches` calls `collectGrantedFeatures()` itself, filters to the `"domain"`/`"school"`/`"inquisition"` origins (every other origin -- bloodlines, hexes, rage powers, ... -- already has its own dedicated effect path, so it's deliberately excluded here to avoid a double-apply), looks up `GRANTED_POWER_CHANGE_PATCHES[grant.name]`, and evaluates with `@class.unlevel` set to the _granting_ class's level -- no new wiring needed once the entry exists.
4. As with every hand patch table in this package: never apply the granted power's own vendored `changes[]` here, only the hand-authored patch -- and only for an unconditional, self-facing number. Same "note is more honest than a wrong number" posture as §3.1.

### 3.6 Add a choose-one pick (`build.pickChoices`)

Some entries need a fixed selection locked in when they're gained (an energy type, a class skill) rather than a per-attack situational judgment -- `build.pickChoices` is the general-purpose store for this, keyed `"<namespace>:<entryId>"`, unioned into a `CharacterDoc` alongside `build.featChoices` (§3.3's narrower feat-only axis). The pattern originates with rage powers' Energy Resistance (`rage-powers.ts`'s `choice`/`choiceChanges` fields, keyed `ragePower:<powerId>`) and now covers four namespaces: `ragePower:`, `trait:` (`trait-effects-extracted.ts`'s `TRAIT_CHOICES`), `archetypeFeature:` (`archetype-effects.ts`'s `ArchetypeFeatureEffect.choice`/`.choiceChanges`, also on the machine-extracted per-class tables), and `classFeature:` (`class-feature-effects.ts`'s `CLASS_FEATURE_CHOICES` for a base class feature, or `granted-power-effects/schools.ts`'s `GRANTED_POWER_CHOICES` for a granted power -- both share the `classFeature:<id>` storage key even though they're consumed by two different collectors, since the entry's own vendored id is what's stable, not which loop happens to walk it).

Every namespace shares one shape: a `choice: { label: string; options: readonly {id,label}[] }` descriptor plus `choiceChanges: Record<optionId, Change[]>`. The consuming collector reads `doc.build.pickChoices["<namespace>:<id>"]`, looks up that option in `choiceChanges`, and applies its `Change[]` through the normal `evalChange` path -- no stored pick, or a stale option id no longer in the table, emits nothing, same posture as an unset `featChoices` entry. A class-skill grant (rather than a numeric bonus) doesn't ride `choiceChanges` at all -- it needs its own per-option list mirroring `TraitDef.classSkills`/`ExtractedTraitEntry.classSkills` (see `TRAIT_CHOICES`' `choiceClassSkills`), consumed wherever the base grant already flows (`traitGrantedClassSkills`, not the `evalChange` loop).

The trait namespace additionally supports a **family variant** for picks over the character's own Craft/Perform/Profession instances, which can't be enumerated into a fixed option list ahead of time: `choice: { families: readonly ("craft"|"perform"|"profession")[]; label }` with `familyChangeTemplate(instanceId)` / `familyClassSkillTemplate(instanceId)` in place of the static maps (the trait analog of a feat's `build(choiceId)`; the stored pick value is the full instance id, e.g. `crf.alchemy`). Web-side, `TraitRow` enumerates the options from the doc via the same helper the feat picker's craft/perform/profession axes use (`featChoiceOptions` in `apps/web/src/model/feats.ts`).

Cleanup on deselect is a per-namespace concern, not automatic: `apps/web/src/model/ragePowers.ts`'s `toggleRagePower` and `model/traits.ts`'s `toggleTrait` both drop their own namespace's stale key when the declaring entry is removed, and `model/doc.ts`'s `setArchetypes` does the same (given a `RefData` to resolve which features belonged to the removed archetype) for `archetypeFeature:`. `classFeature:` has no such seam yet -- `removeClass` has no `RefData` in scope to enumerate a removed class's feature ids -- so a stale `classFeature:` pick is inert (the class-feature loops only ever walk the character's current classes) but not purged; a future wave threading `RefData` through class removal would close that gap.

### 3.7 Route a master feature onto the tracked animal companion / mount

The tracked companion (`build.animalCompanion`, derived by `companion.ts`'s `deriveCompanion`) has its own stat block, so a master-side feature that modifies the COMPANION's numbers must never become a normal `Change` on the master's sheet -- it goes in `companion-master-effects.ts` instead, keyed by feat slug (`COMPANION_EFFECT_FEATS`) or archetype-feature classification key (`COMPANION_EFFECT_ARCHETYPE_FEATURES`, with an explicit `archetypeId` + `minLevel` gate).

An entry has two effect surfaces:

1. **`changes`** -- Change-shaped stat effects on the companion (ability ids, `ac`/`nac`/..., saves, `skill.*`, `attack`, `damage`, `*Speed`, `init`). Each entry becomes one synthetic `ActiveBuff` and rides `routeSharedBuffs` (`shared-creature-buffs.ts`), the same pipeline shared buffs and the companion's own conditions already use -- typed stacking and per-source provenance come free. Formulas evaluate against the MASTER's roll data, so `@classes.<tag>.level` works. Only targets that router buckets are honored; anything else silently does nothing, so check the bucket list in its doc comment first.
2. **Structured fields** the buff route can't express: `level` (effective-druid-level contributions -- `grants: true` entries CREATE a companion like a class source does, Animal Ally being the canon example; `grants: false` entries only boost an existing one, the Boon Companion shape) and flat `bonusTricks`/`bonusFeats` count additions. Contributions floor at 0 and the summed effective level stays capped at total character level in `companionEffectiveLevel`.

`collectCompanionMasterEffects(doc, refData)` resolves the active entries (it, not `companion.ts`, takes `RefData` -- the companion module stays pure); the web's `deriveCompanionSheet` passes the result into `deriveCompanion`. Register any new table in `scripts/mech-coverage.ts`'s wired checks in the same change, and verify the vendored description text before wiring -- classification notes have misquoted numbers more than once.

Out of scope by design: multi-companion splits (one tracked stat block), species-list expansions beyond `BASE_COMPANIONS`, master-facing mounted-combat numbers (those are ordinary master-sheet rulings), and familiar/eidolon/phantom internals (their own modules).

### 3.8 Route a per-weapon-type Dex-to-damage grant (Gun Training family)

A handful of gunslinger-family features grant "Dex modifier to damage" with a firearm the player either picks freely (Gun Training itself, and most archetype reflavors) or with an entire handedness category at once (Musket/Pistol Training) -- neither shape fits a plain `Change`: a picked weapon TYPE has no schema field to key off of, and a handedness split has no vendored `WEAPON_GROUPS` tag on its own. `gun-training.ts` covers both shapes directly rather than forcing them through `CLASS_FEATURE_CHANGE_PATCHES`.

Each `GunTrainingGrant` in `GUN_TRAINING_GRANTS` is either:

- **`{ kind: "picks", unlockLevels }`** -- a free-text picker, one more slot unlocking at each listed class level. `build.gunTrainingPicks[classTag]` stores the picks in order; a weapon qualifies when its `name`/`group` matches one of the picks unlocked at the character's current level (`picksMatch`, the same free-text substring convention `rogueFinesseTrainingMatches` uses for Finesse Training). An optional `pickGroupTag` names a `WEAPON_GROUPS` slug (e.g. `"crossbows"` for Bolt Ace) purely as a hint for a picker UI's option pool -- matching itself never consults it.
- **`{ kind: "groups", groups, minLevel }`** -- no player choice: every weapon carrying one of the listed `WEAPON_GROUPS` tags qualifies once `minLevel` is reached. Musket/Pistol Training use the pipeline-synthesized `firearms-two-handed`/`firearms-one-handed` tags (`weapon-groups.ts`) this way.

An archetype either gets its own `archetypeId` entry (replacing the base grant outright, same class-tag resolution rule Weapon Training-style routes use) or, if it loses Gun Training to something this vocabulary can't express (a different subsystem entirely, or a category with no `WEAPON_GROUPS` tag to scope a picker to), its id goes in the base entry's `suppressedBy` list instead -- otherwise the base picks grant would stay (incorrectly) active for an archetype that no longer has it. An archetype that only widens what a normal pick can name, without replacing the feature, needs neither: the base entry already covers it. `gunTrainingMatches(doc, weapon)` (consumed by `computeWeaponAttacks` as the ranged counterpart to `rogueFinesseTrainingMatches`) is the single entry point -- resolve archetype grants first, fall back to the base grant unless suppressed, same two-step every caller needs.

This route only ever carries the Dex-to-damage half. `ResolvedWeaponAttack` separately surfaces `rangeIncrement` and, for anything flagged as a firearm, a `firearm: { misfire?, capacity?, touchRangeFt? }` display block (touch AC within the first range increment for an early firearm, the first five for advanced/modern) -- both are read-only sheet display, not adjustable by any deed or Change. Misfire-chance adjustments, a broken-firearm state, reload economy, and deed action mechanics remain entirely unmodeled.

### 3.9 Widen a weapon's threat range

"Gains the benefit of the Improved Critical feat" is not a bonus and can never be a `Change`: it rewrites the weapon's crit line rather than adding to a total, and the rules forbid two such effects from combining. `crit-range.ts` resolves it per weapon, the way `dex-weapon-feats.ts` resolves the Weapon Finesse family, and `computeWeaponAttacks` reads the result into `crit` plus a `critWidenedBy` provenance string the sheet prints under the attack line.

Two routes feed it. A FEAT whose whole effect is the doubling goes in `CRIT_RANGE_FEATS` (keyed by name slug) and matches the weapon-type pick stored in `build.featChoices` / `build.extraFeats[].choiceId` -- add the slug there and to `MECHANICAL_FEAT_CHOICES` in the web layer's `model/feats.ts` so the picker appears. A CLASS FEATURE goes in `CRIT_RANGE_GRANTS`, which follows the same class-tag/archetype resolution `GUN_TRAINING_GRANTS` documents above (an archetype that reflavors the feature gets its own entry; one that trades it away for something else goes in the base entry's `suppressedBy`). A grant's scope is either a list of `WeaponInstance.group` slugs or `piercingLightOrOneHanded`, the damage-type-plus-handedness family that reads `WeaponRef.damageTypes`/`weaponSubtype` because it cuts across the `WEAPON_GROUPS` taxonomy.

The one rule to preserve when adding a route: the doubling only ever applies to a range still equal to the vendored `WeaponRef.critRange`. A stored range that has moved off it was already widened (the weapon picker applies keen at pick-time) or was typed in by hand, and a weapon with no `weaponId` has no base to double at all -- all three are left exactly as stored. Only ever ADD a source; never change that guard to double whatever is stored.

### 3.10 Look something up in `RefData`

`RefData` collections are keyed by Foundry id, so anything keyed by a _tag_ -- a class, a class feature, a domain -- used to be a `Object.values(...).find(...)` linear scan, and an archetype's features a scan of all 6,007 of them. Those scans ran several times per `compute()` and grew with every content wave.

`refdata-index.ts` holds the tag- and id-keyed maps instead: `classByTag`, `classFeatureByTag`, `domainByTag`, `subdomainByTag`, and `archetypeFeaturesOf` (that archetype's features, in collection order -- several callers apply swaps last-wins over it, so the order matters). The index is memoized per `RefData` object in a `WeakMap` rather than built by a loader, because RefData reaches the engine three ways and only one of them goes through a loader this repo owns. Every collection read tolerates a missing one, since tests and callers both hand in partial `RefData` stubs.

Reach for a helper rather than writing a fresh scan; if you need a lookup shape that isn't there, add it to the index instead of scanning at the call site. `packages/engine/test/computePerfCanary.test.ts` is the canary that notices when this stops being true -- a maximal character (twenty classes, eight archetypes, a pick from every catalog) against a deliberately loose wall-clock budget. It exists to catch an order-of-magnitude drift, not to benchmark; widen its threshold only for a measured, understood change.

### 3.11 Add a stand-in ("counts as")

A rule that lets one thing count as another is never a bonus, so it can't be a `Change`. `stand-ins.ts` holds them all in one registry, `STAND_INS`, with five kinds:

- **`ability`** -- one ability modifier feeds a term in place of another, on a `SubstitutionSlot`: AC, CMB/CMD, initiative, attack/damage, Reflex and Will, or one skill (`skill.per`, a family `skill.pro`, a group `skill.knowledge`). Highest-wins by default (the text says "can use"); `mandatory` for "uses X instead of Y", which applies even when lower; `keepPenalty` for "you must apply both your Strength penalty and your Dexterity modifier".
- **`skill`** -- one skill's whole total replaces another's. Versatile Performance emits these from `build.versatilePerformance` (`versatile-performance.ts`) rather than the registry, since the player picks the Perform type.
- **`feat`**, **`classLevels`**, **`prereqAbility`** -- what the character counts as having when qualifying for feats. These never touch the derived sheet; `prereqStandIns(doc, refData)` hands them to the web layer's prereq checker. `classLevels` names the class whose levels it converts (`fromClass`): two conversions of the same class's levels overlap (a kensai's Fighter Training and the magus's own), different classes add.

Key an entry by the granting entry's name slug where the name is unambiguous, by `ArchetypeFeature.id` for an archetype feature, and by id or grant uuid for a vendored racial trait, a character trait, or a class feature with a generic name ("Bonus Feat"). `collectStandIns` walks class features (archetype swaps respected), archetype features, feats, traits, racial traits, oracle revelations and domain/school/inquisition powers, so adding an entry needs no wiring. The guard test in `standIns.test.ts` fails when a key no longer names a real entry.

### 3.12 Grant precision dice (sneak attack and kin)

Extra dice that apply only against a flanked, unaware or adjacent target are a rider on the attack line, never part of `damageBonus`. A source is an ordinary `Change` whose target is `precision.<kind>[.<scope>]` and whose formula is a dice count: `precision.sneakAttack` for every weapon, `precision.sneakAttack.firearm` (or `.melee`, `.ranged`) for one slice of them. Kinds, their die size, trigger text and rule reminders live in `PRECISION_KINDS` (`precision-damage.ts`); a new kind is one entry there. Base classes add their schedule in `precision-class-grants.ts` (keyed `"<classTag>:<feature name>"` into `CLASS_FEATURE_CHANGE_PATCHES`); an archetype grant is a `c(formula, "precision.sneakAttack")` entry in its class's `*-extracted` table. The collectors rewrite the modifier's source to "Rogue 5" or "Inquisitor 7 (Sanctified Slayer)", which becomes the per-source provenance on `ResolvedWeaponAttack.precision` and `DerivedNaturalAttack.precision`. Same-kind sources stack into one rider; if an archetype restates a base schedule it must also swap the base grant out (`ADDITIONAL_SWAP_TARGETS` in `archetypes.ts`) or the dice double. Hidden strike reads the vigilante specialization, which formulas cannot, so `collectPrecisionSources` adds it directly.

## 4. Testing

Every non-trivial engine behavior gets a **hand-computed fixture test** against the real vendored data, loaded via `loadRefData()` from `@pf1/data-pipeline` -- not a mock `RefData`. The pattern, visible in essentially every file under `packages/engine/test/`:

```ts
import { loadRefData } from "@pf1/data-pipeline";
import { compute } from "../src/index.js";

const ref = loadRefData();

function makeDoc(/* ... */): CharacterDoc {
  /* minimal but complete CharacterDoc */
}

describe("compute() + build.oracleCurse (Lame)", () => {
  it("a Lame oracle 5 (Human, base land speed 30) loses 10 ft. of land speed", () => {
    const withCurse = compute(makeDoc([{ tag: "oracle", level: 5 }], "lame"), ref);
    expect(withCurse.speeds.land).toBe(20);
  });
});
```

Because the test runs against real vendored data, it exercises the actual class/race/feat lookups a production sheet would, not a hand-rolled stand-in that could silently drift from the schema.

**Convention: cite the rulebook source for every expected number**, so a human (not just the original author) can re-derive it without trusting the test blindly. Existing tests cite a CRB/APG page number or a live aonprd.com page (e.g. `tempHp.test.ts` cites "Paizo FAQ / CRB p. 208"; `judgments.test.ts` cites "aonprd.com's live Inquisitor class page"). Do the same for any new fixture: a bare `expect(x).toBe(37)` with no citation is a test nobody can review.

**The licensing constraint, verbatim in spirit** (`docs/design.md` §6, `CLAUDE.md`): the engine is a clean-room reimplementation, licensed AGPL-3.0-or-later specifically because part of it was written with LLM assistance whose training data plausibly includes Foundry's GPL-3.0 `pf1` system source. Foundry's system code (`apply-changes.mjs`, `formulas.mjs`) may be used **only as a behavioral test oracle** -- run their code and this engine's code against the same input, compare the two _outputs_, and if they diverge, fix the divergence. Never open their source to see _how_ they computed a result, never copy or transcribe a line of it, and never let a test assertion's derivation trace back to "because their code does X" instead of "because CRB p. N says X." If you genuinely need to validate a tricky stacking or formula edge case against their behavior, do it by running their system in Foundry and recording the observed input/output pair as your fixture's citation -- not by reading their `.mjs` files.

### 4.1 The guard tests

Alongside the fixtures, a handful of tests check conventions rather than numbers. They cost nothing to run and fail loudly when a recipe above is followed almost-correctly:

- **`targetRegistration.test.ts`** parses every `src/` file and fails on a hand-authored `Change` whose `target` is not in `targets.ts`. An unregistered target is collected and dropped: the number never reaches the sheet and nothing complains. If the effect genuinely has no sheet line to land on (`reach`, `concentration`, `critConfirm`), it belongs in `contextNotes`, where the player at least reads the reminder.
- **`effectTableCollisions.test.ts`** asserts the hand-authored and machine-extracted tables for feats and archetype features share no key, and the same for the three by-origin granted-power tables. A shared key means one entry is unreachable, and a fixture written against it passes for the wrong reason.
- **`formulaFuzz.test.ts`** throws generated and corrupted formulas at the DSL. `parseFormula` and `tryEvaluateFormula` may only ever raise `FormulaSyntaxError` -- that is the exception `collect.ts` and the homebrew change editor catch, and anything else is a crash on data a bump could introduce.
- **`bun run knip`** fails on an unused export or dependency anywhere in the workspace, in CI too. Drop the `export` (lint then flags the declaration if nothing in the file uses it either) rather than adding an ignore.
