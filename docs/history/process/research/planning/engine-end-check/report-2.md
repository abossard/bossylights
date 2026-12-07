floor ok after changes

# Check of the floor for #589, #590 and #591 (engine-end-design.md, version 2)

The code is at `a81a6c20` (the read-only copy). The libraries are axum 0.8.9, hyper 1.12.0, hyper-util 0.1.21 and tokio 1.54.1. The small program and its logs are in `/private/tmp/claude-501/s/952255973320/scratchpad/end-check-2/` (`src/main.rs`, `Cargo.toml`, `run.log`, `run2.log`, `run3.log`; the three runs gave the same results). The program of the first check is beside them as `first-check-main.rs`.

The floor closes 16 of the 17 findings of version 1, and its numbers agree with the logs. The run of option 1 of #591 shows that the libraries do what rows H1 to H7 expect. The floor needs changes in three places before a plan starts. A third path to exit 1 exists that skips the end of the devices. The DMX check of H1 and S1 cannot hold as it is written. One sentence about the connections that the race leaves behind is wrong.

## Findings

| # | Level | Finding | Evidence | Correction |
|---|---|---|---|---|
| 1 | missing row | A third path gives exit 1 before the devices end. When the tick fails after `serve` returned `Ok`, `report` calls `engine.fresh()`, which returns `TickFailed`. Then `main` calls `exit(1)` while it still holds the engine. Option 1 of #590 changes only the two callers in `serve`, so this path keeps the defect. The window is small: from the check at `lib.rs:184` to the end of `fresh()`, about two wakes. | `main.rs:101-106` (the `exit(1)` at `:104`), `main.rs:137-138`; `engine/src/lib.rs:352-356` | Add a row F9: "the tick fails after `serve` returned `Ok`, before the report". Say what E2 expects there. One way: `main` gives the engine to the same end function before it exits. Or write that this case is accepted, and why. |
| 2 | unclear | H1 and S1 expect "the fake port gets no frame after the `Stop`". A DMX USB Pro can write up to two messages after the `Stop`: the message in progress, and the one in its queue of one. `finish_turn` also writes the queued message. The run of #591 measured "no frame" only from 1 s to 2 s after the `Stop`, and with DDP. | `dmx_usb_pro.rs:347` (queue of one), `:615-621`; `exp2-raw.log`: `ddp_during_1s_from_1s=0` | Write the check so that it holds: "after the `Stop`, the port gets at most the messages that were in progress or queued at the `Stop`, and each one equals the last frame before the `Stop`". |
| 3 | wrong fact | Option 1 of #591 says that a connection task that still lives "can answer only 503". The route `/version` does not read the state, so it answers 200. A path that does not exist answers 404. The run shows 200 for `/version` after the race gave up. | `lib.rs:162-165`; `run.log` rows H5 and H2b | Write: "`/health` and `/api` answer 503; `/version` answers 200". Also say that the task ends when its client sends the rest of the request, because keep-alive is then off. |
| 4 | note | The race arm for a failed tick must wait on `life`, which `tick_failed()` moves. If it waits on the tick status alone, axum's signal task never fires. Then a connection with keep-alive stays open after `serve` returned, and it keeps answering requests until the runtime drops. | `run.log` rows H2b and H2c; axum `serve/mod.rs:276-280`; `lib.rs:1273-1279` | Write into option 1: "the arm waits for `ServerLife::TickFailed` on `life`". |
| 5 | missing row (docs) | The Files table names `docs/engine.md` lines 84 and 174 for #589. Line 171 says that at a stop "every waiting request is answered in order, then close". After E1, this is not true for a client that takes no reply for 1 s. | `docs/engine.md:171` | Add line 171 to the docs row of #589. |
| 6 | missing row | The drain can wait without a send, so E1 does not cover it. At a `Stop`, `results.recv()` waits for the worker, and the worker can wait for a prepare on the blocking pool. A busy pool or a long prepare holds the drain with no limit. `tests/tick_failure.rs` makes this state on purpose. Step 3 names only the file system. | `lib.rs:681, 1202-1216`; `tests/tick_failure.rs:46-52` | Name it in step 3 under "who can hold it", and say in E1 that this wait is not a send and has no limit. |
| 7 | missing row | Finding 5 of version 1 is only partly closed. Its correction asked the floor to say that the opener's blocking task can still run. In S5 the slow open holds a blocking thread after the `Stopping` reply. A test runtime waits for each blocking task when it drops, so the test hangs if it does not free the open. | `lib.rs:1101-1121`; tokio `runtime/blocking/pool.rs:314-337` | Add to S5, as in F2: "the test frees the open before its runtime drops". |
| 8 | wrong fact | "Ports that take no byte do not add up" is true only for the run, where all ports stopped at the same moment. A lost port is looked for again after 500 ms, and the fake port answers. So a port behind a long end can be found again and can stall again. | `end-times/report.md` cause 3; `dmx_usb_pro.rs:68` (`LOOK_EVERY`); `exp1-summary.txt` D4 (17 finishes found an open port) | Write: "in the run, 2 and 4 ports that stopped together ended in the same 0.3 s as one. Ports that stall at different times were not measured". |
| 9 | wrong fact | Two numbers are for the whole engine, not for one port. "Each DMX USB Pro: 54 ms (32 to 99)" is the end of an engine with one output. Its outputs took 31 / 38 / 44 ms. In F5, "the end of a healthy port takes 68 to 84 ms" is also the whole end after a failed tick. The port closed after 36 / 41 / 46 ms. | `exp1-summary.txt`: A `lanes_total`, A-fail `out1_closed` | Use the output numbers, or write "the end of an engine with one DMX USB Pro". |
| 10 | note | Three rows depend on load as written (risk R2). S2 needs a drain longer than the limit and no cut in the same run. S3 needs a cut of A and no cut of B in the same run. F6 runs the real process, which has the fixed 2.5 s. D3 itself says that a busy machine can exceed 2.5 s. | rows S2, S3, F6; D3 | For S2 and S3, the plan says how a long limit or pauses that the test controls keep them stable. For F6, the child sets its own limit, the same way as the in-process tests. |
| 11 | note | The FREED section says that the clocks of E1 and E3 "together take about 1 s". By D1 the 1 s of E1 starts again for each later send. So a client that reads for a time and then stops adds its reading time and then 1 s. | D1; option 1 of #589 | Write "one client that reads nothing from the `Stop` adds 1 s". |
| 12 | note | At `lib.rs:185` the thread of #590 drops one `Arc` of the `Api`. A connection that the race of #591 left keeps more of them, so the `Api` and its engine `Sender` live on until that client ends or the runtime drops. This does no harm: the drop of the `Sender` only gives back grab boxes. | `run.log`: `Arc<Api> count 4` after the give-up; `engine/src/front.rs:806-812` | Say it in option 1 of #590, so that a reviewer does not expect the front to be dropped there. |

Count: missing row 4, wrong fact 4, unclear 1, note 3.

## Question 1: code facts

I found 52 places that the floor names with a file and a line. All 52 are true at `a81a6c20`. The wrong claim of finding 3 is a sentence beside a true place (`lib.rs:473-489`).

## Question 2: the 17 findings of version 1

Findings 1 to 4 and 6 to 17 are closed as the table at the end of the floor says. Finding 5 is closed for the hand of A, but not for the opener's blocking task (finding 7 above). Finding 2 is closed, but its new sentence about ports that take no byte says more than the run showed (finding 8 above).

## Question 3: numbers

Each number of "Measured" agrees with `exp1-summary.txt`, `exp2-raw.log`, `590-run/rows.txt`, `590-run/q3.log` and `q3-first.log`. The 49 child processes are 25 in `q3.log` and 24 in `q3-first.log`. The 27 drop starts include the 2 torn lines. "A slow port adds up to about 1.5 s" agrees: case C ended in 833 / 1,353 / 1,416 ms, and the limit of `finish_route` is 1,546 ms. A finish that reaches the limit closes a lost port, so the drop after it takes 0 to 15 ms. The problems are findings 8, 9 and 11.

## Question 4: the run of option 1 of #591

The program copies the structure of `serve`. Its listener is axum with `with_graceful_shutdown` on a `watch` of the life. Its routes are `/health`, `/version` and `/api` with a `WebSocketUpgrade`. A state flag gives 503 in `/health` and `/api`. The race has three arms: the tick failed (biased first), axum ended, and "the life left `Running`, then 1 s". H is a raw TCP client. The runtime is `current_thread`, as in `main.rs:46`.

| Row | The floor expects | What the libraries did | Agrees |
|---|---|---|---|
| H1: H sent `G`. Stop | `serve` returns when the limit is over | the race gave up 1,002 ms after the `Stop`. A new connect was refused. H's connection task lived on. When H sent the rest of `/health`, it got 503 with `Connection: close`, and the server closed | yes |
| H2: H sent `G`. The tick fails | `serve` returns with no wait for H | the race gave up 0.1 ms after the failure. A new connect was refused. H later got 503 with `Connection: close` | yes |
| H2b: as H2, but only the flag moves, not the life (axum sees no signal) | (not a row) | the listener closed too: a new connect was refused. H got 503 with no `Connection: close` and the connection stayed open. A second request on it got 200 for `/version` | finding 4 |
| H3: no byte, or a whole `GET /version` and idle. Stop | `serve` returns with no wait | axum ended 0.2 ms and 0.1 ms after the `Stop` | yes |
| H4: H sent `G`. Stop. H closes after 300 ms | `serve` returns at once | axum ended 0.6 ms after H closed | yes |
| H5: `GET /version` with no end of the header. Stop. H sends the end after 300 ms | H gets its answer, the connection closes, `serve` returns | H got 200 with `Connection: close`, and the server closed. Axum ended 0.3 ms after H sent the end | yes |
| H6: half an upgrade request for `/api`. Stop. The limit passes. H sends the end | `serve` returned at the limit. H gets 503 or a closed connection, never a WebSocket | the race gave up after 1,001 ms. H got 503 with `Connection: close`, and the server closed | yes |
| H7: H sent `G`. Stop. The tick fails after 300 ms | `serve` returns `Err` at once | the race gave up 0.0 ms after the failure (302 ms after the `Stop`) | yes |
| The runtime drops with 10 tasks alive, among them 3 connections that the race left and one signal task that still waits | (option 1: the task ends when the runtime drops) | no panic. The drop took 0.2 ms. Each client then read an end of file. Each `Arc<Api>` count went back to 1 | yes |

The same program also models option 1 of #590 on a `current_thread` runtime whose one blocking thread is held, as in `tests/tick_failure.rs:25-29`. A thread of its own sends a `oneshot` when the device end is done, and the async caller waits with `tokio::time::timeout`. When the device end took 300 ms, the signal came after 304 ms. When the device end hung, the limit ended the wait after 2,510 ms. The runtime then dropped in 1.7 ms and did not wait for the hung thread.

## Questions 5 to 9 in short

- **#589, S5.** The Query replies wait behind the edit, because `Waiting::next` returns nothing while the first slot is `Working` (`lib.rs:601-613`). So no reply goes out before the `Stop`. A health reply or a subscription picture would not wait (`lib.rs:661-670, 704-716`), but A in S5 does not subscribe. The "Today" cells are right. The cell of S1 "the port never closes" was read in the code; the probe of #589 had no DMX port.
- **#589, S7.** The claim is right. The close frame with no payload is 2 bytes. It waits only when the last reply filled the kernel buffer to less than 2 free bytes. A test cannot make that state in a reliable way.
- **#589, other states.** A connection that waits in `api.hand()` waits only for the short lock of the front. A connection between the HTTP 101 answer and `talk` does not wait. Its upgrade closure holds the `connections` receiver, so `serve` sees it, and the 101 answer is small. The missing state is finding 6.
- **#590, callers.** Both callers are in `async fn serve`, so an `async` `failed_engine` works at `lib.rs:117` and at `lib.rs:185`. At `lib.rs:117` the keeper has not started yet, so no save waits.
- **#590, tests.** No test asserts a time that 2.5 s more breaks. `tests/process/tick_failure.rs` waits for the exit up to `HANG_GUARD` (60 s, `child.rs:18-27`). It checks the texts on stderr, not their order. `tests/tick_failure.rs` asserts only with `HANG_GUARD`. With D9 its held blocking thread no longer delays the end.
- **#590, F5 and F7.** F5 fails today, because at the return of `serve` the port is still open. It passes after the change if the test sets a limit that the load cannot reach. F7 is right about output 2. `StuckWrite` parks for all time in output 1. The drop of the engine joins output 1 first (`lane.rs:537-552`), so output 2 never gets its end.
- **Other holds (question 7).** These are the new paths: finding 1 (the report after a clean `Stop`) and finding 6 (a prepare in the drain). The rest is named in the floor: `keeper.await` (the file system), the drop of the engine at a clean `Stop` (follow-up 1) and the drop of the runtime (follow-up 2). The reader returns at once on `finished`. After a failed tick, `api.connections.closed()` waits until a poll of the reader moves the life (`lib.rs:392-396`, every `BEAT / 2`).
- **Docs (question 8).** Line 77 and lines 85 to 87 are right for #590. Lines 84 and 85 are right for #591. Lines 84 and 174 are right for #589, but line 171 is missing (finding 5). Line 79 ("observes the tick until its connections and show keeper finish") can stay, if "connections" means WebSocket connections.
- **DMX and load (question 9).** Each ticket has a DMX row: H1, S1 and F5. The check of H1 and S1 needs the change of finding 2. The rows that depend on load are in finding 10. The other rows can use a limit that the test sets: a long one when no cut is expected, and a short one when the test waits for the cut.

## What I did not check

| What | Why |
|---|---|
| A run of the engine, of its tests, or of a patched `serve` | the brief allowed one small program with the libraries only. The program has no engine, no keeper and no reader |
| The order in which the lanes drop at the drop of the tick result | read only. I took output 1 before output 2 from the array order and from finding 9 of version 1 |
| Whether a reply of `Query` is big enough that 1,000 of them fill the socket buffers in S5 | the size depends on the picture. The probe of #589 gave about 2.8 kB for each reply, so 1,000 replies are about 2.8 MB |
| A release build, Linux | the program ran in a debug build on macOS, at a load average of 52 to 56 |
| HTTP/2 | the engine enables only `http1` (`crates/engine-server/Cargo.toml:46`) |
