# Floor: #583, one frame grid for each rate during a switch

Planner, twenty-second session, 3 Dec. Read on `main` at `3510582b`. I read the schedule functions of `crates/engine-core/src/lib.rs`, the loop and the switch code of `crates/engine/src/tick.rs`, and `docs/design/output-cutover.md`. A research agent read the tests and the front (10 questions); I did not read those lines myself. Nothing was built or run. **Version 2 (12:15 UTC): an Opus checker traced the rows through the code by hand and said OK with 11 findings. They are in.** It confirmed rows P, K, L and S+L. **Real-time core: the plan goes to the planner before code.**

```mermaid
flowchart LR
  A["T6 to T9:<br/>the output that switches<br/>has two schedules"] --> B["today: a new schedule reads<br/>only the one in the state"]
  A --> C["with this floor: it reads<br/>the schedules that the tick serves"]
  B --> D["a second grid,<br/>or frames that are made up"]
  C --> E["one grid for each rate"]
```

## The rule

The tick *serves* one schedule for each output: the new schedule of an output that switches (T6 to T9), else the schedule in the state. A new schedule of a rate is first due at the next frame of a served schedule of that rate. It is due at `now` when no served schedule has that rate.

`wait` and `due` follow this rule today. `first_due` does not.

## The issue is one row of four

The issue shows row P of the table "State rows". The same cause gives three more wrong rows (K, L and S+L): the new schedule reads an old schedule that stopped at T6, so its first frames are made up.

A scene on the rig: DDP strip A (60 a second) gets a new first universe, so it switches. A script sets the rate of strip B from 30 to 60 a second directly after `Accepted`. Strip B sends two frames with no sleep between them, and the first one is a period late. With a switch that lasts longer (a DMX USB Pro that answers late: up to 1.55 s), an output sends up to 12 frames with no sleep between them, or it starts on a second grid.

## What exists

| Fact | Where |
|---|---|
| From T6 to T9 the output that switches has two schedules. The old one is in the state: readers see it (R3). The new one is in `Ticker.switching` | `crates/engine/src/tick.rs:26, 72-81, 662-669` |
| `scheduled()` is the state with each new schedule in the place of the old one. `wait` and `due` get it | `tick.rs:735-746, 408, 484` |
| `first_due(rate)` reads the state that it is called on: the smallest due time of an output of that rate, else `now` | `crates/engine-core/src/lib.rs:962-970` |
| Three events make a schedule. Each calls `first_due` on the state, never on `scheduled()` | the next table |
| From T6 the old schedule in the state does not move. `serve` moves only the new one | `tick.rs:799-811` |
| In one wake the commands are applied first, and T9 comes after them. A command in the wake of T9 still finds the switch | `tick.rs:427-482` |
| The writer gets `Accepted` at T8, before T9. A client that sends its next `SetOutput` at once can be in the wake of T9 | `docs/design/output-cutover.md:54-55` |
| Two outputs can switch at the same time: the front gets its one opener back at publish, before T8 | `crates/engine/src/front.rs:1713` |
| An `Attach` with no device and a `RemoveOutput` for the output that switches are refused until T9. An edit that opens a device for it is admitted after T8, and its open waits for T9. So the three events come only from other outputs | `front.rs:874-884, 1008-1013, 1026-1035`, `crates/engine/src/front/opening.rs:223-235`. The lane number moves only at T9: `crates/engine/src/lane.rs:655`, `tick.rs:785` |
| A switch of a DDP output ends in the next wake after T8. A switch of a DMX USB Pro can last 1.55 s (`FINISH_WITHIN`): 68 periods at 44 a second. The wait of T8 for the old device has no time limit of its own | `crates/outputs/src/dmx_usb_pro.rs:84-86, 394-403`, `lane.rs:497` (the wait), `lane.rs:478-495` (the loop of T8) |
| `State::reroute` has no caller. It makes a schedule from the state alone | `lib.rs:153-158` |

| Event | What the client did | What makes the schedule | Where |
|---|---|---|---|
| E1 | `SetOutput` for an output with no lane | `Attach` with an opened device | `tick.rs:440` to `lib.rs:741-745, 160-166` |
| E2 | `SetOutput` that changes only the rate, or nothing: the lane stays, the schedule starts again | `Attach` with no device | the same lines. The choice: `crates/engine-core/src/project.rs:251-301` (`Keep`: the same kind and run) |
| E3 | `SetOutput` with another run or another kind: a new lane | the switch at T6 | `tick.rs:654` to `lib.rs:174-179` |

When each event can come between T6 and T9 of another output:

| Event | Device | Can it come? | Where |
|---|---|---|---|
| E1 | a new device of each kind (`Fresh`) | only when T9 comes more than 1 s after the open began. The open waits until the old device of the switch is freed (`FREE_WITHIN`), and that is after T9 | `crates/engine/src/front/opening.rs:79-90, 319-321`, `front.rs:1047-1062, 2038-2039, 2103` |
| E2 | none | yes: it needs no opener | `front.rs:1008-1014` |
| E3 | the same DDP device again (`Reusable`), after the tick took its probe | yes | `opening.rs:83`, `front.rs:1053-1058`, `tick.rs:676-679` |
| E3 | the same DMX USB Pro again (`Exclusive`) | yes: its open does not wait | `opening.rs:83` |
| E3 | a new device (another kind, `Fresh`) | as E1 | `front.rs:1061-1062` |

## State rows

The column "served" is what the rule reads. The column "in the state" is what `first_due` reads today. `D` is a due time on the grid. `D0` is the due time of an old schedule that stopped at T6.

| Row | Served at the rate | In the state at the rate | Today | Expected |
|---|---|---|---|---|
| N | nothing | nothing | `now` | `now` |
| S | a settled output, due at `D` | the same | `D` | `D` |
| P | the new schedule of an output that switches to the rate, due at `D` | nothing: that output still has its old rate | `now`: a second grid (the issue) | `D` |
| K | the new schedule of an output that switches and keeps the rate, due at `D` | its old schedule, due at `D0` | `D0`: the new output makes up each frame since T6 | `D` |
| L | nothing: the only output of the rate switches to another rate | its old schedule, due at `D0` | `D0`: frames are made up | `now` |
| S+L | a settled output, due at `D`. A second output leaves the rate | both: `D` and `D0` | `D0`, the smaller one: frames are made up | `D` |
| S+P | a settled output and a new schedule, on one grid, due at `D` | the settled output | `D` | `D` |

Each row is a test row for each of E1, E2 and E3: 21 rows. Rows P, K, L and S+L are wrong today when the event comes one wake or more after T6: 12 rows.

In rows N, P, K, L and S+L the output of the event does not run at the rate before the event: for E2 and E3 its old rate is another one. If it runs at the rate already, its own schedule is a settled one (row S). One more case for rows K and S+L: the output of an E2 that changes nothing is the settled output itself. Today it goes back to `D0` and makes up frames. The test table names each rate.

### Hand values for rows K and L

60 a second: the period is 16,666,666 ns. The old schedule of output 1 is due at 50,000,000 ns at T6. Three frames go to the new lane. The `Attach` of output 2 at 60 a second is applied in the wake at 100,000,000 ns (`wake_at`: the tick asks for 99,999,998).

| | Due times of output 2 (ns) | Frames |
|---|---|---|
| Today, K and L | 50,000,000, 66,666,666, 83,333,332, 99,999,998 | 4, one in each of 4 wakes with no sleep between them: `next_frame` makes up a late frame at once (`lib.rs:937-944`), and a wake serves each output one time (`lib.rs:972-978`). On the stepped clock they are 4 wakes at the same time |
| Expected, K | 99,999,998: the due time of the new schedule of output 1 | 1 |
| Expected, L | 100,000,000: `now` | 1 |

A switch that lasts more than 11 periods reaches the far branch of `next_frame`. Today output 2 then starts over at `now` plus one period: a second grid in rows K and S+L. With 11 periods or less, row K has made-up frames but no second grid: output 2 ends on the grid of output 1. With #531 part 1 it stays on the grid, but its first frame is still late by the length of the switch.

### Rows about the order in time

The column "Today" is for row P. In rows K, L and S+L the result of today is the made-up frames, from W2 on.

| Row | Order | Today, row P | Expected |
|---|---|---|---|
| W1 | T6 first, then the event, in one wake | one grid: both read the same `now`. Rows K and S+L are right today too: `D0` is the due time of this wake. Row L gives `D0` today and `now` with this floor | one grid |
| W1b | the event first, then T6, in one wake | not a row of this floor: the output that switches is still a settled output (row S) | as row S |
| W2 | the event comes one wake or more after T6, and the wake is on time | the distance is the delay of one clock read | one grid |
| W3 | as W2, and the wake of the event is 3 ms late: the test of the issue | 3 ms apart | one grid |
| W4 | the event is sent after T8 (`Accepted`) and is applied in the wake of T9 | as W2 | one grid |
| W5 | two outputs switch to one new rate, with T6 in two wakes | as W2 | one grid |
| W6 | a stall of 20.5 periods between T6 and the event, and one after the event before T9 | two grids | one grid. This row needs #531 part 1 |

## Options

| Option | Change | New in the interface of `engine-core` | Files |
|---|---|---|---|
| **1 (recommended): each of the three events reads the served schedules** | The tick gives `scheduled()` where it gives the state today. E3: `rerouted_output` is called on `scheduled()`. E1 and E2: `update` applies the `Attach` to `scheduled()`, and the tick puts the schedule of that one output into the state | nothing. A `State` value crosses, as for `wait` and `due` | `tick.rs`. In `engine-core/src/lib.rs` the comment of `first_due`, and `State::reroute` goes |
| 2: the new schedule of a switch moves into the state of `engine-core` | `State` gets a second schedule for each output. Four things become commands or `State` methods: T6, a frame for the new lane, a drop on the new lane, and T9. `scheduled()` goes | 3 or 4 entries, and a rule that the snapshot does not show the second schedule (R3) | `lib.rs`, 8 places in `tick.rs`, the tests of R2 and R3 |
| 3: no output command is applied between T6 and T9 of another output | the front waits, as T12 does for one output | nothing | `front.rs`, `engine-server`. A slow adapter then holds each output edit for 1.55 s. `Accepted` comes at T8, so the front must wait one wake more |

Option 1 is the smallest change that makes each row right, and it adds no public item (`docs/coding.md`, rule 4). It leaves one thing: the tick still holds a second copy of a schedule. A later calculation that makes a schedule must also take `scheduled()`. Option 2 removes that cause (`docs/coding.md`, rules 1, 2 and 8). But option 2 changes who owns the schedule, and that is more than this bug. The lead decides if option 2 gets an issue.

## Conditions for the plan of option 1

| # | Condition |
|---|---|
| C1 | The served schedules are read for each command, not one time for each wake: two commands of one wake see each other (rows W1 and W5) |
| C2 | One way to make the schedule of an `Attach`: through `update`. The tick does not build an `Output` by hand |
| C3 | The state gets only the schedule of the output of the `Attach`. No new schedule of a switch gets into the state before T9 (R3) |
| C4 | No allocation and no lock: `scheduled()` is a copy on the stack. `no_alloc` gets the events E1, E2 and E3 for a second output between T6 and T9 |
| C5 | The rule of this floor is in the comment of `first_due` and in one sentence of `docs/design/output-cutover.md` (T6 or T7) |
| C6 | `State::reroute` goes, or the plan says who needs it. No function makes the schedule of a reroute from the state alone |
| C7 | The three events read the served schedules also when the engine does not send. `scheduled()` has no schedule at all then (`tick.rs:737-739`): with it, E3 finds no output between `StopOutputs` and the end of the lanes, and it retires the new lane with no cutoff. T6 does not have that path today (`tick.rs:652-672`) |

## Tests

A failing test comes before the fix (`docs/coding.md`, rule 8). Each row that is wrong today is first seen red.

| Test | Where | Rows |
|---|---|---|
| The test of the issue | `crates/engine-server/tests/routes/grid.rs`, included at the end of `routes.rs` | P with E1, W3 |
| One parametrized test on the stepped clock: a switch of output 1 that the test holds between T6 and T9, then the event for output 2, then T8 and T9 | the same file | P, K, L, S+L and S+P, each with E1, E2 and E3. W1, W2, W4, W5, W6 |
| `rerouted_output` on a state: rows N and S | `crates/engine-core/tests/unit/engine.rs`, beside `a_new_output_joins_the_phase_of_its_rate` (line 1250) | no test asserts the first due time of a reroute today |
| `no_alloc`: E1, E2 and E3 for output 2 between T6 and T9 of output 1 | `crates/engine/tests/no_alloc.rs`, `output_cutover` (line 829) | C4 |

| Fact about the test support | Where |
|---|---|
| The test decides when T8 comes: `handoff.wait()` runs T8 on the thread that calls it. Until then each wake is T7. A `Handoff` that is dropped runs T8 too: the test keeps each one until its T8 | `crates/engine/src/front/opening.rs:176, 198-201` |
| E3 with the same DDP device: the open is ready only after the tick took the probe. With the tick held, the test lets one wake through between `begin` and `open`. Else the open waits 1 s and opens a new device | `front.rs:1053-1058`, `tick.rs:676-679`, `opening.rs:83-87` |
| `Event::Handed { output, due, at }` gives the due time of the schedule that was served, for the old lane and for the new lane | `crates/engine/src/wake.rs:211-215`, `tick.rs:832` |
| `start`, `Wakes` and the DDP receiver are private to the test binary `routes` of `engine-server` | `crates/engine-server/tests/routes.rs:4-7, 32-36` |
| Two switches at the same time have a scenario today, with no check of a due time | `crates/engine-server/tests/scenarios/reroute/cutover.rs:716` |
| The checks of a pull request mutate the changed lines of `tick.rs`. The nightly run does not: `engine` is not a calculation crate | `scripts/mutation-run.mjs:56`, `scripts/layers.mjs:29` |

What each row asserts, from `Event::Handed`:

| Rows | Assertion |
|---|---|
| P, K, S+P, W1 to W6 | from the wake of the event on, the due times of output 2 are the due times of output 1 |
| S+L | from the wake of the event on, the due times of output 2 are those of the settled output |
| L | the first due time of output 2 is the time of the wake of the event. Each next one is one period later |
| K, L, S+L | no due time of output 2 is from before T6. The test counts the `Handed` events of output 2 over the wakes at the time of the event |

An E1 row costs 1 s of real time in the test for each kind of device, because the open waits for `FREE_WITHIN` while the test holds the tick (the issue says it). The plan says how many rows pay that, or it gives the binary `routes` a device that does not wait. Row W4 uses E2 or E3: an E1 cannot come in the wake of T9.

A read of the DDP socket can show that a frame comes. It cannot show that no second frame comes (`docs/coding.md`: no "nothing happened within T"). So the due times are the evidence for the frames that are made up.

## Files and order

| File | Change | Order |
|---|---|---|
| `crates/engine/src/tick.rs` (hot) | E1, E2 and E3 read `scheduled()` | area A, after #531 part 1, before #529 |
| `crates/engine-core/src/lib.rs` (hot) | the comment of `first_due`; `State::reroute` goes | after #531 part 1, before #540 |
| `crates/engine-server/tests/routes/grid.rs`, `routes.rs` | the test of the issue and the rows | |
| `crates/engine-core/tests/unit/engine.rs`, `crates/engine/tests/no_alloc.rs` | the rows above | |
| `docs/design/output-cutover.md` | one sentence | |

One pull request. No edge changes. The plan gets an Opus explain-back against `docs/design/theory.md` and `docs/design/output-cutover.md`.

## Risks

| Risk | What to do |
|---|---|
| A new schedule of a switch gets into the state before T9: readers see the new run early (R3) | C3. The tests of R3 run as they are (`crates/engine/src/cutover.rs`, `scenarios/reroute/cutover.rs`) |
| The stall rows have no fixed answer without #531 part 1 | #583 lands after it. Row W6 is its own test case |
| One more copy of the state for each `Attach` and each T6 | not for each wake. `no_alloc` and the lateness numbers of the scorecard decide |
| Row W4 comes at each load of a show file that sets some outputs one after the other (#507 slice 2) | #507 slice 2 does not wait for #583. Its tests assert no due time of two outputs before #583 lands |
| `Snapshot::outputs_due_at` and `next_output_due` read the state, so they show the old schedule during a switch | only one example uses them (`crates/engine-server/examples/send_to_frame.rs:412`). Not in this ticket |

## Not checked

- I ran nothing, and the checker ran nothing. The values "today" of rows K, L and S+L come from two hand traces of the code. The plan shows each of them with a red test.
- The checker did not check row W6, the count of 8 places for option 2, and the risk about #507.
- A real DMX USB Pro: the switch of 1.55 s and row K with 68 periods.
- `RemoveOutput` of another output between T6 and T9. It makes no schedule, so it has no row here.
