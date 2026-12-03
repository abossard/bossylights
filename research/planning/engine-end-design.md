# Floor for #589, #590 and #591: how the engine process ends

**Version 2 is ok after its second Opus check (3 Dec, 16:07 UTC): "floor ok after changes", 12 findings, all in.** The check ran option 1 of #591 as a small program with the libraries of the engine: rows H1 to H7 do what this floor expects (`research/planning/engine-end-check/report-2.md`, program and log in `check-2/`). Version 1 was not ok (17 findings: `engine-end-check/report.md`). The two tables at the end say where each finding went. The lead decided E2 (2.5 s) and the place of #591 (mail 327).

Planner, twenty-sixth session, 3 Dec. Code lines are at `a81a6c20` (`main` after #530 part 1). The three tickets change the end of `serve` in `crates/engine-server/src/lib.rs`, so they get one floor and one table of limits.

| Ticket | Defect | Rule | Work area |
|---|---|---|---|
| #591 | a client that sent part of an HTTP request holds the end for all time, at a `Stop` and after a failed tick | E3 | B, `dev-codex-2`, after #566 (the lead, mail 327) |
| #589 | a WebSocket client that reads nothing holds a clean `Stop` for all time | E1 | B, `dev-codex-2`, after #591 |
| #590 | after a failed tick, exit 1 comes before the devices end | E2 | F, `dev-tools`, after #546 part 2 and #580 |

```mermaid
flowchart TD
  S["Stop accepted:<br/>the outputs send no more frames"] --> H["HTTP connections end<br/>HOLD #591: half a request"]
  S --> W["WebSocket connections drain<br/>HOLD #589: a client that reads nothing"]
  H --> K["last save of the show"]
  W --> K
  K --> R["report"]
  R --> D["devices end,<br/>one after another"]
  D --> X0["lock free, exit 0"]
  T["the tick fails"] --> H2["HTTP connections end<br/>HOLD #591: half a request"]
  H2 --> K2["WebSockets dropped at once,<br/>last save"]
  K2 --> X1["exit 1<br/>DEFECT #590: it comes before<br/>the devices end"]
```

## The end of a `Stop` does not promise to fit the 3 s of `FREED`

A new engine waits 3 s for the port lock of the engine that stops (`FREED`, `crates/engine-server/src/main.rs:32`). The old engine frees the lock after its devices ended (`main.rs:84, 94-108`). No rule of this floor makes that fit, and no rule can: a client that reads slowly has no limit, a driver that hangs has no limit, and the devices end one after another.

| Part of the end | Healthy | Slow, with a limit | No limit |
|---|---|---|---|
| HTTP connections | 0.2 ms (measured) | 1 s (E3) | |
| WebSocket connections | each client reads: some ms | 1 s for a client that reads nothing (E1) | a client that takes one reply each 0.9 s (R1). An edit on a worker that waits for the file system, for a free blocking thread or for a long prepare (#600) |
| last save | some ms | | the file system |
| each DMX USB Pro | 38 ms (31 to 44, measured). The whole end of an engine with one healthy output: 54 ms (32 to 99) | a port that takes no byte: 288 ms (measured), at most about 515 ms. A slow port: 1,353 ms (833 to 1,416, measured); the limit of `finish_route` is 1,546 ms | the adapter is lost and the list of USB ports hangs (follow-up 1) |
| each DDP output | no closing frame: the drop only signals its thread | | |

For a client that reads nothing from the `Stop` on, the clocks of E1 and E3 start at the `Stop` and run side by side: together they take about 1 s. By D1 the 1 s of E1 start again for each later send. So a rig with healthy ports and clients that do their part ends in less than 1 s, and one client that does not do its part adds about 1 s. A slow port adds up to about 1.5 s. In the run, 2 and 4 ports that stopped to take bytes at the same time ended in the same 0.3 s as one. Ports that stall at different times were not measured: a lost port is looked for again each 500 ms (`LOOK_EVERY`, `crates/outputs/src/dmx_usb_pro.rs:68`) and can stall again, so each one can add up to about 515 ms.

What a person sees when the end takes longer than 3 s: the app starts a new engine, that engine gives up after 3 s, and the window shows "disconnected" (`shell/src/main.rs:414-442`). This is as today. Follow-up 3 names it.

## Measured

| Ticket | Run | Result |
|---|---|---|
| #589 | `main` at `5b643893`, a probe test, client A reads nothing, client B sends `Stop` | B gets `Stopping`. `serve` did not return in 45 s. It returned 1.6 ms after A closed, and 4.9 s after A started to read (201 replies, 560,748 bytes). Logs: `research/planning/socket-runs/` |
| #590 | `origin/wip/546` at `99716af3` (it has the `terminate` at an engine stop), a device that counts, the tick fails, 25 runs | at the return of `serve` the device has 0 `terminate` calls in 25 of 25 runs. `serve` returns 0.01 to 0.08 ms after `failed_engine` is called; the `terminate` comes 0.13 to 2.95 ms after the call; the whole drop ends 0.2 to 8.6 ms after it |
| #590 | the same branch, the tick fails and nobody drops the engine for 1 s, 25 runs | the output thread ends about 12 ms after the failure. The device gets no `terminate` and no drop until the engine drops |
| #590 | the real process with its `exit(1)`, 49 child processes | exit code 1 in 49. `terminate` in 0. The drop of the device in 0. The drop of the engine started in 27 and ended in 0 (`research/planning/590-run/`) |
| #591 | a small program with the library versions of the engine (axum 0.8.9, hyper 1.12.0), no engine | a client that sent `G` or half a request: the graceful end did not return in 5 s. A client that sent no byte: 0.18 ms. A whole request, then idle: 0.15 ms (`research/planning/engine-end-check/run.log`) |
| #591 | the engine at `a81a6c20`, a probe test: H sent `G`, then B sends `Stop`; 5 runs | B gets `Stopping` and is closed in 0.2 to 0.8 ms. `serve` did not return in 10 s in 5 of 5 runs. It returned `Ok` 0.35 to 1.43 ms after H closed. A new connect is refused. No frame goes out. The show was on disk before: the keeper saves after each change |
| #591 | the same, the tick fails in place of the `Stop`; 5 runs | `serve` did not return in 10 s in 5 of 5 runs. It returned `Err(TickFailed)` 0.28 to 0.69 ms after H closed |
| #591 | the same with H that sent no byte, and with H that sent a whole GET; `Stop`; 5 runs each | `serve` returned in 12 to 267 ms, and in 12 to 25 ms |
| devices | the drop of an engine with 1 DMX USB Pro on a fake port, 10 runs each, minimum / median / maximum | healthy: 32 / 54 / 99 ms, of which the output takes 31 / 38 / 44 ms. The port takes no byte: 273 / 288 / 296 ms. The port takes 64 bytes each 50 ms: 833 / 1,353 / 1,416 ms |
| devices | 2 and 4 outputs whose ports take no byte | 277 / 283 / 321 ms and 277 / 288 / 306 ms: the same as one |
| devices | output 1 takes no byte, output 2 is healthy | the port of output 2 closes 306 / 315 / 506 ms after the start: after all of output 1 |
| devices | the same drop after a failed tick | healthy: 68 / 72 / 84 ms (the output 36 / 42 / 55 ms, the retry thread 24 / 31 / 37 ms; the port closes 36 / 41 / 46 ms after the start). No byte: 278 / 285 / 338 ms |

The runs of the last 7 rows: `research/planning/engine-end-check/end-times/report.md` (debug build, macOS, load average 34 to 79). Why a port that takes no byte ends fast: it counts as lost after 500 ms (`STALLED_FOR`, `crates/outputs/src/dmx_usb_pro.rs:78`), `lose` closes it (`:752-755`), and a port thread with no port has nothing to finish (`:615-632`). Each port thread counts its 500 ms at the same time, so the ports of the run did not add up. Not measured: 2 or more slow ports in one engine, and ports that stall at different times.

On `main` no code calls `Device::terminate` today: #546 part 2 adds the call. The app has two output kinds today, DDP and DMX USB Pro (`crates/engine-core/src/model/kinds.rs:12-21`). DDP has no closing frame. So the exit of today takes only the end of a DMX USB Pro: its last message, its drain and its close.

## The end path of today

Steps 2 and 3 run side by side: the drain of a WebSocket connection starts at the `Stop`, not after the listener closed. `serve` waits for step 2 first, then for step 3.

| # | Step | Clean `Stop` | Failed tick | Who can hold it | Limit today | Where |
|---|---|---|---|---|---|---|
| 1 | `stopping()`: no change is admitted, the outputs send no more frames. The lights hold the last frame that each device got | at the `Stop` request | the tick is gone; each output thread ends about 12 ms later | | | `lib.rs:853-856, 1341-1347`; `crates/engine/src/front.rs:1955-1960` |
| 2 | the listener closes, and `serve` waits for each HTTP connection that did not upgrade | yes | yes | **a client that sent part of a request: #591** | none | `lib.rs:169-173`; axum `serve/mod.rs:296-303` |
| 3 | each WebSocket connection ends | it sends each reply that it owes, then a close frame. `Stopping` goes to the connection that sent `Stop` and to an edit on a worker | `talk` drops the connection at once | **a client that reads nothing (clean `Stop` only): #589**. Also the wait for an edit on a worker (`lib.rs:681`): a save that the file system holds, a prepare that waits for a free blocking thread or takes long (`lib.rs:1202-1216`). No client causes this wait and E1 does not limit it: #600 | none | `lib.rs:631-637, 671-689, 768` |
| 4 | `stopping()` again, then the last save is asked | yes | yes | | | `lib.rs:174-177` |
| 5 | `serve` waits for step 3 | yes | yes | as step 3 | none | `lib.rs:180` |
| 6 | the keeper ends: the last save of the show | yes | yes | the file system | none | `lib.rs:181` |
| 7 | the reader ends and gives the engine back | yes | yes | | | `lib.rs:182-183` |
| 8 | the report | yes | no | | | `main.rs:101-106` |
| 9 | the devices end, one after another on one thread: the output thread is joined, then `finish_route`, then the drop of the device | at the end of `run`, on the main thread | `failed_engine` gives the engine to the blocking pool, and `exit(1)` comes at once: **#590** | a slow port, a driver that hangs | clean: none. Failed: 0 | `lib.rs:185, 191-197`; `main.rs:94-100`; `crates/engine/src/lib.rs:359-373`; `crates/engine/src/lane.rs:398-404, 537-552` |
| 10 | the port lock is free | after step 9 | at the exit | | | `main.rs:84` |
| 11 | the runtime drops: it waits for each blocking task | yes | no: `exit` runs no destructor | an open of a device that hangs (follow-up 2) | none | `main.rs:46` |
| 12 | the process ends | exit 0 | exit 1 | | | |

## Rules

| # | Rule | Ticket |
|---|---|---|
| E1 | When the engine stops, a WebSocket connection that takes no reply for 1 s is closed. A connection that takes its replies gets each of them, as today. E1 is a limit for a send. It is no limit for the wait for an edit on a worker | #589 |
| E2 | After a failed tick, the process ends when the devices ended, or 2.5 s after the end of the devices started, the one that comes first. The exit code is 1 in both cases | #590 |
| E3 | At a `Stop`, the engine waits at most 1 s for the HTTP connections that did not upgrade. After a failed tick it does not wait for them | #591 |

## Decisions

| # | Decision | Why |
|---|---|---|
| D1 | The 1 s of E1 count for one send: from the `Stop`, for a send that waits then; from its start, for a later send. They do not count for the whole drain of a connection | "Machine load is normal" (`AGENTS.md`): a client that reads on a slow machine can need more than 1 s for 4,099 replies, and it must get each one. A send to a client that reads ends when the socket takes the bytes. It needs time of that client only when about 560 kB wait (the 201 replies of the run) |
| D2 | 1 s for E1 | A send waits only when the buffers are full. When a client frees no byte of 560 kB in 1 s, it hangs or it is gone. The cost of a wrong cut is small: no reply after the `Stop` changes the show, and that client sees the close of an engine that stops. The cost of a longer wait is real: the lights get no frame after the `Stop`, and the engine holds its devices and its lock while it waits. The number does not come from `FREED` |
| D3 | 2.5 s for E2, one limit for the whole end of the devices (the lead, mail 327) | It is above each measured case (the longest was a slow port, 1,416 ms) and above the limit of `finish_route` for one device (1,546 ms, `dmx_usb_pro.rs:84`). The exit still comes inside the 3 s of `FREED`. One limit for all devices, because the server cannot see which device ended. It cuts a driver that hangs, which is its reason (`lib.rs:191-193`). It can cut slow ports if they add up (not measured), and a healthy end on a machine that is very busy: the tick is gone then, and a new engine must get the lock |
| D4 | After a failed tick the engine waits for no client. WebSocket connections are dropped at once, as today. HTTP connections get no wait (new) | `docs/engine.md:85`: "Health and new upgrades return 503 while reachable" promises no answer |
| D5 | No change for a clean `Stop` at the devices: the main thread joins them with no limit | not part of the three tickets: follow-up 1 |
| D6 | The close frame after the drain (`lib.rs:687`) is one try: it does not wait for the client | it is a second send that waits, and it does not go through `deliver`. #550 brings the helper for "a close that is one try" (`socket-limits-design.md`, M6). #589 merges after #550 and uses that helper |
| D7 | 1 s for E3, the same number as E1, counted from the `Stop` | `/health` and `/version` answer in less than 1 ms. One number says how long a `Stop` waits for a client that does not do its part. The two clocks run side by side |
| D8 | E3 is a limit for the wait, not a time limit for the request header | it holds for each state of a connection (half a header, half a body, an answer that the client does not take). It needs no listener of our own and no new dependency. A time limit for the header is a different need: it frees the connection of a client that never sends its request while the engine runs. That is the resource of #588 |
| D9 | After a failed tick the devices end on a thread of their own, not on the blocking pool | a busy pool must not delay the end: in `tests/tick_failure.rs:25-29` the one blocking thread is held. The runtime of a test waits for each blocking task at its drop, and it does not wait for a thread |

## Rows for #591

H is a raw TCP client. B is a WebSocket client. One DMX USB Pro on the fake port sends frames (`tests/common/mod.rs:105-150`).

"No new frame after the `Stop`" in H1 and S1 means: the fake port gets at most the messages that the DMX USB Pro had at the `Stop`, the one that it writes and the one in its queue (`crates/outputs/src/dmx_usb_pro.rs:347, 615-621`). Each one is equal to the last frame before the `Stop`. Then no message comes. The run of #591 saw no DDP frame from 1 s after the `Stop` on.

**How a test shows it (3 Dec, 19:25 UTC, from the explain-back of the plan of #591, `crew/reports/591-plan-check.md`, gaps 1 and 2).** A count of the messages that the listener of the fake port parsed depends on load: the pty holds earlier messages, and they count after the `Stop`. So H1, and S1 of #589, use a stepped engine: the tick is held, the test wakes until the trace has `Event::Handed` of output 1 and `heard` has the frame with the value, then the `Stop`, then one wake more: that wake has no `Event::Handed` of output 1 (`crates/engine/src/tick.rs:795-797, 832`). And in each row H writes first, then a new client does one whole `GET /health`, then the `Stop` or the failed tick: axum's `select!` is not biased, and a signal before hyper read the bytes of H cancels that connection (the hold formed in 40 of 40 runs with this order, in 0 to 20 of 40 without it).

| # | Scene | Expected | Today |
|---|---|---|---|
| H1 | H sent `G` and stays connected. B sends `Stop` | B gets `Stopping` and a close frame. The fake port gets no new frame after the `Stop` (see below). `serve` returns `Ok` when the limit is over, and the show is saved. The port closes when the engine drops | `serve` does not return (10 s, 5 of 5 runs) |
| H2 | H sent `G`. The tick fails | `serve` returns `Err` with no wait for H. In the real process: exit 1 | `serve` does not return (10 s, 5 of 5 runs), so no exit |
| H3 | H sent no byte, or H sent a whole `GET /version`, read the answer and stays connected. `Stop` | `serve` returns with no wait, as today | same (0.18 ms, 0.15 ms in the small program) |
| H4 | H sent `G`. `Stop`. H closes before the limit is over | `serve` returns at once | same (0.35 to 1.43 ms after H closed) |
| H5 | H sent `GET /version HTTP/1.1` with no end of the header. `Stop`. H sends the rest before the limit is over | H gets its answer and the connection closes. `serve` returns then | `serve` returns then |
| H6 | H sent half an upgrade request for `/api`. `Stop`. The limit is over. H sends the rest | `serve` returned at the limit. H gets 503 or a closed connection, never a WebSocket (`connect`, `lib.rs:482-489`) | `serve` does not return before H sends the rest |
| H7 | H sent `G`. `Stop`. The tick fails before the limit is over | `serve` returns `Err` at once | `serve` does not return |

## Rows for #589

A is a client that reads nothing: it sends `Query` until the engine takes no more bytes (the probe `socket-runs/exp_589.rs`). B and C are other clients. When a client must get each reply, it stops to send before the `Stop`: the drain reads nothing, and a close with bytes that nobody read can become a reset (`socket-limits-design.md`, the reset problem).

| # | Scene | Expected | Today |
|---|---|---|---|
| S1 | A reads nothing. One DMX USB Pro on the fake port sends frames. B sends `Stop` | B gets `Stopping` and a close frame. The fake port gets no new frame after the `Stop` (see below). `serve` returns `Ok` when the limit of A is over, and the show is saved. The engine closed the connection of A. The port closes when the engine drops | `serve` does not return (45 s measured), the port never closes |
| S2 | B reads and has 4,096 places that wait. B sends `Stop` and sends nothing more | each reply in order, then the close frame, also when the whole drain takes more than the limit | same (`a_stop_drains_each_waiting_reply_in_order_then_closes`, `tests/api.rs:1506`) |
| S3 | A reads nothing. B reads and has replies that wait. C sends `Stop` | B gets each reply, then the close frame. C gets `Stopping`. A is closed at the limit. `serve` returns | `serve` does not return |
| S4 | A reads nothing. `Stop`. The tick fails before the limit is over | A is dropped at once, `serve` returns `Err` | same (`tests/tick_failure.rs:24`) |
| S5 | A sent an edit that opens an output slowly, then 1,000 `Query` requests, and reads nothing. No reply went out, because each one waits behind the edit. `Stop` | the worker answers `Stopping` at once (`lib.rs:1117-1121`). The drain sends it and the replies behind it until the buffers of A are full. That send waits, and A is closed 1 s after its start. `serve` returns. The test frees the open before its runtime drops: the open holds a blocking thread, and the runtime waits for it at its drop (follow-up 2). No assert on the hand of A: after the `Stop`, `let_go` changes nothing (`lib.rs:1292-1300, 1329-1337`) | `serve` does not return |
| S6 | A closes its connection before the limit is over | `serve` returns at once (1.6 ms measured) | same |
| S7 | the send that waits is the close frame | one try, then the end. TCP cannot make this state in a reliable way: the last reply must fit and 2 bytes more must not. The test of the helper is the test of #550. The plan names it, and pins a mutant of `lib.rs:687` with this reason if no test fails for it | the send waits |

## Rows for #590

"The device ended" means: its `finish_route`, its `terminate` (after #546 part 2, pull request #596) and its drop.

| # | Scene | Expected | Today |
|---|---|---|---|
| F1 | one output with a device that counts (the device of #580). The tick fails | when `serve` returns `Err`, the device ended | 0 of 25 at the return. In the real process 0 of 49 |
| F2 | the drop of the device hangs, in the test process | `serve` returns `Err` when the limit is over (the test sets the limit). Then the test frees the hang, and the device ends: no thread of the test stays in a hang | `serve` returns at once |
| F3 | a `Stop` drains, then the tick fails | as F1 (`docs/engine.md:87`) | as F1 today |
| F4 | no first picture: `fresh()` fails at the start of `serve` (`lib.rs:115-118`). The test adds an output on the `Sender` before `serve`: in the real process no output exists at that time, because the show file keeps no outputs | as F1: the same function | as F1 today |
| F5 | a DMX USB Pro on the fake port sends frames. The tick fails. In the test process only: the process test uses the real `find()` | when `serve` returns `Err`: each message that the fake port got is whole (its last byte is `E7`), and the port is closed | at the return the port is open: `serve` returns in 0.08 ms, and the port of a healthy output closes 36 to 46 ms after the end started |
| F6 | the real process with a device that ends and writes one line to stderr at its drop (a new process test) | exit 1, the two texts of today on stderr, and the line of the device | no line of the device (0 of 49) |
| F7 | the real process, the device of output 1 never returns from a write (the test of today, `tests/process/tick_failure.rs:175`, its `StuckWrite`) | exit 1 when the limit is over, with the same two texts on stderr. The device of output 2 gets no end: the devices end one after another (#599) | exit 1 at once |
| F8 | H sent `G` (#591), one device that counts. The tick fails | `serve` returns `Err` with no wait for H, and the device ended | #591: `serve` does not return |
| F9 (the lead: it stays in #590, mail 335) | a clean `Stop`, `serve` returned `Ok`, and the tick fails before the report: `report` calls `engine.fresh()` and gets `TickFailed` (`main.rs:101-106, 137-138`). One device that ends and writes one line to stderr at its drop | as F6: the device ends inside the limit of E2, then exit 1 | `exit(1)` at `main.rs:104` while `main` holds the engine: no device ends |

## Options for the structure

| Ticket | 1 (recommended) | 2 | 3 |
|---|---|---|---|
| #591 | `serve` stops its wait for axum (`lib.rs:169-173`): the wait ends when axum ended, at once when the tick failed, or 1 s after the life left `Running` | a listener of our own (hyper-util) with a time limit for the request header, and each connection task is stopped at the end | |
| | one place, no new dependency, each state of a connection. A connection task that still lives holds only its socket and one `Arc` of the API state. It ends when its client closes or the runtime drops. It answers one request more, then the connection closes: `/health` and `/api` answer 503 (`lib.rs:473-489`), `/version` answers 200 (`lib.rs:162-165`). The arm for the failed tick waits on the life (`ServerLife::TickFailed`), the same watch that gives axum its signal (`lib.rs:1262-1279`). An arm that reads only the tick status gives up too, but axum gets no signal then: a connection that is idle stays open and answers until the runtime drops (measured, rows H2b and H2c of `check-2/run.log`) | about 40 lines that copy `axum::serve`, two direct dependencies more. A half body can still hold it. The plan of #588 decides if it needs this listener for its own limit | |
| #589 | the one send of a reply (`deliver`, `lib.rs:768`) races with "the life is not `Running`, then 1 s". The close frame after the drain becomes one try (D6). The rest of `talk` and of the drain does not change | `talk` gets a third branch that drops the connection 1 s after `Stopping` | `serve` stops its wait at `lib.rs:180` after 1 s |
| | one place for each reply: a send that waits at the `Stop` is covered, which a timer in the drain alone does not do. A send that the limit stops leaves its frame in the buffer of the library, and the socket drops next | it counts the whole drain: against D1 | the tasks of the connections live on and hold the `Api` while the engine drops |
| #590 | `failed_engine` becomes `async`: a thread of its own drops the front and the engine and then sends one signal. `failed_engine` waits for the signal or for 2.5 s, then it returns the error. The two callers wait for it (`lib.rs:117, 185`, both in `serve`). `main.rs` changes at one place: at the `Err` of `report` it gives the engine to the same end (F9) before `exit(1)`. So the end with its limit is one function that `main` can call | `serve` gives the handle of the end to `main` | `main` sleeps before `exit(1)` |
| | one function for the three places, and the limit starts when the end of the devices starts (D9). At `lib.rs:185` the thread drops one `Arc` of the API state. A connection task that the race of #591 left holds one more until the runtime drops. That does no harm: the threads of the engine end on its own life event, not on the drop of the `Sender` (`crates/engine/src/lib.rs:359-373`, `crates/engine/src/front/opening.rs:348-409`). In the small program a device end that hangs reached the limit at 2,510 ms, and the runtime dropped in 1.7 ms with no wait for that thread | the public signature of `serve` changes | it does not know when the devices ended |

The three tickets change different places of one file: the wait at `lib.rs:169-173` (#591), `deliver` and `lib.rs:687` (#589), `failed_engine` (#590). Each later one merges `main`; no conflict by hand is expected.

## Expected answers from outside the code

| Answer | Source |
|---|---|
| a client that reads nothing holds the `Stop` | the logs of the probe, `research/planning/socket-runs/` |
| half a request holds the graceful end of axum; no byte and a whole request do not | `research/planning/engine-end-check/run.log`; hyper `h1/conn.rs:57, 903-911` |
| what a client gets at a `Stop` | `docs/engine.md:84, 168, 171` |
| what a client gets after a failed tick | `docs/engine.md:85-87` |
| a device gets its `terminate` when the engine stops | `docs/design/outputs-sacn.md:127`, `docs/design/outputs-idn.md:168`, the doc of `Device::terminate` (`crates/outputs/src/lib.rs:60-65`). These kinds are not in the app before #211 |
| the last byte of a DMX USB Pro message | the ENTTEC DMX USB Pro API: the end byte `E7` |
| 0 of 25, and the times of the cleanup | the run above |

## Files

| Ticket | File | Change |
|---|---|---|
| #591 | `crates/engine-server/src/lib.rs` | the wait at lines 169-173; the limit as a constant with its reason |
| #591 | `crates/engine-server/tests/api.rs`, `tests/tick_failure.rs`, `tests/process/` | H1 to H7; H2 also in the real process |
| #591 | `docs/engine.md` | the rows "Stop while running" (line 84) and "Tick unwinds" (line 85): how long the engine waits for an HTTP connection |
| #589 | `crates/engine-server/src/lib.rs` | `deliver` and the close frame of the drain; the limit as a constant with its reason |
| #589 | `crates/engine-server/tests/api.rs` | S1 to S6: the probe becomes the test |
| #589 | `docs/engine.md` | the row "Stop while running" (line 84), the row "the engine stops" of the socket table (line 171: "every waiting request is answered" is false for a client that takes no reply for 1 s) and the sentence of line 174: a client that reads nothing is closed after 1 s |
| #590 | `crates/engine-server/src/lib.rs` | `failed_engine`, the limit as a constant with its reason; F1 to F5 and F8 beside the `TickFailed` tests and in `tests/tick_failure.rs` |
| #590 | `crates/engine-server/src/main.rs` | the `Err` of `report` (lines 101-106): the same end before `exit(1)` (F9) |
| #590 | `crates/engine-server/tests/process/tick_failure.rs` | F6 and F9 (new), F7 (the test of today: its exit comes 2.5 s later) |
| #590 | `docs/engine.md` | the row TickFailed (line 77) and the rows of lines 85 to 87: the devices end, at most 2.5 s, then exit 1 |

## Risks

| # | Risk | What the plan does |
|---|---|---|
| R1 | A client that takes one reply each 0.9 s holds a `Stop` for a long time (4,099 places) | accepted and written into `docs/engine.md`: the ticket is about a client that reads nothing. A limit for the whole drain would break D1 |
| R2 | A test with a wait on the real clock | the test sets each limit (a value of `test-support`). The paused clock of tokio does not work here: it moves the time while a task waits for a socket, and it does not move while a blocking task runs. A row that expects no cut must hold for each machine load: the plan says how. The hard rows: S3 needs a cut (A) and no cut (B) in one engine with one limit, and S2 needs a drain that takes longer than the limit while no send does. F6 and F9 use the 2.5 s of the real process: the end of their device takes about 40 ms, and the plan says if the child process sets a longer limit of its own |
| R3 | The 1 s of E1 and of E3 are fixed limits that the load can reach: a window that does not read for 1 s on a busy machine loses its last replies at a `Stop` | accepted, with the reason of D2 in the code and in `docs/engine.md` |
| R4 | #590 needs the `terminate` call of #546 part 2 and the counting device of #580 | the order in `lanes.md` |
| R7 | After a failed tick, the line `bossylights-engine: the tick thread failed` comes up to 2.5 s later than today: `main` prints it after `serve` returned | accepted. The text of the panic is on stderr at once. F6 and F7 check the texts, not their times |
| R5 | After E1 and E3, a `Stop` takes 1 s more when one client does not do its part. A new engine that starts in that second waits for the lock, as today | no change: `FREED` is 3 s |
| R6 | #551 changes the link timer of the DMX USB Pro, so the end times of a slow port change with it | the plan of #590 reads the numbers again if #551 is on `main` |

## Follow-ups, not part of the three tickets

Each is read in the code, not run. The lead decides if one gets an issue.

| # | What | Where |
|---|---|---|
| 1 | At a clean `Stop`, the drop of the engine joins the output threads, the retry thread and the free thread with no limit. A driver that hangs holds exit 0 for all time | `crates/engine/src/lib.rs:359-373`, `dmx_usb_pro.rs:489` (the join), `:657` (`find()` with no limit) |
| 2 | When the runtime of tokio drops, it waits for each blocking task with no limit: an open of a device that hangs holds exit 0 | `lib.rs:1101`; tokio `runtime/blocking/pool.rs:314-337` |
| 3 | Nothing ends an engine that does not end. The next start of the app starts a second engine, which gives up after 3 s, and the window shows "disconnected" | `shell/src/main.rs:369-442`, `main.rs:32` |
| 4 | The docs of sACN and IDN say that `terminate` is called when the engine stops. On `main` nothing calls it before #546 part 2 merges | `docs/design/outputs-sacn.md:127`, `outputs-idn.md:168` |
| 5 | **#599** (the lead opened it: low, area F, `needs-triage`): the devices end one after another on one thread. A device that hangs in output 1 takes the end from each output behind it: at a `Stop` exit 0 never comes, after a failed tick the limit of E2 cuts them. One thread for each lane at the drop would give each healthy device its end | `crates/engine/src/lib.rs:359-373`, `crates/engine/src/lane.rs:537-552`; measured: a healthy port behind a stalled one closes after it |
| 6 | **#600** (the lead opened it: low, `area:foundation`, `needs-triage`): at a `Stop`, the drain of a connection waits for an edit on its worker with no limit (`results.recv()`): a save that the file system holds, a prepare that waits for a free blocking thread, a long prepare. `tests/tick_failure.rs:46-52` makes this state on purpose. No client causes it by a read that it does not do, so it is not part of #589 | `lib.rs:681, 1202-1216, 1255` |

## Where each finding of the check of version 2 went

| Finding | Where |
|---|---|
| 1 (the tick fails after `serve` returned `Ok`) | F9, option 1 of #590, the Files table |
| 2 (a DMX USB Pro can write 2 messages after the `Stop`) | the paragraph before H1 |
| 3, 4 (what a task that lives on answers; the arm waits on the life) | option 1 of #591 |
| 5 (`docs/engine.md:171`) | the Files table, #589 |
| 6 (the drain waits for a worker) | step 3, E1, the table on `FREED`, follow-up 6 |
| 7 (S5 holds a blocking thread) | S5 |
| 8, 9, 11 (the sentences on the times) | the section on `FREED`, "Measured", F5 |
| 10 (rows that depend on load) | R2 |
| 12 (one `Arc` more) | option 1 of #590 |

## Where each finding of the check of version 1 went

| Finding | Where |
|---|---|
| 1 (half a request) | #591, E3, D8, rows H1 to H7, step 2 |
| 2 (the budget of 3 s) | the section on `FREED`. The run corrected the finding: the ends of ports that take no byte do not add up |
| 3 (2 s, the blocking pool) | D3, D9. The 2.07 s of the finding did not occur in a run: the longest end of one device was 1,416 ms |
| 4 (the close frame) | D6, S7, option 1 of #589 |
| 5, 11, 12 (S5, F4, F5) | S5, F4, F5 |
| 6, 16 (steps that were missing, who gets `Stopping`) | the end path, steps 1 to 12 |
| 7 (no DMX row for #589) | S1, H1 |
| 8 (the paused clock) | R2 |
| 9, 10 (one device hangs, the test must free it) | F2, F6, F7, follow-up 5 (#599) |
| 13 (two output kinds) | "Measured", last paragraph |
| 14 (the process run ended) | "Measured" |
| 15 (a reset for a client that sends) | the first paragraph of the rows of #589 |
| 17 (limits that the load can reach) | D2, R3 |

## Not checked

| What | Why |
|---|---|
| A patched `serve` in the engine | the second check ran option 1 of #591 as a small program with the libraries, with no engine. The first test of the plan is H1 |
| 2 or more slow ports in one engine; a port at the start of its stall (about 515 ms); the end with `stop_outputs` before the drop; a release build; Linux | not in the run (`engine-end-check/end-times/report.md`) |
| Why the client of the probe needed 4.9 s for 201 replies | not examined |
| If the web view of the window stops to read when it is hidden (can the real window be client A) | it needs a run of the app. Today no product UI sends `Stop` |
| What the serial driver sends after the process exits with bytes that it still holds | it depends on the driver of the system |
| The lines of `lib.rs` after #530 part 2, #550 and #566 | they are not on `main` |
