# Phase 1, round 4: part 2A of `semantics.md` (#519)

Part 2A is part T of [semantics.md](../semantics.md) at `3697aea8`. The breaker report is not here yet. This page starts with what the author found in the engine of today while part 2A was built.

## Found in the engine of today

| # | Where | Defect, in one line | Failing scenario |
|---|---|---|---|
| E1 | `crates/engine/src/tick.rs:608-612` (`swap`) | A `Release` drops the plan of its slot also when its generation is not the generation of the play in that slot, so the newer play stays `Playing` and gives no light | 1. `Start { play: slot 2, generation 1 }` with a plan of one step that has a word. 2. `Release { play: slot 2, generation 0 }`. 3. The next frame: `Plays::release` kept the play (`engine-core/src/playback.rs`, "a play ends only by its own generation"), and `swap` ran `replan(2, None)`. `play_at(2)` is `Playing`, and each channel of the look is at its rest. Expected: the look of generation 1 stays in the frame |

To see it in the reference: `cd docs/design/vm/reference && STALE=1 CASES=60 CARGO_TARGET_DIR=/tmp/519-reference-target cargo test --test old_engine_wake`. With `STALE=1` the old side of the test drops the plan as `tick.rs` does: 29 of 60 cases differ, the first at seed 0, wake 5. Without it the old side keeps the plan, and 300 cases have 0 differences.

Not checked: the test has the steps of `tick.rs` written again (`run`, `settle`, `stop`, `ended`, `swap` for a release), not the crate `engine` itself. The author did not check if a layer above the tick can send a `Release` with an old generation. The engine program does not have this defect (T1 on the page).

## The breaks

The report of the breaker and one answer for each break go here.
