# Floor for #580: the device that the opener holds when the engine stops

Planner, 3 Dec 2026, version 1 (no Opus check yet). Read on `origin/wip/546` at `e921ad1a` (#546 part 2, not on `main` yet); line numbers of `crates/engine/src/lane.rs` are of that commit. Area F, after #546 part 2 lands and before #535. All of it runs off the output thread and off the tick.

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

**The rule.** When the engine stops, each device that sent gets `finish_route` and `terminate` from the thread that holds it at that moment. No place is without an owner. A device gets its closing frames one time; a second `terminate` sends nothing (`crates/outputs/src/lib.rs:61-70`).

## The issue is one row of three

The issue names a `Retired` device. A `Reused` device has the same hole, and it is the common case: each route change of an sACN output keeps its device.

| Kind | In P3 when both lanes stopped | Result today |
|---|---|---|
| `Retired` | the opener stores it in `retired` (`:542-546`) after `stop` took `retired` (`:582`) | dropped with the lane, no `terminate` (the issue) |
| `Reused` | the opener puts it in the queue of the new lane (`:539-540`) after the new worker ended | dropped with the queue, no `terminate`: the stream of the output never ends. A receiver holds the last look for 2.5 s (E1.31-2025, 6.7.1) |
| `Terminated` | the opener calls `terminate` in P3 (`:529-530`) | correct today |

## Facts

| Fact | Where |
|---|---|
| The opener leaves the wait loop only while the engine sends (`stopping()`), pops `returned` under the port lock, and frees the lock | `:509-525` |
| `finish_route` runs in P3 with no lock held. A device can wait there: this is the place where a test can hold the opener | `:527`, `Adapter::finish` `:416-422` |
| After the store the opener reads `stopping()` again and gives `None` | `:558-560` |
| `stop` sets the stop flag, takes the thread and `retired` under the port lock, frees the lock, joins. Only if the engine does not send, it ends `retired` and what is in `returned` | `:574-605` |
| The worker ends by itself when the engine does not send. At its last step it takes a device from its queue; a device that comes later stays in the queue | `:932, 964-967`; `Devices::receive` `:638-651` |
| The engine stops when `Engine` is dropped: the life moves, the tick is joined, the lanes are dropped on that thread | `crates/engine/src/lib.rs:359-372`; `life.rs:53-55` |
| The free thread can reclaim the old lane before the opener stores (the engine sends). Then a `Retired` device gets no `terminate`: the new device carries the stream | the comment at `:572-573`; `:591-593` |
| Two tests hold the rows of today: the store first, then the stop | `finish_handoff_terminates_only_a_new_kind` `:1400-1438`, `a_device_left_in_returned` `:1441-1474` |

**Can it occur in the app?** By my reading, yes, in a narrow window; I did not run it. An output edit runs on the blocking pool. When its client closes, the edit "finishes alone" (`docs/engine.md:172`). At a `Stop`, `serve` waits for the connections, not for that edit (`engine-server/src/lib.rs:180-188`), and `main` then drops the engine. The plan confirms this with one run or corrects it.

## State rows

"Stop" is the stop of the engine: the life does not send, and `stop` ran for both lanes unless the row says more.

| # | Kind | Where the device is at the stop | Today | Expected |
|---|---|---|---|---|
| R1 | each | P1 | ended by the old `stop` | the same |
| R2 | each | P2 | ended by the old `stop` | the same |
| R3 | `Retired` | P3 | no `terminate` | 1 `terminate`, by the opener |
| R4 | `Reused` | P3 | no `terminate` | 1 `terminate`, by the opener |
| R5 | `Terminated` | P3 | 1 `terminate`, by the opener | the same |
| R6 | `Retired`, `Terminated` | P4 | `terminate` by the old `stop`; for `Terminated` it is the second and sends nothing | the same |
| R7 | `Reused` | P5, the new worker still waits | the worker takes it at its last step; the new `stop` ends it | the same |
| R8 | `Reused` | P5. The new worker ended by itself before the device came. The new `stop` runs after that | no `terminate` | 1 `terminate`, by the new `stop` |
| R9 | `Reused` | P6 | ended by the new `stop` | the same |
| R10 | each | the engine sends; the free thread reclaimed the old lane before the store | `Retired`: no `terminate`. `Reused`: the new lane sends with it | the same. The fix must add no `terminate` here |
| R11 | each | P3, and the device unwinds in `finish_route` or `terminate` | nothing to end; the lanes work (`:1573`) | the same |

In R3 to R5, `finish_handoff` gives `None`, as today.

## Options

| Option | How | Covers |
|---|---|---|
| **1 (recommended)**: one lock orders the opener and `stop` | Under the port lock of the lane that gets the device, the opener asks if `stop` of that lane began. If yes, it keeps the device and ends it. `stop` takes all that its lane holds under that lock after the join: `retired`, `returned`, and the queue (the worker gives its end of the queue back at the join) | R3, R4, R8 |
| 2: the fix of the check of #546 part 2 | The opener stores, then reads the life; if the engine stopped, it takes `retired` back and ends it. `stop` takes `retired` after the join | R3 only. A device in the queue cannot be taken back |

Conditions for the plan of option 1:

| # | Condition |
|---|---|
| C1 | The output thread and the tick take no lock and free nothing. The end of the queue goes back by the join as a value |
| C2 | No lock is held across `finish_route` or `terminate`: a slow device must not hold `stop` |
| C3 | Row R10 stays: a `stop` while the engine sends ends no retired device |
| C4 | Exactly one thread ends a device. A plant that makes both the opener and `stop` end it must turn a test red (a count of 2) |

## Tests

A device of the test waits in `finish_route` at a gate and tells the test that it waits. So the order "stop first, then the store" is made with no sleep. The lesson of #572 holds here too: a test cannot see that a thread waits at a `Mutex`, so each row is a fixed order of calls.

| Rows | Test | Red first |
|---|---|---|
| R3, R4, R5 | a table in `mod tests` of `lane.rs`, beside `finish_handoff_terminates_only_a_new_kind`: the opener waits at the gate, the test stops the engine and drops both lanes, opens the gate, joins the opener. It counts `terminate` and checks the `None` | R3 and R4: 0 for 1 |
| R8 | the same table: the life stops, the test waits until the new worker ended (`JoinHandle::is_finished`, a hang guard), opens the gate, then drops the new lane | 0 for 1 |
| R6, R7, R9, R10 | the two tests of today, as they are | green |
| C4 | the plant of C4 | |
| End to end, R4 | a scenario with a real sACN output and a loopback receiver. The opener of the test wraps the device with the gate. A route change keeps the device (`Reused`); the engine is dropped while the opener waits; the gate opens. Expected on the wire: 3 terminated packets for each universe of the output (E1.31-2025, 6.2.6: options bit 6, `0x40`). Today: none | red |

## Expected answers from outside the code

| Answer | Source |
|---|---|
| a stream ends with 3 packets that have the Stream_Terminated bit | E1.31-2025, 6.2.6 (as #546) |
| without them a receiver holds the last look for 2.5 s | E1.31-2025, 6.7.1 |
| the counts of `terminate` for each row | the rule above, by hand |

## Files and slices

One pull request, on. `crates/engine/src/lane.rs` (`finish_handoff`, `stop`, `Finished`, `mod tests`), a scenario file in `crates/engine-server/tests/scenarios/`, one doc sentence where `Device::terminate` says when it is called (`crates/outputs/src/lib.rs:61-70`) if the plan finds a case that it does not name. No new edge. `lane.rs` is a hot file: #546 part 2 first, then this, then #529 and #535.

## Risks and what I did not check

| | |
|---|---|
| I ran nothing | each "today" of R3, R4 and R8 is from the source. The plan shows each red first |
| `Devices::receive` takes no device while the queue `old` is full (`:639`) | a device can stay in P5 at the last step. Option 1 covers it (`stop` ends what is in the queue); the plan gives it a row or says why it cannot occur |
| `Control::install` drops a device when the lane is closed (`:455-461`) | by the doc of `terminate` this is a reopened device that sent nothing. I did not check each caller |
| The severity | the issue has none. My proposal: low. A receiver holds the last look 2.5 s after a stop that crosses a reroute |
