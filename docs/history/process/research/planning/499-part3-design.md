# #499 part 3: the plant run

Floor for the section of slice 3 in `plans/499.md`. Written 3 Dec, 00:50 UTC, by planner session 13. Not checked by Opus yet. No code yet. It adds to "Floor for slices 1 to 5" of the plan (decisions 6 to 8, the row of slice 3, the risks).

What the owner gets: a cell of the proof table says "proven" only for a test that went red when the adapter sent wrong bytes. The cell names the commit of that run ("seen red at").

```mermaid
flowchart LR
  N["nightly, or by hand<br/>proof-plants.yml, Linux"] --> B["1. clean tree<br/>the test set must pass"]
  B --> D["2. plant ddp.patch<br/>run the set, keep the results"]
  D --> U["3. plant dmx-usb-pro.patch<br/>run the set, keep the results"]
  U --> S["seenRed: a calculation<br/>green before, red under a plant"]
  S --> J[("branch proof<br/>seen-red.json")]
  J --> P["job proof-page<br/>cells: proven, not proven"]
```

## Facts (read on `wip/499` at `aa0f5cae`, by an Explore agent, 3 Dec)

| Fact | Where |
|---|---|
| The engine opens two output kinds: DDP and DMX USB Pro. Art-Net, sACN and IDN have code and no caller in the engine | `crates/engine-core/src/model/kinds.rs:14`, `:21`; `crates/outputs/src/lib.rs:73-83` |
| DDP puts the channel bytes into the packet in `Pixels::packet` | `crates/outputs/src/ddp.rs:65-77` (`copy_from_slice(stream.get(offset..offset + length)?)`) |
| DMX USB Pro puts them into the message in `message` | `crates/outputs/src/dmx_usb_pro.rs:237-247` (`routed.copy_from_slice(bytes)`) |
| `crates/outputs` has no cargo feature and reads no environment value: no hook for a plant | `crates/outputs/Cargo.toml` |
| Scenario tests: 83 in 22 files (the plan said 67). They read DDP on a real UDP socket and USB on a pseudo terminal with a recorder | `crates/outputs/tests/common/stream.rs:7-16`, `crates/engine-server/tests/common/mod.rs:29`, `:68-72` |
| The USB recorder keeps only a message with the right head (`7E 06 01 02 00`) and end (`E7`). DDP tests compare head bytes too | `common/mod.rs:68`, `cutover.rs:58` |
| 17 scenario tests compare DDP channel bytes, 46 compare USB bytes, 18 compare no output byte, 3 read a DDP packet and drop the value (`cutover.rs:530`, `:603`, `:652`) | the agent read each file |
| App tests: 18 of 29 runs compare DDP bytes (a `dgram` socket), 11 do not. No app test reads USB | `e2e/status.spec.ts:18-37`, `e2e/live-press.spec.ts:28-55`, `e2e/trace.spec.ts:76-102`, `e2e/shell.spec.ts:181`, `:272`, `:303`, `:390`, `:518` |
| A scenario test that waits for bytes fails after 60 s with a text that starts with "hang:". Others read one frame and fail at once | `common/mod.rs:24`, `channels_won_one_by_one.rs:16-31`, `cutover.rs:52-60` |
| Page tests wait 5 s (`expect.poll`). Shell tests wait up to `HANG_MS` = 600 s for each wait | `e2e/shell.spec.ts:22`, `:56-75` |
| `npm test` and `test:e2e` stop at the first red suite (`&&`) | `package.json:17`, `:23` |
| Rust results: plain `cargo test`. No JSON, no nextest. Playwright: `results.json` of each app config (part 2c), read by `results(json, dir, folder)` | `package.json:19`, `scripts/proof.mjs` |
| `mutants.yml`: `schedule: cron "17 3 * * *"` and `workflow_dispatch`. No workflow has a time limit | `.github/workflows/mutants.yml:4-7` |
| No folder `proof/`, no `.patch` file, no `git apply` in a script. One script changes source in a temporary copy | `scripts/mutation-smoke.mjs:49` |

## Decisions

| # | Question | Decision | Why |
|---|---|---|---|
| P1 | What a plant is | a patch file in git, `proof/plants/<adapter>.patch`, that inverts each channel byte (`!byte`) after the copy into the packet. The head and the end of the packet do not change. Two plants: `ddp.patch`, `dmx-usb-pro.patch` | a test that compares a channel value must fail: 0 becomes 255. A changed head would stop the USB recorder, and each USB test would fail by a hang for another reason. No test code in the product: the crate has no hook, and the plant never merges |
| P2 | A patch that no longer applies | a new check in `test:checks`: `git apply --check` for each file of `proof/plants/` | a change of `ddp.rs` then fails in its own pull request, and its author corrects the patch there. Without it the nightly job finds it a day later |
| P3 | The test set of the plant run | the tests of the proof table at the levels engine and app: `cargo test -p engine-server --test scenarios --no-fail-fast`, `playwright test`, `playwright test -c playwright.shell.config.ts`. Each suite runs, also after a red one. Not the catalog, not unit tests | these are the tests that the cells name |
| P4 | Which test is "seen red" | a test that passed on the clean tree in this job and failed under one or more plants. The job stops with an error when the clean run is red | a test that is red for another reason is not proof. Decision 7 of the floor |
| P5 | How the script knows the result of a Rust test | the lines `test <path> ... ok` and `test <path> ... FAILED` of the libtest output. A test is known by its function name and its file, as in `countProblems` (the module path names the file) | no new tool. The expected lines come from the Rust documentation of libtest and from a saved real output |
| P6 | How the script knows the result of an app test | `results()` of part 2c: `status` is `passed`, or `failed` and `timedOut` | the same reader |
| P7 | Time | under a plant, the shell tests wait up to 600 s for each byte: 7 runs, 70 minutes. The plant run sets `BOSSYLIGHTS_E2E_HANG_MS=120000`, and `shell.spec.ts` reads it (`HANG_MS`). The job has `timeout-minutes: 120` | 120 s is far more than a green shell test needs (the 12 tests take about 30 s). P4 holds a false red out: the test passed on the clean tree in the same job, with the same limit |
| P8 | Where the result is | `seen-red.json` on the branch `proof`: `{ sha, url, plants: [name], tests: [{ file, name, hash, plants: [name] }] }`. The job writes the whole file each time | the last plant run is the truth (decision 7). No history in the file: the branch has it |
| P9 | `hash` | sha256 of the body of the test: for Rust from the first attribute line to the first line `}` at column 0; for Playwright from the line of the `test(` call (the list gives `line`) to the first line with the same indent that starts with `});`. One calculation `body(source, line)` and one for Rust, with table tests | rustfmt and the formatter give these shapes. Part 4 (`tried.json`) uses the same hash (decision 9). A check: each test of the list has a body with more than one line, else `npm test` fails |
| P10 | A cell | for each test: `proven, seen red at <sha8>` when `seen-red.json` holds it with the same hash; else `bytes not proven`. The cell counts: "2 of 3 tests proven". A row is proven at a level when one or more of its tests are. The first line of the table counts the rows with a proven test | decision 8: grey (no test), half (not proven), green (proven). A changed test is half again until the next plant run |
| P11 | Who writes the branch | the plant job: a worktree of `proof`, only `seen-red.json`, one commit, `git push` with no force, in the concurrency group `proof-page-main` (decision 11). The job `proof-page` reads `seen-red.json` from its worktree before it writes the page, and `git add -A` keeps it | one writer at a time. Each job keeps the file of the other |
| P12 | When the owner sees it | after the push, the plant job starts the job `proof-page` of the newest run of `main` again (`gh run rerun <run> --job <id>`, permission `actions: write`, `continue-on-error`). If that fails, the next merge into `main` writes the page | the page is made by one job only |
| P13 | A third patch that changes no byte | `proof/plants/control.patch` is not in git. The checker makes one by hand and runs the script on it: no test may be seen red | the row of slice 3 in the floor |
| P14 | Rule e of the issue ("the sha where the test failed first") | the sha of the last plant run in which the test went red | decision 7. The lead knows (mail 233) |

## State rows (each table is one table test)

`rustResults(text)`: the libtest output of one run. Result: `[{ name, file?, status }]` by test path.

| # | Line | Result |
|---|---|---|
| L1 | `test wire::pixels::pixel_171_is_green ... ok` | passed |
| L2 | `test wire::pixels::pixel_171_is_green ... FAILED` | failed |
| L3 | `test x ... ignored` | not in the list |
| L4 | `test x has been running for over 60 seconds` | no result from this line |
| L5 | a line of the output of a test, `failures:` and the summary | no result |
| L6 | no line `test result:` (the build failed, or the run was stopped) | an error: the run has no result |

`seenRed(tests, clean, planted)`: `tests` is the list with hashes, `clean` the results of the clean run, `planted` is `[{ plant, results }]`.

| # | Clean | Under plant A | Under plant B | In the result |
|---|---|---|---|---|
| E1 | passed | failed | passed | yes, `plants: [A]` |
| E2 | passed | failed | failed | yes, `plants: [A, B]` |
| E3 | passed | passed | passed | no |
| E4 | failed | any | any | an error: the clean run is red, the job stops |
| E5 | skipped, or no result | failed | | no |
| E6 | passed | no result (the suite did not start under the plant) | | an error: the plant run is not whole |
| E7 | passed | `timedOut` (an app test) | | yes |
| E8 | a test of the results that the list does not hold | | | not in the result |

`cellOf(tests, seen)` and `table`: the cell text.

| # | Case | Cell |
|---|---|---|
| G1 | no test | `no test` |
| G2 | tests, none in `seen` | `2 tests, bytes not proven: a; b` (as today) |
| G3 | one of two in `seen`, same hash | `1 of 2 tests proven: a (seen red at 60f02244); b (bytes not proven)` |
| G4 | in `seen` with another hash: the test changed | not proven |
| G5 | no `seen-red.json` | each test not proven |
| G6 | the catalog cell | no change |
| G7 | the first line of the table | adds "N rows with a proven test" |

`body(source, line)` and the Rust body: one row for each shape (a plain test, a test in a loop, a test with attributes, the last test of a file, a body of one line: refused).

`proof.json`: each engine and app test of a row gets `seenRed: sha` or `null` (`engine` and `app` become lists of `{ name, seenRed }`: the shape changes; the lead's cockpit reader must follow. Say it in the pull request text).

The job (read in the run by hand, `workflow_dispatch` on the branch is not possible before the merge: see "How to try it"):

| # | Step | What |
|---|---|---|
| Q1 | setup | as the job `test` of `ci.yml` on Linux: Tauri and Chromium libraries, `xvfb-run` |
| Q2 | clean run | the three suites, results kept |
| Q3 | for each patch | `git apply`, the three suites, results kept, `git apply -R` |
| Q4 | `seenRed` | E4 or E6: the job is red and writes nothing |
| Q5 | write | P11. No change of the file: no commit |
| Q6 | the page | P12 |

## Expected answers

| Claim | Source outside the code |
|---|---|
| Which tests must go red | the hand count of the agent above: under `ddp.patch` 17 scenario tests and 18 app runs, and not the 3 that drop the value; under `dmx-usb-pro.patch` 46 scenario tests. 18 scenario tests and 11 app runs stay green. The first real run must give these numbers, or each difference gets a reason in the pull request |
| The lines of libtest | a saved real output of `cargo test -p engine-server --test scenarios` on this machine, with one test broken by hand |
| A plant that changes no byte turns nothing red | P13 |
| `gh run rerun --job` works with the token of the job | GitHub REST documentation, "Re-run a job from a workflow run": `actions: write` |

## Files

| File | Change |
|---|---|
| `proof/plants/ddp.patch`, `proof/plants/dmx-usb-pro.patch` | new |
| `scripts/plants.mjs`, `scripts/plants.test.mjs` | new calculations: `rustResults`, `seenRed`, `body` |
| `scripts/plants-run.mjs` | new action: Q2 to Q4, writes `seen-red.json` into a folder |
| `scripts/check-plants.mjs` | new action in `test:checks`: P2, and the body check of P9 |
| `scripts/proof.mjs`, `scripts/proof.test.mjs`, `scripts/proof-page.mjs`, `scripts/proof-read.mjs` | the cells (P10), `seenRed` in `proof.json`, the read of `seen-red.json` |
| `.github/workflows/proof-plants.yml` | new: Q1 to Q6 |
| `e2e/shell.spec.ts` | `HANG_MS` reads `BOSSYLIGHTS_E2E_HANG_MS` (P7) |
| `package.json` | `test:checks` gets `check-plants.mjs`; `plants` script |
| `docs/agents/rules.md` | no new rule in this part |

`scripts/layers.mjs`: no crate and no ui file. Hot files of `lanes.md`: none (the patches name `ddp.rs` and `dmx_usb_pro.rs`: tickets #539, #545 to #549 of area F change these files and must correct the patch in their pull request, P2 tells them).

## How to try it before `main`

A workflow with `workflow_dispatch` runs only when its file is on `main`. Before the merge:

1. `node scripts/plants-run.mjs <folder>` on this machine (macOS): about 25 minutes, it needs the engine slot. It gives the first real `seen-red.json`. Compare with the hand count.
2. The checker runs P13 in its own clean copy.
3. After the merge: `gh workflow run proof-plants.yml`, read the run, read the branch `proof`. If it is red: "CI red on main" does not apply (the job is not CI of a commit), but correct it the same day.

## Risks

| Risk | What to do |
|---|---|
| The hand count is wrong for some tests | each difference is read: a test that stays green and compares bytes shows a hole in the plant or in the test. This is the value of the part |
| Under the USB plant about 46 tests wait 60 s each | libtest runs them side by side: about 12 minutes on 4 cores |
| A red test under a plant leaves an engine or a port open, and the next suite fails for that reason | `plants-run.mjs` runs each suite as `npm test` does (the app suites in `engine-slot`). E6 stops a run that is not whole |
| The patch context changes often | P2 |
| `proof.json` changes shape (P10) | the lead's cockpit copy step reads `rows[].engine` as names today: tell the lead before the merge |

## The plan check (Opus, 3 Dec): 16 gaps, to take into the section before code

Report, with the two patch texts (each passes `git apply --check`), a time estimate and the sample of tests: `.claude/decisions/crew/reports/499-part3-plan-check.md`. The decisions above are NOT corrected yet: this table wins where it differs.

| # | Decision | Gap | Change |
|---|---|---|---|
| 1 | P1 | `!byte` makes 0 and 255 change places. `falling_dimmer_on_the_wire.rs:66` reads old packets in order and can pass under the plant, by timing | the plant is `byte ^ 0x5A`. A new row E9: a plant that turns no test red, or does not turn the loopback test of its adapter red, is an error of the run |
| 2 | P5, L1 | the path of a scenario test is `pixels::<fn>`, not `wire::pixels::<fn>` (`crates/engine-server/tests/scenarios.rs:9-52`). `countProblems` knows a test by its name only | map the module to its file from the `#[path]` lines, or use the name and refuse a name that two files have |
| 3 | P5 | the libtest text has no documented format: `test X ... ` and `ok` are two writes, and `engine-slot` writes to stderr | read stdout only, or use `--format json` with `RUSTC_BOOTSTRAP=1` (as `scripts/mutants-reach.mjs:90`) |
| 4 | P7, the risks | the engine slot runs the scenario tests one at a time: "12 minutes on 4 cores" is wrong. The checker's estimate for the whole job: 80 to 120 minutes. `HANG_MS` is one deadline for each test, not for each wait | `timeout-minutes: 180`, then write the measured time into the plan |
| 5 | P11, P12 | in the group `proof-page-main` the long plant job can be cancelled while it waits, or it holds the group and a page run of `main` is cancelled | two jobs: a long job `plants` with no group, and a short job `seen-red` in the group, with its own fetch of the branch |
| 6 | Q5 | no row for: no branch `proof`, a run on a ref that is not `main`, a push that GitHub refuses, the newest run of `main` still in work | push only when the ref is `main`. Add the rows |
| 7 | P4, the E rows | P4 counts each failure, the floor counts only a text that starts with "hang:". A first byte check of a helper turns a test red that compares no byte of its own (the `rig` of `live-press`, "held at 200" in blackout). A test that is not reliable counts as red too | choose one rule and say what "proven" means. Add E10 and rows for `skipped` and `interrupted` |
| 8 | P10, rule d of the issue | a test that stays green under each plant checks no bytes: rule d makes it grey. The design shows it as half | three words: proven; checks no bytes (grey); not run under a plant yet (half) |
| 9 | P9 | helpers and loop tables are outside the body hash (`answers()`, `walk()`, `rig`, `levels`, `engines`, `holders`, `starts`). The repository has no formatter for TypeScript | name the hole. For part 4, the hash holds more than the body |
| 10 | P9, Files | `playwrightTests` keeps no `line` | add it in `scripts/proof.mjs` |
| 11 | the hand count | 17 + 46 + 18 + 3 is 84, and there are 83 tests. 21 stay green, not 18. The count was made at `aa0f5cae` | put the hand table with a line for each test into the plan |
| 12 | P2 | `git apply --check` finds no new send path and no patch that does not build | name both limits. The loopback check of E9 holds a part |
| 13 | "How to try it" | `plants-run.mjs` changes the checkout that it runs in: this can be the worktree of a verify | it runs in a temporary worktree of its own, and takes the patch back in a `finally` |
| 14 | P7 | a bad value of the hang variable gives `NaN`, and each shell test fails at once | refuse the value. Add a row |
| 15 | `proof.json` | lists of objects break the reader of the cockpit | keep the lists of names. Add `rows[].proven` and a key `plants` at the top (the planner told the lead in mail 387: the shape of today holds) |
| 16 | the size | too big for one pull request that merges within hours | 3a: the patches, the scripts with their tables, `check-plants`, a first run on a desk. 3b: the cells and `proof.json`. 3c: the workflow |

## Added 3 Dec, 02:20 UTC (planner session 15): the Proof tab of the cockpit

Part 2e gave the cockpit a Proof tab. Its HTML is the calculation `tab` in `scripts/proof-tab.mjs`. Part 3b adds `rows[].proven` and `plants` to `proof.json`. In the same pull request `tab` gets the green lamp for a proven level and the column "seen red at", with their rows in `scripts/proof-tab.test.mjs`. The style of the cockpit page has `.p-done` already: no change of the page.
