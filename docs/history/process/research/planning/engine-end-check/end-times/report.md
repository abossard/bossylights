# Run for the floor `engine-end-design.md`: the end of the devices, and half a request in the engine

An Opus checker ran this on 3 Dec in its own clone at `a81a6c20` (debug build, macOS, pseudo terminals as fake ports). Load average (`uptime`): 79 at the start of experiment 1, 34 at its end, 37 to 38 during experiment 2. The clone is removed. The probe tests and the timing lines are in `probe.patch`. Raw numbers: `exp1-raw.log`, `exp1-summary.txt`, `exp2-raw.log`.

Two calculations of the first check of the floor are wrong, and the claim of #591 holds in the real engine.

## Experiment 1: the end of an engine with DMX USB Pro outputs

All measured, 10 runs each, minimum / median / maximum in ms. "end" is `drop(engine)`. "finish" is `finish_route` of one output. "drop" is the drop of one `DmxUsbPro`.

| Case | end | finish | drop | State before the end | Calculated before |
|---|---|---|---|---|---|
| A: 1 output, healthy | 32 / 54 / 99 | 16 / 19 / 22 | 15 / 18 / 22 | Running, frames go out | 50 to 60: true |
| B: 1 output, the port takes no byte for 1 s or more | 273 / 288 / 296 | 258 / 270 / 284 | 0 / 0 / 1 | Reconnecting, the port in a stall | 2,070: **false** (cause 1) |
| B300: as B, the end starts 300 ms after the reads stop | 232 / 239 / 242 | 228 | 0 / 0 / 2 | Running, first stall | |
| C: 1 output, the port takes 64 bytes each 50 ms | 833 / 1353 / 1416 | 802 / 1337 / 1394 | 0 / 0 / 15 | Running (9 of 10), frames go out slowly | not given |
| D2: 2 outputs as B | 277 / 283 / 321 | output 1 about 270, output 2 0 to 297 | 0 to 1 | all Reconnecting | 2 x 2,070: **false** (cause 2) |
| D4: 4 outputs as B | 277 / 288 / 306 | output 1 about 270, the others mostly 0 | 0 to 1 | all Reconnecting | 4 x 2,070: **false** |
| E: output 1 as B, output 2 healthy: when the port of output 2 closes | 306 / 315 / 506 | output 2: 15 to 22 | output 2: 12 to 23 | output 1 Reconnecting, output 2 Running | port 2 waits for all of output 1: true |
| F: as B, the test end reads again 300 ms after the end started | 276 / 287 / 366 | 262 / 279 / 344 | 0 / 0 / 18 | Reconnecting | the port was lost before 300 ms in 8 of 10 |
| A after a failed tick | 68 / 72 / 84 | 19 / 23 / 27 | 15 / 17 / 25 | Running | the join of the retry thread: 24 / 31 / 37 |
| B after a failed tick | 278 / 285 / 338 | 275 / 285 / 338 | 0 / 0 / 2 | Reconnecting | as B |

Causes (lines at `a81a6c20`, `crates/outputs/src/dmx_usb_pro.rs` unless named):

1. **A port that takes no byte is lost after 500 ms.** `write_all` and `next` turn a stall into `Lost` after `STALLED_FOR` (`:78`). `write` then calls `lose` (`:752-755`), which closes the port. After that, `finish_turn` has no port and returns at once (`:615-632`), and the drop has no port, so it drains nothing (`:1080-1085`). So B is the rest of the stall in progress (at most about 500 ms) and about 15 ms. The 2.07 s need a port that is open and full at the end. That state lasts at most 500 ms.
2. **N outputs do not take N times as long.** Each port thread counts its stall while the outputs before it end. In D4, 23 of 40 finishes found their port already lost.
3. **The time of B comes from the test.** The cycle is: a stall of 500 ms, lost, a wait of `LOOK_EVERY` (500 ms, `:68`), a new port, the answer of label 3, a stall again. The end always came about 230 ms into a stall. The worst case, about 515 ms for each output, was not measured.
4. **The longest end of one output is C, a slow port.** The finish writes the message in progress, then the queued one, then it drains (`:615-632`, `drain` `:844-857`). The median is 1,337 ms, under `FINISH_WITHIN` (about 1,546 ms, `:84`). The drain ended with a port that counts as lost, so the drop took 0 ms.
5. **The outputs end one after another on one thread** (`crates/engine/src/lane.rs:537-552`, from `crates/engine/src/lib.rs:359-373`). In E, port 2 closes only after all of output 1.
6. **The health has no state for a stall.** `Status` is `NotFound`, `Connecting`, `Running` or `Reconnecting` (`crates/engine-core/src/model/output.rs:71-81`). B shows Reconnecting. C and B300 show Running (frames are dropped, not failed).
7. **The close time of F is not the real one.** The 303 to 311 ms are the time when the test end read again and saw the closed port. The port thread closed it before.

## Experiment 2: half an HTTP request (the first step of #591)

All measured, 5 runs each. H is a raw TCP client. B is a WebSocket client. One DDP output sends frames.

| Case | B gets `Stopping` | B is closed (ms) | `serve` returns in 10 s | `serve` returns after H closes (ms) | A new connect | DDP frames while held | The show is saved before H closes |
|---|---|---|---|---|---|---|---|
| H sent `G`, then `Stop` | yes, 5 of 5 | 0.2 / 0.4 / 0.8 | **no, 5 of 5** | 0.35 / 0.58 / 1.43, `Ok` | refused | 0 (29 in 500 ms before) | yes |
| H sent `G`, then the tick fails | | 5.4 / 9.5 / 11.8 | **no, 5 of 5** | 0.28 / 0.37 / 0.69, `Err(TickFailed)` | refused | 0 | yes |
| H sent no byte, then `Stop` | yes | 0.2 / 0.2 / 0.3 | yes: 12 / 28 / 267 ms | | refused | 0 | yes |
| H sent a whole GET, then `Stop` | yes | 0.2 / 0.3 / 0.8 | yes: 12 / 15 / 25 ms | | refused | 0 | yes |

- **Why it holds:** at the signal, axum drops the listener, then waits for each connection task (axum 0.8.9 `serve/mod.rs:284-303`). Each task calls `graceful_shutdown` and waits (`:397-410`). A connection with part of a request does not end; an idle connection does.
- **Frames:** `Stop` calls `stop_outputs` first (`crates/engine-server/src/lib.rs:1341-1346`, `crates/engine/src/front.rs:1955-1960`), so no frame goes out while `serve` is held. The devices stay open until `serve` returns (read, not run).
- **Show file:** the keeper saves after each change (`crates/engine-server/src/show.rs:235, 258-268`), so the change is on disk before H closes. Only the last save waits for `serve` (`lib.rs:177`).
- **Failed tick:** `failed_engine` (`lib.rs:194-197`) starts only after `serve` returns, so the end of the outputs also waits for H (read, not run).

## Not checked

| What | Why |
|---|---|
| Experiment 1 with `stop_outputs` before the drop | it drops the engine directly. The server calls `stop_outputs` at a `Stop` first. One more run takes about 38 minutes, because each engine waits for the engine slot |
| 2 or more slow ports (case C) in one engine | not in the brief |
| A port that is found again and does not answer label 3 | it becomes `NotAPro` (`:548-552`), a shorter path. The fake port always answers. Read, not run |
| B at the start of a stall (about 515 ms for each output) | not measured |
| A DMX USB Pro in experiment 2 | DDP only |
| A release build, Linux | on Linux a pseudo terminal reports no bytes that it holds, so the drain is different (`:838-840`) |
