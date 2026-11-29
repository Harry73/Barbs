---
name: barbs-foundry-dev
description: Develop and test the Barbs game system for Foundry VTT v14 (barbs/vtt). Use for any work on the system — abilities and their automation, effects, cards, sheets, rules — and for testing it, from tsc and the headless smoke test up to driving a live Foundry client in headless Chrome (live tests, the catalog sweep, screenshots). Covers the repo layout, the dev loop, Foundry v14 traps that have bitten this project, the system's architecture and rulings, and how to commit.
---

# Barbs on Foundry VTT v14

Barbs is a d100 TTRPG. `barbs/vtt` rebuilds its old Roll20 sheet and API scripts as a client-side Foundry v14 game
system. The user (Ian) is the only tester; he plays on Mac and on a Windows machine.

## Where things are

| What | Where |
|---|---|
| Repo | `/Users/ian.patel/go/src/github.com/DataDog/foundry/barbs` (remote `Harry73/Barbs`) |
| The system | `vtt/` (run npm here). `src/` TypeScript, `static/` templates/CSS/system.json, `scripts/` tooling |
| Rules source of truth | `rulebook/*.json` (abilities, classes, skills, conditions...). Follow it where Roll20 differs |
| Old Roll20 API (reference) | `api_scripts/barbs.js`, `api_scripts/components.js` |
| Foundry install (readable source) | `/Applications/Foundry Virtual Tabletop.app/Contents/Resources/app` (`client/`, `common/`) |
| Foundry data | `~/Library/Application Support/FoundryVTT/Data`; test world `barbs-test1` |
| PF2e checkout (design reference) | `/Users/ian.patel/go/src/github.com/DataDog/foundry/pf2e` |
| What's not done | `vtt/TODO.md`; `npm run todo` lists unautomated abilities with their text |
| Design notes | `vtt/README.md` is long and current: read the section for what you're touching |

`vtt/dist` is symlinked (junction on Windows) into Foundry's `Data/systems/barbs` by `npm run link`, so a build is
live in Foundry immediately.

## Dev loop

```bash
cd vtt
npx tsc --noEmit > /tmp/tsc.out 2>&1; echo "tsc $?"   # check the exit code: errors in scripts/ count too
npm run build:code                                    # code + templates + CSS; world can stay open
npm run build                                         # also compendium packs: the world must be CLOSED
npm run smoke                                         # headless model/catalog checks (~30 s)
npm run live                                          # tests in a real client (needs the world running)
npm run live -- --sweep [Class/]                      # cast every ability (minutes for the whole catalog)
```

Reloading in Foundry: code → F5; CSS → hard refresh (Ctrl/Cmd+Shift+R); `system.json` → restart the app.

## Foundry v14 traps (each one shipped a bug here)

- **Flags expand dotted keys.** `DocumentFlagsField`/`ObjectField` cleaning turns `{"Scene.a.Token.b": 1.5}` into
  nested objects. Never key flag data by a UUID or anything with dots: store `[uuid, value]` pairs (see
  `targetScales`, `segments`, `MultiplierPools`). The smoke test has a positive control for this.
- **Deleting something twice throws, and rejects the whole batch.** Cleanups race (undo vs. "concentration ended"
  hooks vs. zone removal). Use `deleteExisting(parent, type, ids)` / `deleteActorIfPresent` from
  `src/documents/delete-existing.ts`, never raw `deleteEmbeddedDocuments` in cleanup paths.
- **Effects from the same ability replace each other** (shared `flags.barbs.sourceKey`). An ability or zone that puts two
  different effects on one creature must give them distinct `key`s (`EffectSpec.key`). The smoke test checks self
  effects; zones get `zone` / `zone-<n>` keys.
- **A `const` read in a callback above its declaration** throws at runtime and tsc doesn't catch it. The smoke test runs
  `scripts/use-before-define.ts` over `src/`.
- **Characters start with every attribute at −10** (Buff/Concentration Limit 0). Test fixtures set them to 0.
- **Chat card HTML is a string.** Escape every user-typed name with `esc()` (`src/chat/html.ts`) where it's
  interpolated, not earlier (names travel through flags as plain text).
- **Players can't modify actors they don't own.** Anything done to a target goes through `requestOnActor` (runs locally
  if owned, else on the GM's client via the socket); GM-only things through `requestGM`. Payloads must be plain data.
  The trust model is "table of friends" (documented in `socket.ts`).
- **`data-tooltip` renders HTML**, so tooltips can have `<br>`. Font Awesome 7 Pro is bundled: any icon exists.
- **Handlebars helpers** `eq ne lt gt lte gte not and or` exist; use inline partials (`{{#*inline "x"}}`) for reuse in a
  template. Check templates compile with `node -e 'require("handlebars").precompile(...)'`.
- **fvtt-types is a beta.** Expect `as never` / `as unknown as` casts; don't fight the types, cast at the edge.
- **Region placement** is `canvas.regions.placeRegion(data, { create: false, onMove })`; region behaviors get events
  with `event.user.isSelf` to handle each once.

## Architecture in one screen

- **Abilities**: `src/abilities/classes/*.ts` hold `ABILITY_AUTOMATION["Class/Ability"]` (key spelled exactly as in
  `rulebook/abilities.json`). An entry declares `choices`, `cost`, `area` (with `zone`s), `shots`, `attack`, `heal`,
  `self`/`target` effect specs, `notes`... Helpers in `src/abilities/helpers.ts` (`strike`, `spell`, `line`, `status`,
  `blockSpec`, `action`, `spend`, `remind`). `src/abilities/use.ts` runs a cast: choices → aim → cost → self effects →
  roll → card.
- **Rolls**: `src/rolls/attack.ts` (`AttackBuilder`) folds in every active effect's roll modifiers, scoped by where the
  effect lives (`effectAppliesToAttack`: weapon effects only on its attacks, ammo on its shots, everything else
  always). Multipliers add within a character's pool and multiply across characters (`damage-math.ts`).
- **Effects** (`src/data/effect.ts`): one Bonuses list (`modifiers`): stat rows become core Changes on prepare; attack,
  on-hit, defense, block, and DoT rows are read where they apply. `triggers` (`src/triggers/`) react to events; "use"
  rows are action buttons on the Actions tab (`src/triggers/actions.ts`). Stack counters are `flags.barbs.stacks`
  (`@effect.stacks` in formulas). Templates are inactive effects that triggers grant.
- **Cards** (`src/chat/card.ts`): the attack card shows hits, roll properties, conditions; one Apply per card. Apply
  works out each target's damage (Evasion, target-dependent bonuses) and sends damage + conditions as one `hit`
  request; `src/effects/apply.ts` applies it (`applyHit`) and posts one message with one undo.
- **Undo** (`src/chat/undo.ts`): messages carry an `UndoRecord` of deltas; `mergeUndo` combines them.
- **Concentration** (`src/concentration.ts`), **zones** (`src/zones.ts`), **summons** (`src/summons.ts`),
  **reflections** (`src/rules/reflection.ts`).

## Rulings and conventions (settled with Ian; don't re-litigate)

- Every percent chance rolls **high**: `chanceCameUp(d100, chance)` (30% needs 71+). Crit, unblockable, lethality,
  on-hit chances, trigger chances, Evasion, Condition Resist.
- Unblockable and "can't miss" are decided when the attack is rolled, not on Apply.
- Only targeted attacks can be dodged (each hit rolls); areas can't, unless `area.evadable` (Ice Spear: everyone it
  hits rolls, and a dodge doesn't stop it). A dodged target gets no conditions (TODO to confirm).
- Vulnerability applies after AC/MR, before general damage reduction. DoTs bypass AC/MR. Bleed and Poison stack, Burn
  replaces. Cones are 90°. "+X%" adds points, "increased by X%" multiplies. Buff dice counts round down.
- Redirects (mirrors, Alter Course): +50% per redirect; a beam bouncing back through a creature hits it again; each
  redirect is its own card. Scatter Shards: aimed shots, one bounce off an enemy, a dodge stops the bounce.
- Death saves stay manual. Action economy isn't tracked (on purpose).
- More in `vtt/README.md` and the `TODO:` comments (open rules questions).

## Testing

Work up the levels; a lower level passing doesn't prove a higher one.

1. **tsc** — read the exit code; don't grep its output for `src/` only.
2. **Smoke** (`scripts/smoke.ts`): loads Foundry's own `common/server.mjs` (set the `CONFIG` stub first), then the
   system's modules through `vite.ssrLoadModule`. Validates every catalog entry and choice variant against the data
   models, damage math, predicates, formulas, card flag round-trips. No `Roll`, no canvas, no documents.
3. **Live tests** (`scripts/live.ts` + `scripts/live/tests.js`): a headless Chrome on a throwaway profile
   (`scripts/live/cdp.ts`, DevTools Protocol over Node's WebSocket) joins the running world as the passwordless
   Gamemaster and evaluates the tests in the page.
   - Check the world is up first: `curl -s localhost:30000/api/status` (`active: true`, `system: barbs`).
   - Each test gets `fixture()`: a scratch scene, a caster and two enemies with no AC/Evasion/MR/CR/crit, 1000 of
     everything. Scenes and actors are deleted after; chat is kept (Ian asked).
   - Helpers: `learn(actor, Class, Ability)` (from the compendium), `withChoices({...}, fn)` (answers the dialog),
     `target(...tokens)`, `latestCard(sourcePart, since)`, `click(message, action, { shift })` (shift skips
     Evasion/CR rolls), `equip(...)`, `weaponSys(category, damage)`, `health(actor)`, `equal`, `assert`, `until`.
   - Aiming: stub `canvas.regions.placeRegion` to return `{ shapes: [{ ...rotation }], polygonTree: { testPoint }, toObject }`
     pointed at chosen tokens.
   - Ad-hoc exploration: write a scratch file of `test(...)`s and run `LIVE_SCRIPT=/tmp/x.js node scripts/live.ts`.
   - Screenshots: set `window.SCREENSHOTS = [{ file, selector }]` in a test; the runner captures them after, then
     `read` the PNG to look at it. `ui.sidebar.expand()` first so chat is visible.
4. **Sweep** (`--sweep`): casts every automated ability with default choices, clicks every card button, undoes the
   cast, and reports errors, warnings, timeouts, and undo not restoring resources. "Holding no weapon" warnings and
   Rain of Wellness / Flash of Swords (the aim stub can't target them) are expected.

Habits that have paid off here:
- **Positive controls.** A new check that reports "clean" proves nothing until it fails on the bug it's for. Build the
  old code into the linked `dist` from a worktree (`git worktree add --detach ../../worktrees/barbs-control <sha>`,
  symlink `node_modules`, `npx vite build --outDir <repo>/vtt/dist --emptyOutDir false`), run the test, rebuild
  current code, remove the worktree. Don't swap files in the working tree with chained commands.
- **Timers in sweeps**: a `Promise.race` timeout must be cleared, or it fires into a later item's record.
- **Look at it.** Screenshot cards and messages after UI changes.
- **Reading world data**: the world's LevelDB is locked while Foundry runs; copy `Data/worlds/<world>/data/<db>` to
  `/tmp` and read it with `classic-level` from `vtt/` (the dependency lives there). Remember Ian may be testing on the
  other machine, so this copy can be stale.

## Commits

- Separate commits per request; push right after committing, without asking:
  `git -c credential.helper= -c 'credential.helper=!f() { echo username=Harry73; echo "password=$(gh auth token -h github.com -u Harry73)"; }; f' push https://Harry73@github.com/Harry73/Barbs.git master:master`
  (author `Ian Patel <ian.patel@yahoo.com>` is in the repo config; the active `gh` account stays ian-patel_ddog).
- Messages in Ian's voice (load `writing-like-me`): why first, then the mechanism, then honest caveats.
- Update `vtt/README.md` (and `vtt/TODO.md`) in the same commit when behavior changes.
