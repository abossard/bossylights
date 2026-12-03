# Floor for #589 and #590: how the engine process ends

Planner, twenty-fifth session, 3 Dec. Version 1, not checked yet. Code lines are at `a81a6c20` (`main` after #530 part 1). #589 is area B (`dev-codex-2`, after #566). #590 is area F (`dev-tools`, after #546 part 2 and #580). Both change the end of `serve` in `crates/engine-server/src/lib.rs`, so they get one floor and one table of limits.

```mermaid
flowchart LR
  S["Stop accepted"] --> C["connections take<br/>their replies"]
  C --> K["the show is saved"]
  K --> R["report"]
  R --> D["devices end:<br/>terminate, finish, drop"]
  D --> X0["exit 0"]
  T["the tick fails"] --> C2["connections are<br/>dropped at once"]
  C2 --> K2["the show is saved"]
  K2 --> D2["devices end"]
  D2 --> X1["exit 1"]
  C -. "#589: a client that takes<br/>no reply holds this for all time" .-> C
  D2 -. "#590: exit 1 comes first,<br/>the devices get no end" .-> X1
```

## Measured

| Ticket | Run | Result |
|---|---|---|
| #589 | `main` at `5b643893`, a probe test, client A reads nothing, client B sends `Stop` | B gets `Stopping`. `serve` did not return in 45 s. It returned 1.6 ms after A closed, and 4.9 s after A started to read (201 replies). Logs: `research/planning/socket-runs/` |
| #590 | `origin/wip/546` at `99716af3` (it has the `terminate` at an engine stop), a counting device, the tick fails, 25 runs | at the return of `serve` the device has 0 `terminate` calls in 25 of 25 runs. `serve` returns 0.01 to 0.08 ms after `failed_engine` is called; the `terminate` comes 0.13 to 2.95 ms after the call; the whole drop ends 0.2 to 8.6 ms after it |
| #590 | the same branch, the tick fails and nobody drops the engine for 1 s, 25 runs | the output thread ends about 12 ms after the failure. The device gets no `terminate` and no drop until the engine drops |

On `main` no code calls `Device::terminate` today: #546 part 2 adds the call. The end of an engine on `main` is `finish_route` and the drop of each device (`crates/engine/src/lane.rs:398-404, 537-552`).

## The end path of today

| # | Step | Clean `Stop` | Failed tick | Who can hold it | Limit today | Where |
|---|---|---|---|---|---|---|
| 1 | the listener closes | yes | yes | nobody known | none | `lib.rs:169-173` |
| 2 | each connection ends | it sends each reply that it owes, then `Stopping`, then a close | `talk` drops the connection at once | a client that reads nothing (clean `Stop` only) | none: **#589** | `lib.rs:180`, `631-637`, `671-689`, `768` |
| 3 | the last save of the show | yes | yes | the file system | none | `lib.rs:177, 181` |
| 4 | the report | yes | no | | | `main.rs:101-106` |
| 5 | the devices end: the threads are joined, each device gets its `finish_route` and its drop | at the end of `run`, on the main thread | `failed_engine` gives the engine to the blocking pool, and `exit(1)` comes at once: **#590** | a driver that hangs | clean: none. Failed: 0 | `lib.rs:191-197`, `main.rs:94-100`, `crates/engine/src/lib.rs:359-373` |
| 6 | the process ends | exit 0 | exit 1 | | | |

Limits around it: a new engine waits 3 s for the port lock of the engine that stops (`FREED`, `main.rs:32`). The end of one route of a DMX USB Pro takes at most about 1.55 s (`FINISH_WITHIN`, `crates/outputs/src/dmx_usb_pro.rs:84`).

## Rules

| # | Rule | Ticket |
|---|---|---|
| E1 | When the engine stops, a connection that takes no reply for 1 s is closed. A connection that takes its replies gets each of them, as today | #589 |
| E2 | After a failed tick, the process ends when the devices ended, or 2 s after the cleanup started, the one that comes first. The exit code is 1 in both cases | #590 |

## Decisions

| # | Decision | Why |
|---|---|---|
| D1 | The 1 s of E1 count for one send: from the `Stop`, for a send that waits then; from its start, for a later send. They do not count for the whole drain of a connection | "Machine load is normal" (`AGENTS.md`): a client that reads on a slow machine can need more than 1 s for 4,099 replies, and it must get each one. A send to a client that reads ends when the socket takes the bytes, which needs no time of that client until about 560 kB wait (the 201 replies of the run) |
| D2 | 1 s | the end of a `Stop` must fit into the 3 s that a new engine waits: 1 s for a client that reads nothing, 1.55 s for the route of a DMX USB Pro, and the rest for the save and the drop |
| D3 | The 2 s of E2 are one limit for the whole cleanup | a device that is healthy needs at most 1.55 s (`FINISH_WITHIN`) and 10 ms in the run. The reason of `failed_engine` stays: a driver that hangs must not hold the report and the exit (`lib.rs:191-193`). 2 s and the save fit into the 3 s of a new engine |
| D4 | No change for a failed tick at the connections: they are dropped at once | `docs/engine.md:85` |
| D5 | No change for a clean `Stop` at the devices: the main thread joins them with no limit | not part of the two tickets. It is on the list of follow-ups below |
| D6 | The close frame after the drain is one try: it does not wait for the client | the pattern of #550 (`socket-limits-design.md`, M6) |

## Rows for #589

A is a client that reads nothing: it sends `Query` until the engine takes no more bytes (the probe `socket-runs/exp_589.rs`). B is a second client.

| # | Scene | Expected | Today |
|---|---|---|---|
| S1 | A reads nothing. B sends `Stop` | B gets `Stopping` and a close. `serve` returns `Ok` when the 1 s of A are over and the show is saved. The engine closes the connection of A | `serve` does not return (45 s measured) |
| S2 | a client that reads has 4,096 places that wait, then `Stop` | each reply in order, then the close, also when the whole drain takes more than 1 s | same (`a_stop_drains_each_waiting_reply_in_order_then_closes`, `tests/api.rs:1506`) |
| S3 | A reads nothing, B reads and has replies that wait. `Stop` | B gets each reply and `Stopping`. A is closed after 1 s. `serve` returns | `serve` does not return |
| S4 | A reads nothing, `Stop`, then the tick fails before the 1 s are over | A is dropped at once, `serve` returns `Err`, exit 1 | same (`tests/tick_failure.rs:24`) |
| S5 | A reads nothing and has an edit on its worker (an output that opens). `Stop` | the worker answers `Stopping`; the hand of A is given back when its connection is closed (`Holding`, `lib.rs:729-737`) | `serve` does not return |
| S6 | A closes its connection during the 1 s | `serve` returns at once, as measured (1.6 ms) | same |

## Rows for #590

| # | Scene | Expected | Today |
|---|---|---|---|
| F1 | one output with a device that counts; the tick fails | when `serve` returns, the device has 1 `terminate` (after #546 part 2), its `finish_route` and its drop | 0 of 25 at the return. In the real process the exit comes first |
| F2 | the drop of the device hangs | `serve` returns `Err` 2 s after the cleanup started. The process prints the failure and exits with 1 | exit 1 at once |
| F3 | a `Stop` drains, then the tick fails | as F1 (`docs/engine.md:87`) | as F1 today |
| F4 | no first picture: `fresh()` fails at the start of `serve` (`lib.rs:115-118`) | as F1: the same function | as F1 today |
| F5 | a DMX USB Pro writes a message when the tick fails | the message on the widget side is whole: its last byte is `E7` (`Drop for DmxUsbPro`, `dmx_usb_pro.rs:478-491`: "so the next opener's first frame is whole") | not measured. The drop is cut by the exit |
| F6 | the real process (`tests/process/tick_failure.rs:175`) | exit 1, the same lines on stderr, no frame after the failure, and the line of the device end comes before the exit | no device line |

## Options for the structure

| Ticket | 1 (recommended) | 2 | 3 |
|---|---|---|---|
| #589 | the one send of a reply (`deliver`, `lib.rs:768`) races with "the life is not `Running`, then 1 s". `talk` and the drain do not change | `talk` gets a third branch that drops the connection 1 s after `Stopping` | `serve` stops its wait at `lib.rs:180` after 1 s |
| | one place; a send that waits at the `Stop` is covered, which a timer in the drain alone does not do | it counts the whole drain: against D1 | the tasks of the connections live on and hold the `Api` while the engine drops |
| #590 | `failed_engine` waits for its blocking task with the limit of E2, then returns the error. `main.rs` does not change | `serve` gives the handle to `main` | `main` sleeps before `exit(1)` |
| | one place, both callers (`lib.rs:117, 185`) | the public signature of `serve` changes | it does not know when the devices ended |

The two tickets change different functions of one file: `deliver` and `failed_engine`. The second one merges `main`; no conflict by hand is expected.

## Expected answers from outside the code

| Answer | Source |
|---|---|
| a client that reads nothing holds the `Stop` | the logs of the probe, `research/planning/socket-runs/` |
| what a client gets at a `Stop` | `docs/engine.md:84, 168, 171` |
| a device gets its `terminate` when the engine stops | `docs/design/outputs-sacn.md:127`, `docs/design/outputs-idn.md:168`, the doc of `Device::terminate` (`crates/outputs/src/lib.rs:60-65`) |
| the last byte of a DMX USB Pro message | the ENTTEC DMX USB Pro API: the end byte `E7` |
| 0 of 25, and the times of the cleanup | the run above |

## Files

| Ticket | File | Change |
|---|---|---|
| #589 | `crates/engine-server/src/lib.rs` | `deliver` and the close frame of the drain; the limit as a constant with its reason |
| #589 | `crates/engine-server/tests/api.rs` | S1 to S6: the probe becomes the test |
| #589 | `docs/engine.md` | the row "Stop while running" (line 84) and the sentence of line 174: a client that reads nothing is closed after 1 s |
| #590 | `crates/engine-server/src/lib.rs` | `failed_engine`, the limit as a constant with its reason; tests beside the `TickFailed` tests |
| #590 | `crates/engine-server/tests/process/tick_failure.rs` | F6 |
| #590 | `docs/engine.md` | the row TickFailed (line 77) and the rows of lines 85 to 87: the devices end, at most 2 s, then exit 1 |

## Risks

| # | Risk | What the plan does |
|---|---|---|
| R1 | A client that takes one reply each 0.9 s holds a `Stop` for a long time (4,099 places) | accepted and written into `docs/engine.md`: the ticket is about a client that reads nothing. A limit for the whole drain would break D1 |
| R2 | A test with a wait of 1 s or 2 s on the real clock | the plan says how the test owns the time (the paused clock of tokio, or a limit that the test sets). The engine slot makes each test of `engine-server` wait, so the rows share one engine where they can |
| R3 | The error line of a failed tick comes up to 2 s later | F6 keeps the order of the lines. The plan says if the line comes before the wait or after it, and why |
| R4 | #590 needs the `terminate` call of #546 part 2 and the counting device of #580 | the order in `lanes.md` |
| R5 | After E1 a `Stop` with a client that reads nothing takes 1 s. A new engine that starts in that second waits for the lock, as today | no change: `FREED` is 3 s |

## Follow-ups, not part of the two tickets

Each is read in the code, not run. The lead decides if one gets an issue.

| # | What | Where |
|---|---|---|
| 1 | At a clean `Stop`, the drop of the engine joins the output threads, the retry thread and the free thread with no limit. A driver that hangs holds exit 0 for all time | `crates/engine/src/lib.rs:359-373`, `dmx_usb_pro.rs:489` (the join), `:657` (`find()` with no limit) |
| 2 | When the runtime of tokio drops, it waits for each blocking task with no limit: an open of a device that hangs holds exit 0 | `lib.rs:1101`; tokio `runtime/blocking/pool.rs` |
| 3 | Nothing ends an engine that does not end. The next start of the app starts a second engine, which gives up after 3 s, and the window shows "disconnected" | `shell/src/main.rs:369-442`, `main.rs:32` |
| 4 | Not known: if a TCP connection that sent no request holds the close of the listener at a `Stop` (step 1). The run of #588 sent `Stop` only after it closed its idle connections | `lib.rs:169-173`; a row for the plan of #588 |
| 5 | The docs of sACN and IDN say that `terminate` is called when the engine stops. On `main` nothing calls it before #546 part 2 merges | `docs/design/outputs-sacn.md:127`, `outputs-idn.md:168` |

## Not checked

| What | Why |
|---|---|
| This floor by an Opus check | it runs after version 1 |
| The numbers of #590 in the real process (`exit(1)`) | the last part of the run was in progress at 14:40 UTC |
| Why the client of the probe needed 4.9 s for 201 replies | not examined. It can be the small frames on the loopback (a wait for an acknowledge) |
| The lines of `lib.rs` after #530 part 2, #550 and #566 | they are not on `main` |
