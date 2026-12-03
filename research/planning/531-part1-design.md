# Floor: #531 part 1, one frame grid for each rate after a stall

Planner, nineteenth session, 3 Dec. Read on `main` at `365ea508`. Nothing was built or run. Version 2: an Opus checker read this floor against the code, and its 6 findings are in. Part 2 of #531 (what `Health` judges with) is decision D7 of `delay-report-design.md`. **Real-time core: the plan goes to the planner before code.**

```mermaid
flowchart LR
  S["stall:<br/>more than 11 periods"] --> T["today: each output<br/>starts over at its own now + period<br/>two reads, two grids"]
  S --> N["with this floor: each output<br/>skips whole periods<br/>the grid never moves"]
```

## The rule

The grid of an output is its `due` plus whole periods. A start-over keeps the grid: the next frame is due at the first grid point after `now`. Then two outputs that were on one grid stay on one grid, for each pair of clock reads and in each wake.

## What exists

| Fact | Where |
|---|---|
| `next_frame(due, now, period)`: `due + period`, but `now + period` when `now` is more than `due + 11 periods` | `crates/engine-core/src/lib.rs:932-944` (`MAX_BEHIND` is 10) |
| `Output::handed(now)` is the only caller for an output. The beat with no output calls it too. One caller is outside the engine, an example with no expected values | `engine-core/src/output.rs:346-351`, `lib.rs:715-719`, `crates/rig/examples/frame_lateness.rs:186` |
| The tick reads the clock one time for each output that it serves, and gives that time to `handed`. Two copies of the schedule use it: the state (`Handed`) and the schedule of a lane that switches | `crates/engine/src/tick.rs:798, 805, 819` |
| A new output and a reroute join the grid of the rate: due at the next frame of an output that runs at that rate | `engine-core/src/lib.rs:960-970, 161, 177` |
| Outputs due within 1 ms go out in one wake | `engine-core/src/lib.rs:972-977, 992-998` |
| Two table tests hold the start-over with an exact multiple of the period (20 periods late gives `due + 21 periods`) | `engine-core/tests/unit/engine.rs:1361-1380`, `output.rs:606-626` |
| A third test holds it with no exact multiple: outputs of 60 and 30 a second, both due at 0, a sleep of 1 s. It expects `now + period` for each. The periods are 16,666,666 ns and 33,333,333 ns | `engine-core/tests/unit/engine.rs:1320-1358`, `after_a_long_stall_each_output_starts_over_from_now` |
| `due` and the beat are not in the wire types (`serde(skip)`, `ts(skip)`): no API change | `engine-core/src/output.rs:237-240`, `lib.rs:107-109` |

## Options

| Option | Change | Holds when | Files |
|---|---|---|---|
| **1 (recommended): the start-over keeps the grid** | `next_frame`, the far branch: `due + (floor((now - due) / period) + 1) x period` | always: two reads, two wakes, an output that a handoff held | `engine-core/src/lib.rs` only. `tick.rs` has no diff |
| 2: one clock read for each wake | `serve` gets the frame time of the wake | only when both outputs are handed in the same wake. An output that is not served for 11 periods (a long handoff) still leaves the grid | `tick.rs` (hot: #531 part 2, #529, #510) |
| 3: the start-over reads the due time of another output of the rate | `handed` needs the other outputs | always, but `Output::handed` then needs the state | `engine-core/src/lib.rs`, `output.rs`, `tick.rs` |

Option 1 is one calculation with no new state. Two of the three tests of today keep their expected values. The third changes: see "Tests".

## State rows of `next_frame`

Hand values: period 10 ms, `due` 5,000 ms. "Behind" is `now - due`.

| Behind | `now` (ms) | Today | Expected | Row |
|---|---|---|---|---|
| 0 | 5,000 | 5,010 | 5,010 | on time |
| 3 periods | 5,030 | 5,010 | 5,010 | a late wake: the frame is made up at once |
| 11 periods, the limit | 5,110 | 5,010 | 5,010 | the last frame that it makes up |
| 11 periods + 1 ns | 5,110.000001 | 5,120.000001 | 5,120 | **new**: the first start-over |
| 11.5 periods | 5,115 | 5,125 | 5,120 | **new** |
| 20 periods | 5,200 | 5,210 | 5,210 | the row of today: a grid point gives the next one |
| 20.5 periods | 5,205 | 5,215 | 5,210 | **new** |
| 1 hour + 7 ms | 3,605,007 | 3,605,017 | 3,605,010 | **new**: the machine slept |
| `due` and `now` are `Duration::MAX` | | `Duration::MAX` | `Duration::MAX` | the row of today. It does not reach the far branch |
| `due` 5,000 ms, `now` is `Duration::MAX` | | `Duration::MAX` | no panic, no overflow. The plan names the value | **new**: the count of periods is a `u128` of nanoseconds, and `Duration::saturating_mul` takes a `u32`. The plan says how the count saturates |

## Two outputs of one rate, both due at 5,000 ms

| Case | Read 1 | Read 2 | Today | Expected |
|---|---|---|---|---|
| both start over | 5,205.000 | 5,205.005 | 5,215.000 and 5,215.005: 5 µs apart for good | 5,210 and 5,210 |
| a grid point between the reads | 5,209.998 | 5,210.002 | 5,219.998 and 5,220.002 | 5,210 and 5,220: one grid. Output 1 sends one frame more |
| the stall ends between the reads | 5,109.999 | 5,110.001 | 5,010 and 5,120.001 | 5,010 and 5,120: one grid. Output 1 makes up its frames |
| the beat with no output, 20.5 periods of the beat late | | | `now + BEAT` | the first point of the beat grid after `now` |

Sources of the expected values: the grid is `due + k x period` with k whole (by hand), and the comment of `first_due`: outputs of one rate go out in one wake.

## Tests

| Test | Rows |
|---|---|
| `next_frame_catches_up_when_late_and_resyncs_after_a_stall` | the 10 rows above |
| `after_a_long_stall_each_output_starts_over_from_now` (it fails with option 1, and its name tells the old rule) | a new name. New values after the sleep of 1 s: 60 a second is due at 1,016,666,626 ns (61 x 16,666,666), 30 a second at 1,033,333,323 ns (31 x 33,333,333). `next_wake` is the first |
| `handed_moves_only_the_due` | one row with 20.5 periods |
| new, the box of the issue: two outputs of one rate in a `State`, each gets `Handed` with its own time | the first 3 cases of the table above. After the stall, `first_due` of the rate and both `due` values are on one grid |
| end to end (`AGENTS.md`: each feature has a test that checks output): the plan says how. A floor: two DDP outputs of one rate on the stepped clock, a step of 20.5 periods, then `outputs_due_at` (`engine/src/snapshot.rs:111`) gives 2 for the next due time, and both sockets get the frame | |

## Files and order

| File | Change | Order |
|---|---|---|
| `crates/engine-core/src/lib.rs` (hot) | the far branch of `next_frame` and its comment | after #524, before #540 |
| `crates/engine-core/tests/unit/engine.rs`, `output.rs` | the rows | |
| the comment of `next_frame` (`lib.rs:934-935`) | "it starts over from now" becomes the rule of this floor. No file in `docs/` states the start-over (the checker searched). `theory.md:70` does not change | |

One pull request. No edge changes. `tick.rs` has no diff, so part 1 does not wait for #529 or #510.

## Risks

| Risk | What to do |
|---|---|
| The division runs on the tick thread | whole nanoseconds, no float, no allocation. Each step is checked or saturating (`docs/coding.md` rule 6: no panic in the real-time core). The count of skipped periods can be more than `u32`: saturate |
| A period of 0 | `Rate::period` is never 0 (`model/output.rs:63`). The plan says what the function does if it gets 0 |
| Mutants of the new branch | each row above is a test row: `+ 1`, `floor`, the limit |
| The start-over is now sooner: at most 1 period after `now`, today exactly 1 period | one unit test depends on it (`engine.rs:1320`, above). The checker read each scenario test that steps the clock past the limit, and none asserts a due time: `health_on_the_wire.rs:856, 913, 998, 1090, 1155`, `reroute/cutover.rs:556-575`, `front/tests.rs:1470`. The plan confirms this with one run |

## Not checked

- What the tick does with an output that is due and not served for many wakes (a handoff): `next_wake` is then in the past.
- One more way to two grids, with no stall, and not in the box of #531: `first_due` reads the state only (`lib.rs:962-969`), and a lane that switches keeps its new schedule in `Ticker.switching` until the switch ends (`tick.rs:654, 663-665`). Example: output A changes from 30 to 60 a second with no other output of 60, then output C is added at 60 before the switch ends. C does not see the schedule of A. The checker did not prove that the engine admits this order. Option 1 does not change it. **Lead, 3 Dec (mail 63): the plan of #531 part 1 tries to show it with one scenario test.** Shown: a new issue, not in #531. Not shown: the plan says why the engine refuses that order, with its file and line.
