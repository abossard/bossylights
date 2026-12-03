# Floor for #536: an sACN universe whose data does not change sends 4 packets, then one each 800 ms

Planner, twenty-fifth session, 3 Dec. **Version 2, after its Opus check** (floor ok after 14 findings, all in; report outside the repo: `/private/tmp/claude-501/s/061681548311/scratchpad/536-floor-check.md`). The check read each clause, each ETC line and each code line, and calculated the scene again: no difference. Code lines are at `5b643893`; #546 part 2, #547, #586 and #548 change `crates/outputs/src/sacn.rs` or its tests first, so the plan reads the lines again. Area F, after #548. `severity:low`: sACN is no output kind of the app today (`crates/engine-core/src/model/kinds.rs:12-22`, #211). Decision D128: no text of the standard in the repo, only clause numbers and our own words.

```mermaid
stateDiagram-v2
  [*] --> Silent
  Silent --> Fresh: in the frame
  Fresh --> Fresh: the data differs,<br/>or the frame before was not steady
  Fresh --> Quiet: 3 more packets with<br/>the same data went out
  Quiet --> Fresh: the data differs,<br/>or the frame before was not steady
  Quiet --> Quiet: the same data.<br/>A packet only each 800 ms
  Fresh --> Closing: not in the frame
  Quiet --> Closing: not in the frame
  Closing --> Fresh: in the frame
  Closing --> Silent: 3 terminated packets
```

`Fresh` and `Quiet` are the two halves of the place `Sent` of today: `Sent { repeats }` with `repeats` from 3 to 0. `Quiet` is `repeats == 0`.

## What the standard requires, and what ETC does

| Point | In our words | Source |
|---|---|---|
| The rule | data with the null start code goes out only when it changes. Before the repeats stop, the source sends 3 packets with the same values. After that, one packet each 800 to 1,000 ms. It must (shall) | E1.31-2025, 6.6.2 |
| The packet each 800 to 1,000 ms | it has the same content as the last packet. Only the sequence counts on | 6.6.2, 6.2.5 |
| Which packets are the 3 | not clear: the text does not say if the packet of the change is one of the 3 | 6.6.2 |
| A receiver | it loses the source after 2.5 s with no packet | 6.7.1, Appendix A |
| ETC: the count | 4 packets after a change (the change and 3 repeats), for each universe | `src/sacn/source_state.c:44, 429-438` at `92cfafcc` |
| ETC: the interval | 800 ms as the default. The timer starts again at each packet that goes out | `include/sacn/source.h:70`, `source_state.c:440` |
| ETC: what starts the count again | new levels, a new name, a new priority, the preview flag, a reset of the network | `source_state.c:744, 921, 1018, 1079, 1093` |
| ETC: a failed send | it counts as a packet | `source_state.c:434-438` |

ETC does not compare bytes: its user calls an update only when the levels change. Our output thread gives each frame to the device, also when no byte changed (the scenario of #546 part 2 gets 6 packets for 6 frames of a blackout), so the adapter compares.

## Decisions

| # | Decision | Why |
|---|---|---|
| D1 | 4 packets with the same data: the packet of the change and 3 repeats | it obeys each reading of 6.6.2, and ETC does it. The issue says "3 packets": the test table says 4, with this reason |
| D2 | The interval is 800 ms: a quiet universe sends in the first frame that comes 800 ms or more after its last data packet | the low end of the window gives a late frame room. An sACN output has 30 or 44 frames in a second (`sacn.rs:285-291`). The gap is 800 to 823 ms at 44 and 800 to 833 ms at 30; a frame can be 167 ms late and the gap is still below 1,000 ms |
| D3 | The time comes from a clock that the adapter reads one time in each `take`. `open` gives the real clock, a test gives its own | the adapter gets only bytes (`Device::take`, `crates/outputs/src/lib.rs:68`) and the rate of an sACN output can be set (`docs/design/theory.md:80-84`), so a count of frames cannot give 800 ms. The same decision as D6 of `551-design.md`: the ticket that merges second uses the clock type of the first |
| D4 | The adapter compares the slots and the slot count of each universe with the last data packet of that universe. Each universe is quiet on its own | a route that gets shorter inside its last universe is a change. A fade in universe 1 does not send universe 2 |
| D5 | `steady` is one value of the device: the frame before went out whole (`Event::Sent`), and the output was `Health::Running` after it. A universe is quiet only in a steady frame. In each other frame a universe that is `Sent` sends data, and its 3 repeats start again. `steady` is read only for a place `Sent`: it changes nothing for `Silent` and `Closing` | a packet that the link dropped did not reach the receiver. And the proof of a device that refused counts frames (`CLEAN`, `udp.rs:46`): 30 frames with no packet prove nothing. We differ from ETC here (it counts a failed send) |
| D6 | The state belongs to the device. A new device of the same output sends as after a change | safe: more packets, never fewer. The counters of #586 are another matter |
| D7 | A frame with no packet is `Accepted`, when the output is `Running` | the receiver has these bytes since the last packet. A press that changes a byte has its packet in that frame; a press that changes no byte needs none. The word table of `delay-report-design.md` (D5 and D6 there) says "at least one packet went out" for `Accepted`: it has the new clause now. #529, #539 and #536 use that one table; the ticket that merges later reads it again |
| D8 | No change: terminated packets (#546), the discovery list (a quiet universe is still listed: its place stays `Sent`), the sequence (each packet that is built takes the next number) | the standard permits each as it is |

## Rows of one universe

The inputs of a frame for one universe: is it in the frame; `same` (the slots and their count are those of its last data packet); `steady` (D5); `since` (the time from its last data packet to this frame).

| # | Place | In the frame | steady | same | since | Next place | Sends |
|---|---|---|---|---|---|---|---|
| U1 | Silent | yes | any | any | any | Sent {3} | data |
| U2 | Sent {any} | yes | any | no | any | Sent {3} | data |
| U3 | Sent {n}, n from 3 to 1 | yes | yes | yes | any | Sent {n - 1} | data |
| U4 | Sent {0} | yes | yes | yes | less than 800 ms | Sent {0} | nothing |
| U5 | Sent {0} | yes | yes | yes | 800 ms or more | Sent {0} | data, the same bytes, the next sequence |
| U6 | Sent {any} | yes | no | yes | any | Sent {3} | data |
| U7 | Closing {any} | yes | any | any | any | Sent {3} | data |
| U8 | Sent {any} | no | any | any | any | Closing {2} | terminated, as today |
| U9 | Sent {any} | (stop) | any | any | any | Closing {3} | nothing, as today |
| U10 | Silent, Closing | no, or stop | any | any | any | as today | as today |

U1: a universe that closed and is `Silent` again has an old last packet in the store. It does not count: the first frame sends data.

Red on `main` before the correction: U4 (a packet goes out in each frame). U3, U5, U6 send data today too, so they are green before and they guard. A press is row U2: its packet is in the frame that has the change, in each place.

The compare is its own table, because the rows above take `same` as an input:

| # | Last data packet of the universe | This frame | same |
|---|---|---|---|
| C1 | 512 slots A | 512 slots A | yes |
| C2 | 512 slots A | 512 slots, only the last byte differs | no |
| C3 | 3 slots `a b c` | 2 slots `a b` | no |
| C4 | 2 slots `a b` | 3 slots `a b 0` | no |

## Scene, by hand

A route of 1,024 channels: universe 1 and universe 2. The test owns the clock and steps it by 25 ms. A and B are two sets of 512 values for universe 1; C and D are two sets for universe 2. Each send goes out, but the one at 4,025.

| Time (ms) | Universe 1 | Row | Sends, sequence | Universe 2 | Row | Sends, sequence |
|---|---|---|---|---|---|---|
| 0 | A | U1 | data, 0 | C | U1 | data, 0 |
| 25, 50, 75 | A | U3 | data, 1, 2, 3 | C | U3 | data, 1, 2, 3 |
| 100 to 850 | A | U4 | nothing | C | U4 | nothing |
| 874 (one step of 24 ms) | A | U4: 799 ms since 75 | nothing | C | U4 | nothing |
| 875 (one step of 1 ms) | A | U5: 800 ms since 75 | data, 4 | C | U5 | data, 4 |
| 900 to 1,650 | A | U4 | nothing | C | U4 | nothing |
| 1,675 | A | U5 | data, 5 | C | U5 | data, 5 |
| 1,700 | B | U2 | data, 6 | C | U4 | nothing |
| 1,725, 1,750, 1,775 | B | U3 | data, 7, 8, 9 | C | U4 | nothing |
| 1,800 | A | U2: back to A is a change | data, 10 | C | U4 | nothing |
| 1,825, 1,850, 1,875 | A | U3 | data, 11, 12, 13 | C | U4 | nothing |
| no frame from 1,900 to 3,975: a stall of the output thread | | | | | | |
| 4,000 | A | U5: 2,125 ms since 1,875 | data, 14 | C | U5: 2,325 ms since 1,675 | data, 6 |
| 4,025 | A | U4 | nothing | D | U2 | data, 7: the link is busy, the packet does not go out. The frame is `Dropped` |
| 4,050 | A | U6: the frame before was not steady | data, 15 | D | U6 | data, 8 |
| 4,075, 4,100, 4,125 | A | U3 | data, 16, 17, 18 | D | U3 | data, 9, 10, 11 |
| 4,150 | A | U4 | nothing | D | U4 | nothing |

The receiver of universe 2 sees the sequence go from 6 to 8: a packet that is built takes its number also when the link drops it (`sacn.rs:338-341`), as today.

## Rows of the output

| # | Scene | Expected | Today |
|---|---|---|---|
| H1 | one address, no receiver: sends are refused | each frame tries to send data for each universe and stops at the first refused packet. The outcome is `Failed` | same |
| H2 | H1, then the receiver comes | data in each of the 30 clean frames. The outcome is `Accepted` at frame 30. Frames 31, 32, 33 send data, frame 34 is quiet | data in each frame for all time |
| H3 | a new socket comes | no row of its own: a new socket comes only in `Reopening` (`udp.rs:135-152, 378-386`), where no frame is steady. Then H2 | same packets |
| H4 | the output is quiet and a `terminate` comes | 3 rounds of terminated packets, one for each universe of the last frame, as today. The frame before the `terminate` does not matter | same |
| H5 | 2 universes, only universe 1 fades | universe 1 sends in each frame; universe 2 sends 4 packets, then one each 800 ms | both in each frame |
| H6 | the route grows from 512 to 1,024 channels while universe 1 is quiet | universe 2 sends 4 packets (U1, U3). Universe 1 stays quiet | both in each frame |
| H7 | a route of 1,027 channels is quiet; then the route has 1,026 channels with the same bytes | universe 3 (3 slots, then 2) sends 4 packets (C3). Universes 1 and 2 stay quiet | all in each frame |

## Options for the structure

| | 1 (recommended) | 2 | 3 |
|---|---|---|---|
| Where | the transition function `next` of `sacn.rs` gets the new inputs. `Protocol::frame` gets the stream and `steady`, not only a length. `Udp` keeps `steady` from one `take` to the next | `Udp` holds the last stream and the clock, for each protocol | the engine gives a time and a "changed" flag to `Device::take` |
| Good | one transition function, one table test, no second way into the places. DDP, Art-Net and IDN ignore the new inputs | no change of the trait | the adapter needs no store |
| Cost | the trait `Protocol` changes (in the crate only): 5 implementations (`ddp.rs:60`, `artnet.rs:113`, `idn.rs:370`, `sacn.rs:294`, the test protocol `Numbered` at `udp.rs:668`) and the calls of `frame` in the unit tests (`ddp.rs:136`, `artnet.rs:263`, `idn.rs:656, 796`, `sacn.rs:486, 615, 671, 715, 722, 736`) | DDP and Art-Net get a rule that is not theirs | a change of the module edge for each adapter and the real-time core |

The store of option 1: the last data of each universe, `ROUTE_MOST` bytes (65,536), and one time for each of the 128 universes, made at open. A frame allocates nothing. No new crate, no new edge in `scripts/layers.mjs`: the clock is `std::time` (`crates/outputs/clippy.toml` does not forbid it). The plants of `proof/plants/` are not near a `frame` line (`ddp.patch` changes `packet`): `npm test` confirms it.

## Expected answers from outside the code

| Answer | Source |
|---|---|
| 3 packets with the same values, then one each 800 to 1,000 ms | E1.31-2025, 6.6.2 |
| 4 packets in total, 800 ms, for each universe, the timer starts again at each packet | the ETC source at `92cfafcc` (lines above) |
| the times and sequences of the scene, the rows C1 to C4 | the hand tables above |
| the bytes of a data packet | no change (`docs/design/outputs-sacn.md`, checked against Table 4-1 for #547) |
| a real receiver | one capture of a look that is held for 5 s, as the plan of #547 does for the lists |

## Tests

| Test | Rows | Where |
|---|---|---|
| the table of `next`: each place with each input | U1 to U10 | `sacn.rs`, the test `every_state_and_event_of_a_universe` grows |
| the table of the compare | C1 to C4 | `sacn.rs` |
| the scene on the clock of the test, through `take`, with a link of the test | the scene, H2, H4 to H7 | `sacn.rs` or `crates/outputs/tests/` |
| the end-to-end test: an engine holds a look, then a press | the 4 packets of the look have the sequences 0 to 3. The packet of the press has the new value and comes in the frame of the press. Between them come not more packets than the time that passed, divided by 800 ms | beside the scenario of #546 part 2, with its opener (`sacn_device`, a real sACN device to a socket of the test) and `Engine::start_stepped`. The device has the real clock there, so the test asserts only a low limit: load makes a gap longer, never shorter |

Plants that the tests must kill: `>=` becomes `>` at 800 ms (the rows 874 and 875); 3 repeats become 2 or 4; the compare ignores the slot count (C3, C4, H7); the time counts from the change and not from the last packet (875 becomes 800); a universe is quiet after a frame that was not steady (4,050); a quiet universe during `Proving` (H2); a universe that enters the route stays silent (H6).

## Files

| File | Change |
|---|---|
| `crates/outputs/src/sacn.rs` | `Place::Sent` gets `repeats`; `next` gets the inputs; the store and the clock; the tests; the module doc (lines 1-3 say "one data packet per universe") |
| `crates/outputs/src/udp.rs` | `Protocol::frame` gets the stream and `steady`; `Udp` keeps `steady`; the test protocol `Numbered` |
| `crates/outputs/src/ddp.rs`, `artnet.rs`, `idn.rs` | the new parameters of `frame`, and the calls in their unit tests |
| `crates/outputs/tests/sacn_loopback.rs` | 2 tests break: `each_universe_runs_its_sequence_0_to_255_and_round` (lines 130-145: 300 frames of the same data) and `a_shorter_route_terminates_the_universes_it_leaves` (lines 172-195, the row of line 181). Each gets a frame that changes, or the count of 4. `multicast_sends_each_universe_to_its_own_group` (lines 303-361) passes but gets only 4 packets and then one each 800 ms inside its 30 s guard: it sends a frame that changes |
| `crates/outputs/tests/no_alloc.rs` | the sACN rows (lines 58-77, 205-211) send the same frame 200 times: after #536 they measure 4 sends. They change one byte in each frame, and one row runs longer than 800 ms so that U5 is measured |
| `crates/engine-server/tests/scenarios/reroute/a_device_that_ends_terminates.rs` (comes with #546 part 2) | lines 180-189 expect universe 1 with the sequences 2 to 5 in a blackout: the packets 4 and 5 do not come after #536. The frames change, or the expected list ends at 3 |
| the CID scenario of #547 (planned, `plans/547.md:74-80`) | 2 × 20 frames of the same counting frame, with a packet in each. If its frame changes in each step (slot `n` = `(n + k) % 251`), #536 does not break it. `dev-tools` knows |
| `docs/design/outputs-sacn.md` | the row "Rate" (line 122): the rule with its clause, D1 and D2. The row "Unchanged data: keep sending" with its question mark (line 66) and the row "Data packet: one per universe of the route, every frame" (line 117). The state table of a universe. One sentence of the row "Reroute" (line 128): the 2.5 s are correct (6.7.1), but no clause says what a receiver shows in that time |
| read, no change | `crates/outputs/tests/sacn_discovery.rs` (it reads lists, not data), `crates/outputs/tests/counting/mod.rs` (it reads no packet), `crates/outputs/tests/common/sacn.rs` |

One part, one pull request.

## Risks

| # | Risk | What the plan does |
|---|---|---|
| R1 | A test of today waits for the next packet of data that does not change, and now waits 800 ms or fails | the Files table has each one that the check found. The plan looks again after #546 part 2, #547, #586 and #548 are on `main` |
| R2 | The proof of a device that refused gets weaker | D5 and H2. One thing changes: a receiver at one address that goes away is found up to 800 ms later, because the host reports a refusal at the next send. The frames in between are `Accepted`. `a_receiver_that_is_not_there_fails_the_output` (`sacn_loopback.rs:364-379`) still passes inside its 10 s guard |
| R3 | A receiver that is not a good one drops a source that sends one packet each 800 ms | the standard requires this rate, and its time limit is 2.5 s. No switch for the user in this ticket |
| R4 | The compare of up to 65,536 bytes in each frame on the output thread | the plan measures it one time (a bench or a timed test) and writes the number down |
| R5 | #551 adds a clock to `dmx_usb_pro.rs` in the same crate | D3: one clock type for both |

## Not checked

| What | Why |
|---|---|
| Each code line of this floor after #546 part 2, #547, #586, #548 | they are not on `main` |
| The results of the Files table by a run | the check read the tests and ran none |
| If Linux and macOS drop the datagram of a send that returns a stored refusal | not read |
| If Art-Net has such a rule for data that does not change | not read: a question for the plan of #545 |
| A real receiver with the 800 ms rate | no sACN receiver on the rig of the owner today |
