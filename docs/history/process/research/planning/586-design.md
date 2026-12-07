# Floor for #586: the sequence counters belong to the output, not to the device

Planner, 3 Dec 2026, version 2: the 7 findings of the Opus check are in (table at the end). Read on `origin/wip/546` at `e921ad1a`; line numbers are of that commit. Area F, after #547 (it changes `Discovery::open` for the CID of each output), before #548. `crates/outputs` and `docs/design/outputs-sacn.md`. The output thread keeps its rule: no lock, no allocation.

| Device of an output | Sequence of its first packet, today | Expected |
|---|---|---|
| the same device after a route change (`Reused`) | carries on | carries on |
| a new device of the same kind (`Retired`, a late probe) | 0 | carries on |
| a new device for a lane that lost its device (recovery, `Missing`) | 0 | carries on |
| a new device after the old stream got its terminated packets | 0 | the ETC receiver takes any value, because it forgets the stream. No clause of E1.31-2025 says that a receiver forgets the last sequence (checked 3 Dec): a sequence that counts on is correct for each receiver |

**Can it occur today? No.** sACN is not an output kind of the app: `OutputKind` has `Ddp` and `DmxUsbPro` only (`crates/engine-core/src/model/kinds.rs:12-22`), and only the opener of a test makes an sACN device. It becomes real with #211. It also needs a reuse probe that is 1 s late (`FREE_WITHIN`). My proposal for the label: `severity:low`.

## Facts

I read the first four rows myself. The others are from the research agent.

| Fact | Where |
|---|---|
| The counters are `sequences: [u8; UNIVERSES]` (128) in the device. A new device starts each at 0 | `crates/outputs/src/sacn.rs:261-281` |
| One place counts: `packet()`. Data and terminated packets use the same counter | `sacn.rs:339-341` |
| `Discovery::open` builds an sACN device with the CID of the engine. A multicast device gets a `Slot`: a handle to the place of its output in `Shared`. A unicast device gets none. No engine code calls it today; the tests of today use the public `sacn::open`, which has no `Discovery` | `sacn/discovery.rs:90-106, 120-147`; `a_device_that_ends_terminates.rs:41-50` |
| A receiver drops a packet whose number is 0 to 19 behind the last. After terminated packets it drops the source at once | `docs/design/outputs-sacn.md:64, 67` (from the ETC receiver) |
| A reused device keeps its counters, also for a universe that leaves and comes back | test `sacn_loopback.rs:148-169` |
| `Retired` is `(Open, not fresh)`: a restart whose probe did not come in 1 s. The new device is opened before T5 and sends nothing before `lane.rs:558`; the old device sent its last packet before that. No thread holds both devices | `front/opening.rs:73-100`; `lane.rs:510-561` |
| A lost socket is made again inside the device: the counters carry on. A device that unwound, or a lane with no device, gets a new device with no `terminate` of the old one | `udp.rs:378-386, 415`; `opening.rs:378-383`, `lane.rs:484` |
| `take` of the sACN device does not allocate and does not lock | `udp.rs:434-452`, test `crates/outputs/tests/no_alloc.rs:167-200` |
| No test has a receiver that keeps the last sequence. The plan of #547 adds one (its part 6) | `crates/outputs/tests/common/sacn.rs` |

## Options

| Option | How | Covers | Cost |
|---|---|---|---|
| **1 (recommended)**: the counters live in the place of the output | `discovery::Shared` holds the counters of each output (16 times 128 bytes, atomics) in a table of their own, not in `Slot`: a dropped `Slot` clears its place (#547 tests that), the counters stay. Each device that `Discovery::open` builds counts there with `fetch_add(1, Relaxed)`, multicast and unicast | `Retired` and recovery | one more table in `Shared`; `Streams` counts through a handle. A packet costs one atomic add |
| 2: the opener moves the counters at T8 | two new methods of `Device`, and a way from the opener to the device in the new worker | `Retired` only: recovery has no old device | the hot edge of `outputs`; the opener has no such way today |
| 3: the old device sends terminated packets at T8 (the mapping gives `Terminated`) | one line | `Retired` only | a receiver drops the source and finds it again. #546 part 2 chose no terminate here (`outputs-sacn.md:129`). What a light shows between the two is not in the standard |

Why option 1 is right: since #547 an output is one source (one CID). E1.31 counts for each source and universe, so the counters are state of the output.

Two devices of one output can count at the same time in one case: the engine stops while a `Retired` device is not freed yet. The free thread sends its terminated packets (`lane.rs:594`) while the thread of `Engine::drop` ends the new device. So the count is an atomic add: each number is used one time. The order on the wire can swap, and a receiver then drops a packet that is 1 behind. These are terminated packets only (row Q8).

| # | Decision | Why |
|---|---|---|
| D1 | The counters are for each place of the route (index 0 to 127), as today. A device of the same output with another first universe is another kind: the old stream ends with terminated packets first | else a universe takes the count of another one, which can be 0 to 19 behind. For #211: the first universe is part of the kind |
| D2 | When sACN becomes a kind (#211), the engine opens each sACN device through `Discovery::open` | a device from `sacn::open` has counters of its own |
| D3 | `docs/design/outputs-sacn.md` changes with the code: rows Sequence (`:121`), Sequence start (`:126`) and End (`:129`) | the doc says "one counter per universe" and "0" for a device |

## Rows and tests

| # | Row | Expected | Test |
|---|---|---|---|
| Q1 | two devices of one output, one after the other. The last sequence of the first is 0, 12, 19, 20, 255 | the first packet of the second has 1, 13, 20, 21, 0 | a table test in `sacn.rs`. Red today: 0 each time |
| Q2 | the same on the wire, last 12: a receiver that follows the rule of `outputs-sacn.md:64` | it discards 0 packets. Today: 13 | `sacn_loopback.rs`, with the receiver model of #547 |
| Q3 | two outputs | the counters of output 2 do not move when output 1 sends | the table test |
| Q4 | a unicast device | as Q1 | the table test: today a unicast device has no handle to `Shared` |
| Q5 | end to end: an sACN output, a route change with `engine.stall_reclamation(true)` (the probe is late: `Retired`) | the receiver model discards 0 packets | a scenario beside `a_device_that_ends_terminates.rs`. The opener of the test owns one `Discovery` and opens through it (as the plan of #547, part 6): with `sacn::open` the row stays red. It waits for the event with a hang guard; the 1 s of `FREE_WITHIN` is real time, as in the E1 rows of #583 |
| Q6 | a `Reused` device, and a device after terminated packets | as today | the tests of today stay green |
| Q7 | `take` with the counters in `Shared`, for a unicast device that a `Discovery` opened | no allocation, no lock | a new row in `crates/outputs/tests/no_alloc.rs`: the `Discovery` row of today runs only on a machine with a multicast route |
| Q8 | the engine stops while a `Retired` device is not freed: both devices send terminated packets | each sequence number is used one time (no repeat) | a unit test with two threads that count on one place |
| Q9 | a multicast device, then a unicast device, on one output number | carries on | the table test |

The unit tests of the adapter build a device with `sacn::open` and no `Discovery`. Such a device has counters of its own: the plan says how.

## Not checked

| | |
|---|---|
| The text of E1.31-2025, 6.7.2 | the doc has the rule from the ETC receiver. The plan quotes the clause |
| `cutover.rs:162-163` (the new worker holds until T8) | from the agent and the test at `lane.rs:1519-1555`. The plan reads it |
| A new engine process with the kept CID (a restart, or after a failed tick) | not covered: the counters start at 0. If the old process sent no terminated packets, a receiver can discard each packet whose sequence is 0 to 19 behind the last one that it saw (E1.31-2025, 6.7.2). No clause says when a receiver forgets that last one: the ETC receiver does after 2.5 s with no data |
| Two `Discovery` objects in one process | not covered: each has its own counters. Only tests do this |
| If a worker of the new lane can still send data while the free thread terminates a retired device | the check did not look. Row Q8 holds for each order |

Order in `sacn.rs` and `sacn/discovery.rs`: #547, then this, then #548 and #536.

## Findings of the Opus check (3 Dec, all in)

The verdict was "floor ok after changes". The numbers of Q1 and Q2 are right; the reasons against options 2 and 3 are true.

| # | Finding | Where it went |
|---|---|---|
| 1 | "One writer at a time" was false: at a stop of the engine a retired device and the new one both send terminated packets | the paragraph under the options, `fetch_add`, Q8 |
| 2 | No engine code opens through `Discovery::open` today, so Q5 with `sacn::open` stays red | the facts, Q5, D2 |
| 3 | The counters are for each place of the route, not for each universe | D1 |
| 4 | The design doc was not in the files | the head, D3 |
| 5 | The no-allocation test does not reach the new path on the CI | Q7 |
| 6 | Missing: multicast then unicast; a new process; two `Discovery` objects | Q9; "Not checked" |
| 7 | #547 tests that a dropped `Slot` clears its place; #536 changes `sacn.rs` too | option 1 (a table of its own); the order |
