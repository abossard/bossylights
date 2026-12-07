# #499 slice 1: notes before its plan section

Planner, tenth session, 2 Dec. Facts read on `wip/499` at `f5e30a0` (`main` at `29fe083` is in it). Copy what holds into `plans/499.md`, section "Slice 1", before code. Nothing here is checked by a checker.

```mermaid
flowchart LR
  R["requirements.md<br/>81 rows"] --> C["check-proof.mjs<br/>in test:checks"]
  T["22 Playwright tests<br/>67 Rust scenario tests"] --> C
  C --> W["write-proof.mjs<br/>CI job summary"]
```

## Facts

| Fact | Where |
|---|---|
| Row shapes: `\| r-first60 \| ...` (12, a table), `- **f-engine (Q)** ...` (68, the letters in brackets vary: `(Q)`, `(N)`, `(F)`, `(Q, F)`, `(F, N)`), `- **t-laser-id** ...` (1, no brackets) | `docs/plan/requirements.md` |
| Playwright: 4 spec files, 22 `test(` calls (7, 1, 10, 4), 28 runs. No `reporter` line in either config. `playwright.shell.config.ts` runs only `shell.spec.ts` | `e2e/`, `playwright*.config.ts` |
| One test skips at run time, not in CI: `test.skip(hook === undefined && !process.env.CI, ...)` | `e2e/shell.spec.ts:585` |
| Rust: `crates/engine-server/tests/scenarios.rs` plus `scenarios/{performance,reroute,wire}/*.rs`, 67 tests, no `#[ignore]`, each a plain `fn` under its attribute (plan check) | |
| `npm run verify` runs every suite for each slice of this ticket: `scripts/` reaches everything | `scripts/verify.mjs:10` |
| Check scripts are named `scripts/check-*.mjs` and run in `test:checks` | `package.json` |

## Owner and lead, 20:21 UTC (mails 240, 242; two comments on #499)

| Word | What it means for the slices |
|---|---|
| Owner: "A, automation and tools for easy verification is key" | each slice gives one command with one readable result, and no agent judgement in a cell |
| Lead: a command like `npm run proof` | slice 1: `npm run proof` prints the table on this machine (the action `write-proof.mjs`, to stdout) |
| Owner: the table in a Claude artifact too | slice 2 writes `proof.json` (both tables). An artifact page cannot fetch from GitHub (the guide: fetch to other hosts is blocked). So `proof.json` is a file of the cockpit artifact; the lead publishes that one file after each merge into `main` (mail 241). Shape proposed: `{written, sha, rows:[{id, text, engine, app, light, tests}], rules:[{rule, check}]}` |

**Owner, 20:24 UTC (mail 243, a comment on #499 with 4 rows): "Including UI tests, screenshots and so on".** Fit: Playwright tests name rows (slice 1). In slice 2, CI keeps the screenshot of the last green run of each app-level row: Playwright `screenshot: "on"` in the CI run, `write-proof.mjs` copies the last screenshot of each named test to `shots/<row>-<n>.png` on the branch `proof`, and `proof.json` names the files in the row (`shots: [...]`); the lead uploads them to the cockpit with the table. Trap (`build-and-test`): a hidden web view does not draw, so a capture of the shell tests is blank; only the Chromium tests (`live-press`, `press`, `status`) give a picture. Say in the cell what has no picture. Write this into the section of slice 2 in `plans/499.md`. The comment also changes decision 2: the catalog suite (`ui/src/catalog`, `npm run test:catalog`) names rows too. And it adds one plant to slice 3: a UI row is green only when its check fails under a plant (for a row with no bytes: a plant in the UI, for example a control that shows the wrong state). A screenshot is evidence to look at, never the verdict.

## Proposed files (the floor said `write-proof.mjs` only)

| File | Kind | What |
|---|---|---|
| `scripts/proof.mjs` | calculations | `rows(text)`, `named(source, kind)`, `problems(rows, tests)`, `table(rows, tests)` |
| `scripts/proof.test.mjs` | tables | the tables of the floor, one test table each |
| `scripts/check-proof.mjs` | action | reads the list and the test sources, prints each problem, exit 1. Last step of `test:checks` |
| `scripts/write-proof.mjs` | action | writes `proof.md`; in CI also to `$GITHUB_STEP_SUMMARY` |

Open point for the plan: results. Option A (smaller): CI writes the table only after `npm test` is green, so each named test passed; no test skips in CI. Then slice 1 needs no JSON reporter, and the reporter comes with slice 3, which needs "which tests went red". Option B: the JSON reporter now. Recommended: A, and say in the table header "all tests passed in this run".

## First guess of the row names (read each test before you write its name)

| Tests | First guess | Doubt |
|---|---|---|
| `live-press.spec.ts`: the Blackout tests (cancelled touch, tapped Blackout stays dark, Enter toggles once, releases each held input) | `f-panic` | |
| `live-press.spec.ts`: a saved pad follows the engine, a refused press is shown, #432 off controls keep the focus, the Space test | `r-first60`, `r-visible` | read the Space test |
| `press.spec.ts`: save trouble and recovery | `f-project` | |
| `shell.spec.ts`: kill the shell, close the window, a second shell, a holder on the port, an engine that ends at start, a window that is hidden | no row fits well: `r-headless` says "no UI inside", not "the engine outlives the window" | a new row, in user words: the lights stay on when the window closes |
| `shell.spec.ts`: the engine reads the fixtures shipped with the app | `f-fixlib` | |
| `status.spec.ts`: a channel set through the API goes out as DDP | `f-ddp` | |
| `status.spec.ts`: shows the status, other version (#455 removes it), fonts from its own files | `r-visible`; fonts: no row | a new row or `r-license`: ask in the pull request text |
| `wire/blackout_on_the_wire` (3) | `f-panic`; the Master test: no row names Master | |
| `wire/who_wins_on_the_wire`, `wire/channels_won_one_by_one` | `f-playbacks` | |
| `wire/dmx_usb_pro` (6), `reroute/reroute_usb_health` | `f-usbdmx` | |
| `wire/pixels`, `wire/last_pixel`, `wire/streams` | `f-ddp`, `f-patch` | |
| `wire/shared_channel`, `wire/falling_dimmer_on_the_wire`, `wire/fog_and_haze` | `f-fixlib` | fog and haze is an `AGENTS.md` rule, not a feature |
| `wire/mover_step_on_the_wire` (3), `wire/held_lights` | `f-looks`, `f-programmer` | |
| `wire/waves_on_the_wire` (6) | `f-fx`, `f-matrix`, `f-chaser` | |
| `wire/health_on_the_wire` (13) | no row: output health | a new row: the app says when an output is lost or late |
| `reroute/cutover` (10), `reroute/stop_during_switches` (7), the other `reroute/*` | no row: change an output while the show runs | a new row, or `f-golive` |
| `performance/whole_performance` | `r-rt` | |

Each new row goes into `requirements.md` in the same change and into the pull request text for the owner (decision 4). Three new rows are likely: the engine outlives the window, output health, change an output while the show runs.

## Order that lands in hours

1. Part 1a: `proof.mjs` with `rows`, `named`, `problems`, the tables red first, `check-proof.mjs` in `test:checks`, the Playwright tags (22).
2. Part 1b: the 67 Rust comment lines, the count compare with `cargo test -p engine-server --test scenarios -- --list`, `write-proof.mjs` and the job summary.

## Draft, written and run in the scratchpad (20:32 UTC)

Folder: `/private/tmp/claude-501/-Users-abossard-Desktop-projects-bossylights/a5d37ebe-ceec-4e33-869c-09a8b2715148/scratchpad/slice1/` (a reboot can clear it; `proof.mjs` and `proof.test.mjs` are also copied to `research/planning/bakeoff/499-slice1-draft/`).

| Fact | Result |
|---|---|
| `proof.mjs`: `rows`, `rustTests`, `playwrightTests`, `problems`, `table`; `proof.test.mjs`: 35 cases, all pass | on the real list: 81 rows (12 `r`, 68 `f`, 1 `t`); on the real scenarios: 67 tests, each with a name |
| Playwright names come from `playwright test --list --reporter=json -c <config>`, not from a scan of the source | it starts no engine and writes no file. Shape: `.suites[].specs[]` with `title`, `tags`, `file`; `.config.rootDir` is the folder. A tag at a `describe` reaches each test in it |
| Counts of the list | `playwright.config.ts` 16, `playwright.shell.config.ts` 12 (28 runs of the app), `ui/src/catalog/playwright.config.ts` **284** |
| The catalog is not the real app | proposed: its own level and column, "Controls (catalog)", so the column "App" stays "a press in the window". 284 tests need a rule: a tag at each `describe` or one for each file. An agent proposes it in `499-row-names.md` |
| Rust count compare | `cargo test -p engine-server --test scenarios -- --list` after `test:rust` built it, not in `test:checks` (a cold build there is slow) |
| In the worktree: commit the test tables first and see them red, then the module | the draft was written in one step, outside the branch |

## Row names proposed (20:38 UTC): `research/planning/499-row-names.md`

An agent read each test body. 329 lines: a summary, the new rows, one table for each file (test, row, bytes yes or no, doubt), and 15 tests "Not sure" for a second reader. Not checked by a checker yet.

| Fact | |
|---|---|
| App: 21 `test(` calls (not 22: `grep` counts `.test(line)` at `shell.spec.ts:477`), 28 runs. Rust: 67 (wire 45, reroute 21, performance 1) | |
| 16 rows of the list hold 53 engine tests and 14 app tests; 65 rows have no test | |
| 5 new rows for the owner (decision 4): `r-outlive` (the lights stay on when the window closes or the app is killed), `r-offline` (the app works with no internet), `f-shell` (one window and one engine; it starts its engine or finds the one that runs), `f-health` (the desk says when an output is lost, late or back), `f-reroute` (change or remove an output while the show runs: no frame and no press is lost) | the lead has the list (mail 258). "Master" needs no row: `f-engine` has "Grand master" |
| Catalog: 119 `test(` calls in one file, 284 runs. The agent recommends: it stays out, because a byte plant turns none red | **the owner's word of 20:24 UTC says the catalog names rows too.** So: in, with its own level "Controls (catalog)", each test names the row of the feature its control belongs to, and the UI plant of slice 3 can turn a cell green. Do it as part 1c, after 1a and 1b |
| `e2e/press.spec.ts` and "a cancelled touch on Blackout or a pad" open the catalog page with no engine | they are level "controls" in truth, not "app": say so in the cell, or move them to the catalog suite (a later ticket) |
