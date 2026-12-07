# Floor for #580: the device that the opener holds when the engine stops

Planner, 3 Dec 2026, version 2: the 7 findings of the Opus check are in (table at the end). Read on `origin/wip/546` at `e921ad1a` (#546 part 2); line numbers of `crates/engine/src/lane.rs` are of that commit. Area F, after #546 part 2 lands and before #535. All of it runs off the output thread and off the tick.

```mermaid
flowchart LR
  P1["P1: the old worker<br/>sends with the device"] --> P2["P2: returned<br/>(the old lane)"]
  P2 --> P3["P3: the hands of the opener<br/>finish_route, and terminate<br/>for another kind"]
  P3 --> P4["P4: retired (the old lane)<br/>Retired, Terminated"]
  P3 --> P5["P5: the queue of the new lane<br/>Reused"]
  P5 --> P6["P6: the new worker<br/>sends with the device"]
```

| Place | Who ends the device when the engine stops, today | Hole |
|---|---|---|
| P1, P6 | `stop` of that lane: the join gives the adapter, `adapter.end()` (`:586-588`) | none |
| P2 | `stop` of the old lane, after the join (`:595-604`) | none |
| **P3** | **nobody** | **#580, and the same for a reused device** |
| P4 | `stop` of the old lane, if it runs after the store (`:582, 594`) | the take is before the join, so a later store is lost |
| P5 | the new worker takes it at its last step (`run`, `:964-967`), then `stop` of the new lane | a device that comes after that last step is lost |

**The rule.** When the engine stops, each device that sent gets `finish_route` and `terminate` from the thread that holds it at that moment. No place is without an owner. While the engine sends, nothing changes.

**Can it occur today? Not with an effect.** The lost call is `terminate`. It does something only for sACN (and IDN), and neither is an output kind of the app: `OutputKind` has `Ddp` and `DmxUsbPro` only (`crates/engine-core/src/model/kinds.rs:12-22`), and their `terminate` does nothing (`crates/outputs/src/lib.rs:59-62`). It becomes real with #211. My proposal for the label: `severity:low`.

The order itself can occur at each `Stop`: the server answers `Stopping` and leaves the blocking job of a running output edit alone (`crates/engine-server/src/lib.rs:973-977, 1198-1200`). The life stops at `api.stopping()`, and `main` then drops the engine (`main.rs:94-101`). The job still holds the `Handoff` and can be in `finish_handoff`.

## The issue is one row of two

The check ran both rows in a throwaway unit test (a device that waits in `finish_route`, the life stops, both lanes are dropped, the gate opens):

| Kind | In P3 when both lanes stopped | `terminate` calls, measured |
|---|---|---|
| `Retired` (the issue) | the opener stores it in `retired` (`:542-546`) after `stop` took `retired` (`:582`) | 0 |
| `Reused` | the opener puts it in the queue of the new lane (`:539-540`) after the new worker ended. It is dropped with the queue, on the opener thread or the thread of `Engine::drop` | 0 |
| `Terminated` | the opener calls `terminate` in P3 (`:529-530`) | 1 (correct) |

## Facts

| Fact | Where |
|---|---|
| The opener leaves the wait loop only while the engine sends (`stopping()`), pops `returned` under the port lock, and frees the lock | `:509-525` |
| `finish_route` runs in P3 with no lock held. A device can wait there: this is the place where a test can hold the opener | `:527`, `Adapter::finish` `:416-422` |
| After the store the opener reads `stopping()` again and gives `None` | `:558-560` |
| `stop` sets the stop flag and wakes the worker, then takes the thread and `retired` under the port lock, frees the lock, joins. Only if the engine does not send, it ends `retired` and what is in `returned` | `:574-605` |
| A worker ends when it wakes and sees the stop flag or a life that does not send. A held new worker parks with no time limit. Only `stop` wakes it. At its last step it takes a device from its queue | `:932, 964-968`; `cutover.rs:163` |
| In the server the engine stops to send at `stop_outputs` (`front.rs:1955-1960`), before `Engine` is dropped. The drop joins the tick and drops the lanes on that thread | `crates/engine/src/lib.rs:359-372`; `life.rs:53-55` |
| The free thread can reclaim the old lane before the opener stores (the engine sends). Then a `Retired` device gets no `terminate`: the new device carries the stream. A device left in `returned` stays there: the opener can still reuse it | the comment at `:572-573`; `:589-593`; test `a_device_left_in_returned`, row `sends` |
| Two tests hold the rows of today: the store first, then the stop | `finish_handoff_terminates_only_a_new_kind` `:1400-1438`, `a_device_left_in_returned` `:1441-1474` |
| `Delivery::install` drops a device when the queue is full | `:621-626` |

## State rows

"Stop" is the stop of the engine: the life does not send, and `stop` ran for both lanes unless the row says more.

| # | Kind | Where the device is at the stop | Today | Expected |
|---|---|---|---|---|
| R1 | each | P1 | ended by the old `stop` | the same |
| R2 | each | P2 | ended by the old `stop` | the same |
| R3 | `Retired` | P3 | no `terminate` | 1 `terminate`, by the opener |
| R4 | `Reused` | P3. The new `stop` set its flag and the new worker ended before the device came | no `terminate` | 1 `terminate`, by the opener, or by the new `stop` if the device is in the queue |
| R5 | `Terminated` | P3 | 1 `terminate`, by the opener | the same; the opener then only drops it |
| R6 | `Retired`, `Terminated` | P4 | `terminate` by the old `stop`; for `Terminated` it is the second call and sends nothing (the test row gives 2) | the same |
| R7 | `Reused` | P5, the new worker still waits | the worker takes it at its last step; the new `stop` ends it | the same |
| R9 | `Reused` | P6 | ended by the new `stop` | the same |
| R10 | each | the engine sends; the free thread reclaimed the old lane before the store | `Retired`: no `terminate`. `Reused`: the new lane sends with it. A device in `returned` stays for the opener | the same. The fix adds no `terminate` and takes nothing here |
| R11 | each | P3, and the device unwinds in `finish_route` or `terminate` | nothing to end; the lanes work (`:1573`) | the same |
| R12 | `Reused` | the queue of the new lane is full at T8 | `install` drops the device | the plan says why the queue is empty at T8 (`front/opening.rs:197-199`), or it gives the row a test |

In R3 to R5, `finish_handoff` gives `None`, as today. Row R8 of version 1 (the new worker ends by itself) cannot occur: a held worker does not wake before its `stop`.

## Options

| Option | How | Covers |
|---|---|---|
| **1 (recommended)**: one lock orders the opener and `stop`, only when the engine does not send | Under the port lock of the lane that gets the device, the opener asks: did `stop` of that lane begin, and does the life not send? If both, it keeps the device, frees the lock, and ends it. `stop` takes what its lane holds under that lock after the join, only when the life does not send: `retired`, `returned`, and the queue (the worker gives its end of the queue back at the join, in `Finished`, at `Step::Stop` and `Step::Return`) | R3, R4 |
| 2: the fix of the check of #546 part 2 | The opener stores, then reads the life; if the engine stopped, it takes `retired` back and ends it. `stop` takes `retired` after the join | R3 only. A device in the queue cannot be taken back: a `Producer` cannot pop |

Conditions for the plan of option 1:

| # | Condition |
|---|---|
| C1 | The output thread and the tick take no lock and free nothing. The end of the queue goes back by the join as a value: a move |
| C2 | No lock is held across `finish_route` or `terminate`: decide under the lock, free it, then end the device |
| C3 | While the engine sends, each row is as today: R10, and the row `sends` of `a_device_left_in_returned` |
| C4 | Exactly one thread ends a `Retired` or a `Reused` device. A plant that makes both the opener and `stop` end it must turn a test red (a count of 2). `Terminated` keeps its 2 calls of today |

## Tests

A device of the test waits in `finish_route` at a gate and tells the test that it waits. So the order "stop first, then the store" is made with no sleep. The gate stops only the first call: `adapter.end()` calls `finish_route` again. The lesson of #572 holds here too: a test cannot see that a thread waits at a `Mutex`, so each row is a fixed order of calls.

| Rows | Test | Red first |
|---|---|---|
| R3, R4, R5 | a table in `mod tests` of `lane.rs`, beside `finish_handoff_terminates_only_a_new_kind`: the opener waits at the gate, the test stops the life and drops both lanes, opens the gate, joins the opener. It counts `terminate` and checks the `None` | R3 and R4: 0 for 1 (the check ran them) |
| R6, R7, R9, R10 | the two tests of today, as they are | green |
| C4 | the plant of C4, on `Retired` and `Reused` | |
| End to end, R4 | a scenario on `Engine::start_stepped`. The opener of the test wraps a real sACN device with the gate and gives it for the DDP kind, as `a_device_that_ends_terminates.rs:40-52, 156-178` does. A route change keeps the device (`Reused`); the engine is dropped while the opener waits; the gate opens. Expected on the wire: 3 terminated packets for each universe of the output (E1.31-2025, 6.2.6: options bit 6, `0x40`). Today: none | red |

## Expected answers from outside the code

| Answer | Source |
|---|---|
| a stream ends with 3 packets that have the Stream_Terminated bit | E1.31-2025, 6.2.6 (as #546) |
| without them a receiver treats the source as lost only after 2.5 s. What it shows in that time is not in the standard (checked against the PDF, 3 Dec) | E1.31-2025, 6.7.1 |
| the counts of `terminate` for each row | the rule above, by hand |

## Files and slices

One pull request, on. `crates/engine/src/lane.rs` (`finish_handoff`, `stop`, `Finished`, `mod tests`), a scenario file in `crates/engine-server/tests/scenarios/`, one doc sentence where `Device::terminate` says when it is called (`crates/outputs/src/lib.rs:61-70`) if the plan finds a case that it does not name. No new edge. `lane.rs` is a hot file: #546 part 2 first, then this, then #529 and #535.

## Not covered, and what I did not check

| | |
|---|---|
| A failed tick | `main` ends the process with exit 1 after `failed_engine` (`main.rs:96-99`, `engine-server/src/lib.rs:194-196`): maybe no device gets its `terminate`. Not in #580: a proposal for its own issue, latent until #211 |
| `Devices::receive` takes no device while the queue `old` is full (`:639`) | option 1 covers it: `stop` ends what is in the queue |
| `Control::install` drops a device when the lane is closed (`:455-461`) | by the doc of `terminate` this is a reopened device that sent nothing. I did not check each caller |
| The check did not look at | an output that is removed while a handoff waits; a recovery install before T8; if the runtime waits for the blocking job at its end; the queue of the free thread at `Engine::drop`; an unwind of the tick |

## Findings of the Opus check (3 Dec, all in)

The verdict was "floor ok after changes". Its throwaway test showed R3 and R4 red.

| # | Finding | Where it went |
|---|---|---|
| 1 | Option 1 as written broke R10 and a test of today: it would end a `Retired` device and take `returned` while the engine sends | option 1 and C3: only when the life does not send |
| 2 | R8 cannot occur: a held worker does not wake before its `stop` | R8 is gone, R4 has the order |
| 3 | "Each route change of an sACN output" was false: the app has no sACN kind | "Can it occur today?", the severity |
| 4 | The order can occur at each `Stop`, not only when a client closed | the same paragraph |
| 5 | C4 was against the 2 calls of `Terminated` | C4, R5 |
| 6 | Missing: a full queue at T8; a failed tick | R12; "Not covered" |
| 7 | Two facts were not exact: when a worker ends, and when the engine stops to send | the facts table |
