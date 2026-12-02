# Phase 0, round 2: the answers (#519)

Round 2 had one breaker: GPT 6.2 Astra, on commit `56fe2615`. It said BROKEN, with 30 breaks. This page has one answer for each break. The corrected pages are [contract.md](../contract.md) and [sources.md](../sources.md).

| | Breaks |
|---|---|
| All | 30 |
| Corrected: the page changed | 28 |
| Corrected, one part refuted | 1 (B09) |
| Corrected, one part moved to Phase 1 | 1 (B14) |
| Refuted | 0 |

Report: `crew/reports/519-p0-r2-astra.md`. The breaker read the page before rule K7 changed. Its note "Q7 remains open" has its answer in K7 (answers of the lead to Q7 and Q8, 2 Dec).

## What changed most

| Change | From | To | Breaks |
|---|---|---|---|
| The work of a wake, C | 1,000 µs in each budget | a letter in each bound. The table with 1,000 µs is a worked example | B07 |
| A switch of the device of an output | not in the bound | new term H(o) | B06 |
| The check with outside stamps, P3 | two bounds | upper checks where one event causes the other. The lower check is an observation | B17, B18 |
| The trace, P4 | times | times, the message that came in, the bytes that changed, `NotCalled` | B19, B20, B21 |
| Keep or beat, M5 | histograms of two engines with two different edges | samples of both engines between the same two edges, for the API | B22, B23 |
| Packets of one frame, n(o) | one for each universe | Art-Net: one for each node that lists the universe. sACN: none when nothing changed | B01, B02 |

## The answers

| Break | Verdict | Answer | Where |
|---|---|---|---|
| B01 | Corrected | True: the adapter sends the ArtDmx to each node that lists the universe, and nothing when no node lists it (`outputs/src/artnet/discovery.rs:349-373`). n(o) counts each `send`. An outcome "nobody listens" is not "sent" | table of n(o) |
| B02 | Corrected | E1.31-2025, 6.6.2: a universe with no change sends 3 packets, then one each 800 to 1,000 ms. So a frame can have no packet. The handoff is the return of `take`. The trace has the number of packets that the adapter sent for the frame, and M3 checks the capture against that number | table of n(o), P4, M3 |
| B03 | Corrected | M3 and Phase 4 now have the packets that no frame carries: the 3 packets at the end of an sACN stream, the packets of unchanged data, discovery | M3, Phase 4 condition 6 |
| B04 | Corrected | `AdapterFrame` is the larger of 1,000,000 / r and W(b, m), as in the code (`dmx_usb_pro.rs:135-144`). New row (127, 127, 40): 65,731 µs. The stay time of K7 uses the same value | DMX table, K7 |
| B05 | Corrected | True: a write that is not finished holds the next message for up to 500 ms before the link is lost (`dmx_usb_pro.rs:78, 867-889`). The row says so. The port thread measures the wait: nothing computes it from the time of the frame before | row "Wait in the queue", "Limits of this table" |
| B06 | Corrected | True: while an output switches, the new adapter holds the frame until the old device finished (`docs/design/output-cutover.md`, rows Switched and T8). New term H(o) in the bound, with its limit and its trace entry | bound, table of terms |
| B07 | Corrected | C and Q stay letters in each bound and each budget. The parts with a number are P + S + G: 23,928 µs at 44 a second. The table with C = 1,000 µs is named a worked example, not a bound | table of terms, "The 16 paths" |
| B08 | Corrected | K4 counts the commands of the queues and the due bundles of the store together. M2 has the largest wake that the rules permit: 256 commands, a full store that is due, a swap, 16 routes of 65,536 bytes, the snapshot, a full trace | K4, M2 |
| B09 | Corrected, one part refuted | The page said "one cutoff" for two queues. That was false: the tick counts them in turn. N7 now says that each queue has its own cutoff, what can happen between them, and that the tick applies the items in the order of their time stamps. The model check of Phase 3 has this case. Refuted: one order of publication for all queues. It needs one shared place where each producer writes. Then, when the system stops a producer in the middle of its write, that producer holds each later item of each other input: a beat thread can hold a press. Two queues hold only their own items. N2 forbids the first | N7, Phase 3 condition 3 |
| B10 | Corrected | The limit of the time ahead was mine, not the owner's. It is gone: only a full store refuses a bundle. New: a held bundle is lost when the engine stops | N8 |
| B11 | Corrected | One wake applies its bundles and commands in the order of their effective times: the tag for a held bundle, t2 for each other. Equal times: the order of arrival. In the scenario the result is 20 | N5 |
| B12 | Corrected | t1 of OSC is the receive stamp on the monotonic clock of macOS (`SO_TIMESTAMP_MONOTONIC`, `sys/socket.h:139`). The wall clock is read apart, only for a time tag | input table, `sources.md` |
| B13 | Corrected | True: `tempo-feeds.md` 5b, step 7. A beat that moves the grid forward starts the waiting looks in the frame that applies it, with the bound E(o). Only a beat that would move the grid back is stale, and it is counted apart | the paragraph after the N rules |
| B14 | Corrected, one part moved to Phase 1 | The adapter passes each field of the beat message (`change`, `pos`, `bpm`, `strength`), and the trace has them. What the Clock does with `pos` and `change` for a start on a bar is a rule of the language, not a delay: Phase 1 | N7 |
| B15 | Corrected | The law was false as written. Now: a swap to C that replaces B before use gives the same state as a swap to B and then to C at one cutoff, with no step of the state between. Two swaps in two wakes are checked against the interpreter that runs them in turn | Phase 1 condition 3 |
| B16 | Corrected | True: a hold keeps a place for its release (`front.rs:927-955`). K4 now says that a release that the engine owes is never refused, for Blackout and for a release that K7 holds | K4 |
| B17 | Corrected | True: `take` can return after the last packet arrived. P3 now uses the arrival of the first packet as the witness for the start of `take`, and the moment when a client sees the outcome as the witness for t4 | P3 |
| B18 | Corrected | True: the time of a probe is not a bound for the time of a data packet. The lower check is an observation with its width, and it decides nothing. The proof that a report is exact is P7, on a stepped clock | P3, M4 |
| B19 | Corrected | No clock value is the time when a command is in the queue. The trace has the clock value before the queue and the frame that took the command. The page no longer speaks of "two values of t2" | the paragraph after the input table, P4 |
| B20 | Corrected | #503, part 2, asks for "each frame sent to each output (time, universe, the bytes that changed) and each MIDI message in". P4 has both now, and their cost is in the cost bound | P4 |
| B21 | Corrected | A frame that the tick cannot hand has the outcome `NotCalled`, with the time of that decision and no time of `take` | P4 |
| B22 | Corrected | M5 compares the two engines only for the API, between the same two edges: the clock value of the press and the start of `take`. MIDI, OSC and OS2L have no old engine: their times are reported, not compared | M5 |
| B23 | Corrected | True: the old histogram ends at 50 ms (`engine-core/src/lib.rs:1016`). M5 uses the samples of both engines, written to a file | M5 |
| B24 | Corrected | Phase 4 compares the state that the API shows at each wake: for each channel its value and who holds it | Phase 4 condition 2 |
| B25 | Corrected | The engine measures elapsed time, and computes the work. It does not measure the interruption apart. The page says so in "Three kinds of time" and in the report of C | "Three kinds of time", report table |
| B26 | Corrected | K6 and M6 say "no allocation and no free", also in the wake that ends the last use of an old program. The test of today counts frees already (`engine/tests/no_alloc.rs:10-25`) | K6, M6 |
| B27 | Corrected | 22.7 ms and 44 a second are typical values of table 6. The shortest packet of 513 slots is 22,233 µs | `sources.md`, row of the DMX gateway |
| B28 | Corrected | The capture gives the number of events, the time between packets and the events in one packet. It does not give the rate of the controller | "What makes a not known part known" |
| B29 | Corrected | The row states the condition on the clock of whole milliseconds. Between 15 and 16 ms the result depends on the phase | "Times behind a UDP output" |
| B30 | Corrected | The two conditions now say "each breaker that #519 names" | Phase 1 and Phase 2, condition 5 |

## Findings in the engine of today

No fix in this track. Each is one line to the lead.

| # | Finding | Where | From |
|---|---|---|---|
| 10 | An Art-Net output with no node for a universe sends nothing and reports the frame as accepted | `outputs/src/artnet/discovery.rs:349-373` | B01 |
| 11 | The check `delay_agreement` reads the receive stamp on the wall clock. A step of the wall clock makes the age of a datagram 0 | `engine-server/examples/delay_agreement.rs:499-535` | B12. I did not open these lines |
| 12 | The histogram of press to light ends at 50 ms. A p99 above that shows as the worst value | `engine-core/src/lib.rs:1016-1030` | B23 |

## Not checked

| What | Why |
|---|---|
| Nothing was built or run | the round changed two pages |
| `engine-core/tests/unit/clock_feeds.rs`, `engine/src/tick.rs:545-559`, `who-wins.md:37-42`, `dmx_usb_pro.rs:867-889`, `delay_agreement.rs:499-535` | the breaker cites them. I read the design pages that say the same, not these lines |
| The value of `QUEUE_FULL` in H(o) | the term is in the page as a name |
| The limit of Art-Net nodes for one universe | no constant found in a short search. Phase 2 |
