# #510 design floor: the trace in the engine

Planner, eleventh session, 2 Dec. Facts: a research agent read `main` at `b6aab04` and `plans/506.md` on `origin/wip/506`. Nothing was built or run. This is the floor of the builder's plan. **Real-time core: the plan goes to the planner before code.**

```mermaid
flowchart LR
  C["tick: a command<br/>is applied"] --> R["ring (rtrb)<br/>fixed size, counts losses"]
  B["tick: an output is served<br/>changed bytes"] --> R
  D["tick: the result comes back<br/>outcome, lateness"] --> R
  R --> S["engine-server<br/>reader task"] --> A["API message Trace"]
  A --> T["trace client of #506<br/>the one log file"]
```

## What exists

| Fact | Where |
|---|---|
| The tick: no lock, no allocation, no blocking call, no log, no call outward. "It counts, others read the counters" | `crates/engine/src/tick.rs:401-402`, `docs/coding.md:134-140`, `crates/engine/clippy.toml` |
| The tick pops the commands right before the frame, then builds the frame, then serves each due output | `tick.rs:415-494` |
| `State.frame` counts wakes, not frames of one output. A wake serves only the outputs that are due | `engine-core/src/lib.rs:88-89, 712` |
| A lane frame has `due`, `next` and the count of presses in it. No number | `engine/src/lane.rs:110-127` |
| The result of a send comes back to the tick: outcome and time. The tick counts lateness as `at - due` | `lane.rs:118-119, 953-956`, `tick.rs:887-939` |
| `rtrb` 0.4.1 (MIT or Apache-2.0) is the one ring. `engine` and `outputs` may use it | `Cargo.lock:2944`, `scripts/layers.mjs:27, 29` |
| Two trace rings exist for tests only. One loses with no count, one with a flag | `engine/src/wake.rs:130-185`, `timing.rs:64-90` |
| The API gives held levels, not the bytes of the Mixer. The mixed frame is in the snapshot only for tests | `engine/src/snapshot.rs:22-24, 127-133` |
| The server reads snapshots about each 11 ms. It cannot say frame by frame | `engine-server/src/lib.rs:376-418` |
| `engine-server` has no data folder and no session | `engine-server/src/main.rs:37-44` |
| The trace client of #506 writes `~/.bossylights/traces/trace-<UTC time>.log`, one line for each event: `<local time> frame=<n> <kind> <fields>`. Its first line says: no Mixer bytes | `plans/506.md:10, 41, 56` on `origin/wip/506` |
| The allocation check: a counting allocator, 0 new allocations and 0 frees on the tick over 256 ticks | `engine/tests/no_alloc.rs:618-626` |
| No test asserts a time under 1 s. "No frame was late" is checked on a stepped clock: each hand-over is at its scheduled time | `docs/coding.md:158`, `scenarios/performance/whole_performance.rs:188-209` |

## Decisions, each with the reason

| # | Question | Decision | Why |
|---|---|---|---|
| 1 | Who writes to the ring | the tick only. Results of the output threads come back to the tick already | one producer: `rtrb` is for one writer and one reader. Nothing new on an output thread |
| 2 | The entry | one fixed size, `Copy`, no heap: the wake number, the engine time, the kind, and a small payload | a push is one copy into a slot |
| 3 | The ring is full | the entry is lost, a count increases, and the next entry that fits carries the count | the ticket's rule. The trace never holds the tick |
| 4 | The frame number | the wake number (`State.frame`). A command entry carries the wake that applies it. A bytes entry carries the wake that serves its output. **This differs from the issue ("a press at frame N, the bytes at N+1"):** with one output that is due at each wake, both have the same number; an output that is not due gets its bytes at its first due wake. Tell the lead | it is the truth of the engine: a command is applied right before a frame (`theory.md:74, 86`) |
| 5 | Which frames give a line | a frame whose bytes changed, and a result that is not "accepted on time" (dropped, failed, late). Each second one count line for each output: sent, changed, late | 44 lines a second for a still light hide the press. The owner asked for one line for each event |
| 6 | The changed bytes | at most K pairs (place in the route, value) in the entry, then the count of the rest. The tick compares the new route bytes with the last ones it served for this output. The buffer of the last bytes is as long as the route and comes from the front, allocated off the tick, as a lane does | fixed size. Any output and any fixture: no shape assumed |
| 7 | The cost | the trace is off at the start. Off: one branch on the tick. On: one compare and one copy of the route for each served output. The plan gives the measured lateness with the trace on and off (`engine-server/examples/lateness.rs`), for 1 DMX output and for the largest route (65,536 bytes) | `AGENTS.md`: the output thread runs real-time. A cost that is measured, not guessed |
| 8 | On and off | a command reaches the tick through the command queue. The ring and the buffers come and go as a lane does (`Brings`, the free thread) | no allocation and no free on the tick |
| 9 | Who reads | the reader task of `engine-server`. It sends an API message `Trace {entries, lost}` to the one client that asked. A slow client: the server drops and counts, as `Health.missed` does | one engine, one API. The engine writes no file and needs no data folder |
| 10 | The file | the trace client of #506 writes these lines into its one log file and drops its own first line "no Mixer bytes" | one writer, one file for each session (owner, lead mail 260) |
| 11 | A second trace client | refused with a reason | one reader of the ring. No invalid state |
| 12 | MIDI | the entry kind has a place for it. #510 writes no MIDI entry: the MIDI build ticket adds it | no MIDI code exists |
| 13 | The two test rings (`wake.rs`, `timing.rs`) | left as they are | not asked. A later ticket can join them |

## State rows to write before code

The trace: `Off`, `On`, `On and full`. Each state against each event, one cell each.

| # | Event | Off | On | On and full |
|---|---|---|---|---|
| E1 | a client asks for the trace | On: ring and buffers reach the tick | refused: one reader | refused |
| E2 | a command is applied (a pad, Blackout hold and let-go, Master) | nothing | one entry: wake, kind, its numbers | lost + 1 |
| E3 | an output is served, bytes changed | nothing | one entry: wake, output, the pairs, the count of the rest | lost + 1; the last bytes are still updated |
| E4 | an output is served, bytes equal | nothing | no entry; the count of the second + 1 | the same |
| E5 | a result comes back: accepted on time | nothing | no entry; count | the same |
| E6 | a result comes back: dropped, failed or late | nothing | one entry: wake, output, outcome, lateness | lost + 1 |
| E7 | a second passes | nothing | one count entry for each output | lost + 1 |
| E8 | the reader takes entries | | On | On; the next entry carries the lost count, then it is 0 |
| E9 | the client goes or asks to stop | | Off: ring and buffers go to the free thread | Off |
| E10 | an output is set, changed or removed while On | | its buffer of last bytes comes or goes with its lane; the first frame after it counts as changed | the same |
| E11 | `Stop` | stops | stops; the reader sends what the ring holds | the same |

What runs on the tick, to say in the plan: E2 to E7 only. Each is a compare, a copy or a push of fixed size.

## Expected answers, from outside the code

| Claim | From |
|---|---|
| The wake at which each output is due | a hand table for a stepped clock: the rates 44 and 30 side by side |
| The bytes that change after a press | the fixture file and the look, by hand |
| The lost count | the number of pushes minus the size of the ring, by hand |
| "No frame was late" with a full ring | each hand-over of the stepped clock is at its scheduled time, as `whole_performance.rs:188-209` checks |
| The line format | `plans/506.md:56` |

## Slices

| Slice | Dark or on | What | Files |
|---|---|---|---|
| 1 | dark: only a test switches it on | the entry, the ring, the writes on the tick, the lost count. The table test of E1 to E11 on a stepped clock; the fill test; `no_alloc.rs` with the trace on and with a full ring | `crates/engine/src/trace.rs` (new), one line each in `tick.rs`, `front.rs`, `lib.rs`; `engine/tests/trace.rs` (new), `engine/tests/no_alloc.rs` |
| 2 | on: "The trace shows each press and its bytes" | the API message, the reader task, the lines in the trace client. End to end: a press through the API gives a press line and a bytes line with the wake number, and the same bytes on the fake serial port | `crates/wire/src/lib.rs`, `engine-server/src/lib.rs` (hot file), `scripts/trace*.mjs`, `e2e/trace.spec.ts` or a scenario test (it names its row), `docs/engine.md` |

## Lanes

| Point | |
|---|---|
| Slice 1 | `engine` only. Beside #507 and #455: no shared file |
| Slice 2 | after #506 (the client and the format), after #455 and slice 2 of #507 (`engine-server/src/lib.rs`, one owner at a time) |
| A command for on and off | if it is a new `Command`, it is a hot file (`engine-core`): the plan names it in its first line |

## Risks

| Risk | What to do |
|---|---|
| The compare costs too much for a large DDP route | decision 7: measure first. If the largest route is late, the plan proposes a limit and the lead asks the owner |
| An entry of fixed size is too small for a look that changes 300 bytes | the pairs, then "and 288 more". The lights show the rest |
| The server reader takes entries each 11 ms | the ring holds more than a second of the busiest case. The plan gives the number |
| A trace that is on changes the timing it reports | the count line says "trace on". The lateness check compares on and off |

## Not checked

- Whether `State.frame` increases before or after the commands of a wake are applied: the first row of the table test pins it.
- The bodies of `engine-server/src/health.rs` and of the reader task.
- Whether the tick keeps the bytes of the last frame of an output anywhere today.
