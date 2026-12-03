# #499 part 2: which check enforces each rule of `AGENTS.md`

Read in `wip-499` at `d20008e5` by a research agent, 2 Dec. `AGENTS.md`, section "Rules", has 14 bullets. The agent split them into 29 rules. Nobody planted a break yet: a row is a claim until the plant of part 2 shows it red.

| Count | Rules |
|---|---|
| A check covers all of the rule | 2 |
| A check covers a part | 17 |
| No check | 10 |

## Each rule

"Sure" is the agent's confidence that a break of the rule turns the check red. Low: it matched the test by its name only.

| # | Bullet starts with | Rule | Check | Reached by | Covers | Sure |
|---|---|---|---|---|---|---|
| 1 | Code: `docs/coding.md` | code follows `coding.md` | clippy lints `Cargo.toml:14-21`, `ui/.oxlintrc.json`, `check-layers.mjs` | `test:rust`, `test:ui`, `test:checks` | part: nobody checks that the doc was read | medium |
| 1 | | a new crate or ui file is in `layers.mjs` first | `scripts/layers.mjs:74, 121` | `test:checks` | all | high |
| 2 | One engine, one API | one engine | `crates/engine/tests/one_engine.rs`, `crates/engine-server/tests/process.rs` | `test:rust` | part: "one API" is not checked | medium |
| 2 | | no UI in the engine | `scripts/layers.mjs:29, 31` | `test:checks` | part: only edges inside the workspace | medium |
| 2 | | the engine outlives the window | `e2e/shell.spec.ts:271, 389` | `test:e2e` | all | high |
| 3 | The output thread never blocks | never blocks or locks | `crates/engine/clippy.toml`, `crates/rt-thread/clippy.toml`, `crates/outputs/clippy.toml` | `test:rust` (clippy) | part: a list of banned std items; a lock of another crate passes | high |
| 3 | | never allocates | `crates/engine/tests/no_alloc.rs:622-629`, `crates/outputs/tests/no_alloc.rs:72` | `test:rust` | part: the scenarios that run | high |
| 3 | | runs real-time | `crates/rt-thread/tests/spawn.rs` | `test:rust` | none: the test passes with BestEffort | medium |
| 3 | | a press is in the next frame | `crates/engine-server/tests/first_due_frame.rs:285`, `api.rs:371`, `crates/engine/tests/channel_core.rs:109` | `test:rust` | part: raw level and set-channel | medium |
| 3 | | each output has its own rate | `crates/engine-core/tests/unit/engine.rs:1250`, `no_alloc.rs` | `test:rust` | part | medium |
| 4 | Apache-2.0 only | no GPL dependency | `scripts/licences.mjs:157`, `scripts/check-licences.mjs:28` | `test:checks` | part: dependencies and fonts | high |
| 4 | | no code of BlinderKitten, Chataigne, Mizer | none | | none | high |
| 5 | Words: looks, pads | the default view words | none | | none | high |
| 5 | | the desk words | none | | none | high |
| 5 | | a song has one show | none | | none | medium |
| 5 | | QLC+ head = cell | none | | none | medium |
| 6 | Who wins between two values | only the Mixer table decides | none: the tests of `mix.rs` check the Mixer, not that it is the only place | | none | medium |
| 7 | The engine is a channel manager | never a "light" | `scripts/names.mjs:258` (the engine names no protocol) | `test:checks` | none for "never a light": `engine_core::Light` exists | medium |
| 7 | | coarse and fine move as one 16-bit value | `crates/rig/tests/library.rs:1065-1381`, `modes.rs:396` | `test:rust` | part | low |
| 7 | | fixtures are data | `crates/fixture-library/tests/*`, `crates/rig/tests/channels.rs:1233` | `test:rust` | part | low |
| 8 | Outputs are adapters | adapters over one channel space | `scripts/names.mjs:258, 270`, `crates/outputs/tests/*_loopback.rs`, `dmx_usb_pro.rs` | `test:checks`, `test:rust` | part: "one channel space" is not checked | medium |
| 9 | Every control comes from fixture metadata | never a raw number only | `crates/engine-server/tests/patch/controls.rs:285`, `crates/rig/tests/range_controls.rs` | `test:rust` | part | low |
| 10 | Nothing mocked, demo | not reachable in the app | `scripts/release-shell.mjs:14, 32` | `test:release-shell` | part: debug hooks only | medium |
| 11 | Identify only | no Test output | `ui/src/controls.test.mjs:211-214` | `test:ui` | part: the command name `TestOutput` | high |
| 11 | | haze, strobe, sound, macro move only when set | `crates/fixture-library/tests/channels.rs:687`, `crates/rig/tests/library.rs:1157` | `test:rust` | part (#522 shows a hole) | low |
| 12 | No invalid project state | refuse the command | `crates/engine-server/tests/admit.rs:268`, `crates/show-file/tests/file.rs:681, 853` | `test:rust` | part | low |
| 12 | | never allow and flag | none | | none | medium |
| 13 | Machine load is normal | never hold work | `scripts/timing.mjs:65` (`check-timing.mjs`) | `test:checks` | part: tests that compare a time under 1 s | medium |
| 14 | A map item | spec, then tickets | none | | none | high |

CI only: `mutants.yml` and `mutants-diff.yml`. They serve rule 8 of `coding.md`, not a rule above.

## For the rules table of part 2

| Point | Proposal |
|---|---|
| Rows | one for each of the 14 bullets (decision 12 of `plans/499.md`); a bullet with more than one rule lists each check, and says what no check covers |
| A row with low confidence | "none" until a plant shows the check red. The table must not claim more than was seen |
| Not verified by the agent | the bodies of the tests marked low; `no_alloc.rs` needs the feature `test-support` (it did not run it); `owner-rules.md`, `who-wins.md`, `GLOSSARY.md` |
