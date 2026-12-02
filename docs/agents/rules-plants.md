# #499 part 2: planted breaks of the `AGENTS.md` rules

Clean worktree of `origin/main` at `60f02244`, own cargo target, removed at the end. Input: `research/planning/499-rules-checks.md`. Each plant was reverted before the next one.

Result per rule: red when at least one plant turned the named check red.

| Result | Rules |
|---|---|
| red | 18 |
| green (the named check did not see the break) | 2 |
| read, not run (Playwright) | 1 |
| no candidate | 8 |

## Each rule

| B | Rule | Check path | Script | Plant | Result | Not covered |
|---|---|---|---|---|---|---|
| 1 | code follows `coding.md` | `Cargo.toml` (`[workspace.lints.clippy]`), `ui/.oxlintrc.json` | `test:rust`, `test:ui` | A: struct with 4 `bool` in `rig`. B: `.unwrap()` in `rig`. C: `fetch(` in `ui/src/PlaybackControls.tsx`. D: a test of 3 loose `assert_eq!`, no table | A red (`more than 3 bools in a struct`). B red (`used unwrap() on a Result`). C red (oxlint `no-restricted-globals`, `PlaybackControls.tsx:215`). D green | Rule 8 "tests are tables" has no lint |
| 1 | a new crate or ui file is in `layers.mjs` first | `scripts/check-layers.mjs`, `scripts/layers.mjs` | `test:checks` | A: new workspace crate `crates/stray`. B: new `ui/src/stray.ts`. C: new `ui/src/kit/stray.ts` | A red (`crate stray is not on the list`). B red (`ui file stray.ts is not on the list`). C green | A new file in a folder entry (`kit/`, `controls/`, `catalog/`) needs no line |
| 2 | one engine | `crates/engine-server/tests/process.rs` | `test:rust` | engine-server takes no port lock and binds port 0 when its port is busy | red (`process/child.rs:24`: "hang: the engine did not end") | "One API" is not checked. `one_engine.rs` checks the test slot, not planted |
| 2 | no UI in the engine | `scripts/check-layers.mjs` | `test:checks` | A: `engine-server` depends on `shell`. B: `engine-server` depends on `tauri` | A red (`engine-server -> shell is not an allowed edge`). B green | An `action` crate is checked for workspace edges only: an outside UI crate passes |
| 2 | the engine outlives the window | `e2e/shell.spec.ts` | `test:e2e` | none | read, not run | Kill and close tests (lines 271, 389) send DDP after the shell ends: a shell that stops its engine fails them |
| 3 | never blocks or locks | `crates/engine/clippy.toml` | `test:rust` | A: `std::sync::Mutex` in the tick loop (`tick.rs` run). B: `std::thread::sleep` in the same place | A red (`use of a disallowed type std::sync::Mutex`). B green | A sleep, a spin or a lock of another crate is not on the ban list |
| 3 | never allocates | `crates/engine/tests/no_alloc.rs` | `test:rust` | `Vec::with_capacity(8)` in the tick loop | red (`no_alloc.rs:709`: allocation during output health service) | Only paths that the scenarios walk. Clippy sees nothing. `crates/outputs/tests/no_alloc.rs` not planted |
| 3 | runs real-time | `crates/rt-thread/tests/spawn.rs` | `test:rust` | `spawn` never asks for real-time (`spawn_asking(name, \|\| None, run)`) | green | The test passes with `BestEffort` on macOS and Linux |
| 3 | a press is in the next frame | `crates/engine/tests/channel_core.rs` | `test:rust` | A: frame made before the commands of the wake. B: last command of each wake left in the queue | A red (`channel_core.rs:170`: "91 before the cutoff", left (0, 0)). B red (`mock/mod.rs:86`: "the device took no frame") | Raw holds and blackout only. `first_due_frame.rs`, `api.rs` not planted |
| 3 | each output has its own rate | `crates/engine-core/tests/unit/engine.rs` (lib unit tests) | `test:rust` | `due` serves every output when any one is due | red (`engine.rs:1276`, `1226`, `1246`) | An adapter that holds the output beside it (#415) not planted |
| 4 | no GPL dependency | `scripts/check-licences.mjs` | `test:checks` | A: `license = "GPL-3.0-only"` in `crates/engine-server/Cargo.toml`. B: GPL licence on one `package-lock.json` entry | A red (`refused: crate engine-server`). B red (`refused: npm node_modules/@babel/code-frame`) | Copied GPL source code. A new crates.io GPL dependency not planted (needs the network) |
| 4 | no code of BlinderKitten, Chataigne, Mizer | none | | | no candidate | No check |
| 5 | the default view words | none | | | no candidate | No check |
| 5 | the desk words | none | | | no candidate | No check |
| 5 | a song has one show | none | | | no candidate | No check |
| 5 | QLC+ head = cell | none | | | no candidate | No check |
| 6 | only the Mixer table decides | none | | | no candidate | No check that the Mixer is the only place |
| 7 | never a "light" | `scripts/check-names.mjs` | `test:checks` | `pub struct MovingLight;` in `crates/engine/src/lib.rs` | green | The check reads protocol names only. `engine_core::Light` exists |
| 7 | coarse and fine move as one 16-bit value | `crates/rig/tests/library.rs`, `crates/rig/tests/modes.rs` | `test:rust` | A: rig joins no pair (every channel a byte). B: `engine-core` `put` writes the coarse byte, not the fine byte | A red (`library.rs:1216` and 7 more). B green in `library.rs` and `modes.rs` | The output of a pair. B is red in `crates/engine-core/src/mix.rs:609` (`a_pair_follower_moves_as_one_word`), not named in the input |
| 7 | fixtures are data | `crates/rig/tests/channels.rs` | `test:rust` | A: RGB taken as the first 3 colour channels in file order. B: every head is head 0 | A red (`channels.rs:1485`, HSV test). B red (`channels.rs:1875`) | A is not seen by the cited `compounds_come_from_metadata` (line 1233): its RGB fixtures are all in R, G, B order. `fixture-library` tests not planted |
| 8 | adapters over one channel space | `scripts/check-names.mjs` | `test:checks` | A: `fn ddp_frame` in `crates/engine/src/lib.rs`. B: `fn artnet_frame`. C: `fn sacn_universe` | A red (`names a protocol or device: ... ddp_frame`). B green. C green | The ban list is made from `OutputKind`: Art-Net and sACN are not kinds yet. "One channel space" is not checked. Loopback tests not planted |
| 9 | never a raw number only | `crates/rig/tests/range_controls.rs`, `crates/engine-server/tests/patch.rs` | `test:rust` | A: rig makes no `Shape::Slot` for named ranges. B: engine-server `Controls` skips every slot | A red (`range_controls.rs:37`: "named ranges"). B green in `--test patch` | `tests/patch/controls.rs` checks one Level only. Cited line 285 does not exist (the file has 72 lines). B is red in `crates/engine-server/src/controls/tests.rs:139` (lib tests) |
| 10 | nothing mocked or demo reachable | `scripts/check-release-shell.mjs` | `test:release-shell` | A: `#[cfg(debug_assertions)]` removed from `BOSSYLIGHTS_HIDDEN_WINDOW`. B: new ungated `BOSSYLIGHTS_DEMO_SHOW` hook | A red (`the release shell holds the debug-only BOSSYLIGHTS_HIDDEN_WINDOW`). B green | Only the 5 names in `DEBUG_ONLY` and 4 engine names. A new hook, mock data or demo UI passes |
| 11 | no Test output | `ui/src/controls.test.mjs` | `test:ui` | A: command `TestOutput` in `ui/src/controls/commands.ts`. B: command `FlashOutput` | A red ("no control tests a whole output"). B red only in "the command list is the union of what the controls send": the rule test stays green | The rule test reads the name `TestOutput` only |
| 11 | haze, strobe, sound, macro move only when set | `crates/fixture-library/tests/channels.rs`, `crates/rig/tests/library.rs` | `test:rust` | A: `guarded()` false for `Strobe`. B: `Strobe` follows master and blackout in rig | A red (`fixture-library/tests/channels.rs:759`). B red (`library.rs:1049`, `every_mode_obeys_the_channel_rules`) | The value the tick sends to such a channel. #522 |
| 12 | refuse the command | `crates/engine-server/tests/admit.rs`, `crates/show-file/tests/file.rs` | `test:rust` | A: `looks` rebind ignores a failed compile. B: the play guard of `Change::Patch` in `crates/engine/src/front.rs` removed. C: show file read skips a refused group | A red (`admit.rs:441`: "emptying the group of an idle look"). B green (also green in `engine` front unit tests). C red (`file.rs:604`) | The play guard in `front.rs`: a rebind refuses first in every case |
| 12 | never allow and flag | none | | | no candidate | No check |
| 13 | never hold work because of load | `scripts/check-timing.mjs`, `scripts/timing.mjs` | `test:checks` | A: `assert!(start.elapsed() < Duration::from_millis(500))`. B: same bound as a `const`, elapsed read one statement before | A red (`one_engine.rs:122`). B green | A bound in a constant or another statement. Product code that holds work under load |
| 14 | spec, then tickets | none | | | no candidate | No check |

## A check enforces at least a part

| B | Rule | Check |
|---|---|---|
| 1 | code follows `coding.md` | clippy lints, oxlint |
| 1 | a new crate or ui file is in `layers.mjs` | `check-layers.mjs` |
| 2 | one engine | `engine-server/tests/process.rs` |
| 2 | no UI in the engine | `check-layers.mjs` (workspace crates only) |
| 3 | never blocks or locks | `crates/engine/clippy.toml` |
| 3 | never allocates | `crates/engine/tests/no_alloc.rs` |
| 3 | a press is in the next frame | `crates/engine/tests/channel_core.rs` |
| 3 | each output has its own rate | `engine-core` lib unit tests (`tests/unit/engine.rs`) |
| 4 | no GPL dependency | `check-licences.mjs` |
| 7 | coarse and fine move as one | `rig/tests/library.rs` (pairing only) |
| 7 | fixtures are data | `rig/tests/channels.rs` |
| 8 | adapters over one channel space | `check-names.mjs` (kinds of `OutputKind` only) |
| 9 | never a raw number only | `rig/tests/range_controls.rs` |
| 10 | nothing mocked or demo reachable | `check-release-shell.mjs` (listed names only) |
| 11 | no Test output | `ui/src/controls.test.mjs` (the name only) |
| 11 | haze, strobe, sound, macro | `fixture-library/tests/channels.rs`, `rig/tests/library.rs` |
| 12 | refuse the command | `engine-server/tests/admit.rs`, `show-file/tests/file.rs` |
| 13 | never hold work because of load | `check-timing.mjs` (one-statement bounds) |

## The candidate did not turn red

| B | Rule | Candidate | Why |
|---|---|---|---|
| 3 | runs real-time | `rt-thread/tests/spawn.rs` | It accepts `BestEffort` on macOS and Linux |
| 7 | never a "light" | `check-names.mjs` | It reads protocol names, not "light" |

Part plants that stayed green, with a better check found: rule 7 fine byte (`engine-core` `mix.rs:609`), rule 9 engine-server `Controls` (`engine-server/src/controls/tests.rs`).

## Not done

- `e2e/shell.spec.ts`: read, not run (no Playwright).
- Not planted: `one_engine.rs`, `outputs/tests/no_alloc.rs`, `*_loopback.rs`, `dmx_usb_pro.rs`, `first_due_frame.rs`, `api.rs`, `fixture-library/tests/*` beyond `channels.rs`, a crates.io GPL dependency.
- oxlint ran without `--type-aware`, with the binary of the main checkout (the worktree had no `node_modules`).
