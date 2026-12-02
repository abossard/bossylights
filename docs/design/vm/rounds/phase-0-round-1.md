# Phase 0, round 1: the answers (#519)

Round 1 had two breakers: Gemini 4 Neon (15 breaks, 5 notes) and GPT 6.1 Terra (31 breaks). Both said BROKEN. This page has one answer for each break. The corrected pages are [contract.md](../contract.md) and [sources.md](../sources.md).

| | Gemini | GPT | Sum |
|---|---|---|---|
| Breaks | 15 | 31 | 46 |
| Corrected: the page changed | 12 | 17 | 29 |
| Corrected in part, one part refuted | 3 | 3 | 6 |
| Refuted | 0 | 2 | 2 |
| The same as an earlier break | 0 | 8 | 8 |
| To a decision: Q7 | 0 | 1 | 1 |

| Word | Means |
|---|---|
| Corrected | the break is right. The page changed, and the last column says where |
| Refuted | the break is wrong. The answer has a source or a number |
| G-B5 | break B5 of the Gemini report |
| T-B05 | break B05 of the GPT report |

## What changed most

| Change | From | To | Breaks |
|---|---|---|---|
| The handoff t4 | before `take` | when `take` returns. New terms T(o) and B(o) | G-B2, T-B04, T-B22 |
| The work of a wake, C | 2,000 µs, a limit on the wall clock, up to the last hand | a count with a unit budget. 1,000 µs is what the scheduler has for it today. It ends at the return to the wait | G-B1, G-B3, T-B02, T-B03 |
| DMX USB Pro, after the handoff | 11,396 to 59,075 µs | a formula of the settings: 62,385 µs at (9, 1, 40), 1,039,988 µs at (127, 127, 1). The serial link is "not known" | G-B5, G-B6, G-B7, T-B16 to T-B20 |
| The whole path | a budget | a budget of the bounded parts, and "worst case: not known" | T-B01 |
| An OSC bundle with a time in the future | applied in the next frame | held until its time (owner, answer B) | T-B14 |
| E1.11 and E1.31 | secondary sources | the text of both standards, read | G-B5, G-B13, T-B17, T-B18 |

## Gemini 4 Neon

Report: `crew/reports/519-p0-r1-gemini.md`, from line 482.

| Break | Verdict | Answer | Where |
|---|---|---|---|
| B1 | Corrected | C was a limit on the wall clock, and M2 failed when the system interrupted a wake. Now the bound of the work is a count (K2). The time of that count is measured as CPU time in a benchmark (K3), and no test fails on a time. The 2,000 µs of the scheduler hold the spin of 1,000 µs and the work (`rt-thread/src/lib.rs:133`), so the work has 1,000 µs today. K3 says that the scheduler value covers both | "The bound of the design share", K2, K3, M2 |
| B2 | Corrected | The output thread reads the clock before `take` (`lane.rs:920-922`), so `take` was in no segment. Now t4 is the return of `take`, and T(o) is a term of E(o) with a count n(o). One number of the scenario is different: a route has at most 65,536 bytes today (`engine-core/src/output.rs:27`), so one frame is at most 46 DDP packets or 128 sACN packets, not 365 or 1,024 | picture, table of terms, table of n(o), P4 |
| B3 | Corrected | After the last hand the tick counts presses and fills the snapshot (`tick.rs:495-533`). C now ends at the return to the wait. Q is at most C − S and not less than 0 | table of terms, "How Q is derived" |
| B4 | Corrected | "More wait in order" was wrong. The queue has 256 places, the number that a wake takes (`engine/src/lib.rs:271`). A command that finds it full is refused at t2. A group gets all its places or none (`front.rs:125-137`). R1 now says that no command waits past a cutoff | R1, K4, N5 |
| B5 | Corrected | 1: the bound is now a formula of break, mark and rate, with a row for the defaults and a row for (127, 127, 1). 2: I read E1.11-2024, table 6: bit rate 245 to 255 kbit/s. The slow end gives 44.90 µs for a slot and 23,140 µs for `DmxWire` at the defaults, not 22,679. 3: E1.11-2024 and E1.31-2025 are primary sources now. The defaults (9, 1, 40) have no primary source: marked | "DMX USB Pro, after the handoff"; `sources.md` |
| B6 | Corrected, one part refuted | `SerialLink` is "not known" now, and the label "measured" is gone. Refuted: "Low = 0". Rule P1 forbids a 0 for a part that nobody measured. And the baud is not a dummy on macOS: at 57,600 baud the link took about 5 kB/s (`docs/spikes/dmx-timing.md:91`). The page shows both statements | row `SerialLink`, "Limits of this table" |
| B7 | Corrected | The port thread sleeps 14,245 µs after each write (`dmx_usb_pro.rs:742-750`). A frame that comes in that time is accepted and waits. The bound is 0 to 14,245 µs. A port that takes no byte for 500 ms is a lost link, not a delay | row "Wait in the queue", "Limits of this table" |
| B8 | Corrected | True in the code: after one refusal the next 29 sent frames count as failed (`udp.rs:145-147, 164-168`), and `tick.rs:927` counts a press only on an accepted frame. R4 now says that the outcome of a frame is about that frame only, and marks today as not true. The defect went to the lead (crew mail 349) | R4, report table, row "Engine" |
| B9 | Corrected | 1: true in the code (`engine-server/src/lib.rs:565-568, 600, 839`). N2 is marked "not true today". 2: the wait in the buffer of the system is now a part of Before(API) and Before(OS2L), as "not known". The t1 of OS2L is "the read of the adapter returns" | N2, input table |
| B10 | Corrected | A beat has its own queue of 8 places and a late beat moves nothing (`tempo-feeds.md` 5b step 4, 5d). New rule N7. "The paths meet only at the command queue" is now "a press of each input" | N7, the paragraph after the N rules, "The 16 paths" |
| B11 | Corrected, one part refuted | 1: M1 checks due times, handoff times and the grid. 2: M2 has a program at the unit budget and a show at the size limit. 3: M5 names its histograms, compares counts, and uses the medians of 5 runs for each engine; a worst value decides nothing. It runs at 64 universes, and M2 has the size limit. 5: the model check has order, no command twice, and no program freed too early. Refuted: 4. The body of #519 defines the proof slice as 3 outputs, "sACN or Art-Net". But the fourth output gets M1 to M6 before the owner decides | M1, M2, M5, Phase 3 condition 3, Phase 4 condition 6 |
| B12 | Corrected, one part refuted | 1: K5 says which state a swap keeps, and that a refused swap changes nothing. Phase 1 has laws for both, and examples of a curve, a 16-bit pair, a modifier and a start on a beat. 2: Phase 4 has a list of what the session must use, and the compare with QLC+. Refuted: a compare of bytes on the raw command stream. Two schedulers read two frame times. A fade of 1 s moves one step each 3.9 ms, so two frame times that are 4 ms apart give two different bytes, with no defect. Condition 6 now says what the shadow does not check, and what checks it | K5, Phase 1 conditions 3 and 4, Phase 4 conditions 4 to 6 |
| B13 | Corrected | E1.31-2025, 6.7.2: discard when B − A "is less than or equal to 0, but greater than -20". So 0 to 19 behind | `sources.md`, sACN |
| B14 | Corrected | The row gives the nominal time, the reset, the 32 bits of RGBW and the tolerance. It is not named a floor now | "Times behind a UDP output" |
| B15 | Corrected | True in the code (`tick.rs:799`, `engine-core/src/lib.rs:937-944`). New rule R5: the grid starts again from the one frame time of the wake. P6 is marked "not built" (`health.rs:141-149`). The defect went to the lead (crew mail 349) | R5, P6, M1 |
| Note 1 | Corrected | The MIDI row names `MIDIEventPacket.timeStamp`. A stamp of 0 means that the adapter stamps, and the trace says so. Later events of one packet have no time of their own | input table, MIDI |
| Note 2 | Corrected | `millis() - strip.getLastShow() > 15` needs 16 ms. The row has the case of 15.667 ms | "Times behind a UDP output" |
| Note 3 | Refuted | No source gives a limit for memory. `theory.md:406` has an estimate, "about 10 MiB for the biggest show", not a limit. Phase 2 now gives its number beside the number of the engine of today | Phase 2 condition 2 |
| Note 4 | Corrected | The page names the paths that it leaves out. The body of #519 names 4 inputs and 4 outputs | "The 16 paths" |
| Note 5 | Corrected | R4 cites `output.rs:356-368`. `HostToAdapter` names the wake of the port thread. The Art-Net row is about what a gateway accepts | R4, DMX table, `sources.md` |

## GPT 6.1 Terra

Report: `crew/reports/519-p0-r1-gpt.md`, from line 390. Rows B13 to B15: `519-p0-r1-gpt-B13-15.md`.

| Break | Verdict | Answer | Where |
|---|---|---|---|
| B01 | Corrected, one part refuted | The page now says that the worst case of a whole path is not known, in the text and in the table. A budget is the sum of the bounded parts. Refuted: "resolve Q1". Q1 has its answer, A, from the owner rule of 25 Nov | "Three kinds of time", "The 16 paths", Q1 |
| B02 | The same as G-B1 | | |
| B03 | Corrected | A histogram cannot prove a bound. M2 now starts with a proof for all inputs of each accepted program. The histogram is reported and compared | M2 |
| B04 | Corrected | While `take` runs, the output thread does not look for a frame (`lane.rs:917-923`). New term B(o), at most T(o) | table of terms |
| B05 | The same as G-B4 | The queue of 512 places of the scenario cannot exist: K4 gives the queues 256 places together | K4 |
| B06 | Corrected | Swaps have one order and each program is whole. Frame N comes from the newest program before its cutoff. An older program that made no frame is counted as "replaced before use". Phase 1 has the law: two swaps before one cutoff give the same state as two swaps in two wakes | K5, Phase 1 condition 3 |
| B07 | To a decision | True: today no frame shows a tap that is shorter than one frame, and both commands count as carried (`tick.rs:282-289`). I recommended to keep that. The lead decided the opposite on 2 Dec, under the order of the owner "full functionality is key, no cut in scope" (Q7 and Q8, answer B): a tap gives light. New rule K7: a release waits until the press stayed for the stay time of each output. Phase 4 lists it as an explained difference | K7, Q7, R1, Phase 4 condition 3 |
| B08 | Refuted | The sample is the delay of the path to that output, not the change of a byte. R2 now defines "carries". A sample only for changed bytes depends on the values of the show: a press that sets a channel to the value that it has gives no sample. Then the report and the Mixer are coupled | R2, report table |
| B09 | Corrected | True: a press takes the lock that the admission of an edit takes (`engine-server/src/lib.rs:943, 1154`). N2 names it, and says what is true today | N2 |
| B10 | Corrected | True: the stamp is read before the command goes into the queue (`front.rs:2066-2078`). The page gives t2 two values and says in which segment the time between them shows | the paragraph after the input table, P4 |
| B11 | The same as G-B9, part 2 | | |
| B12 | The same as G-Note 1 | | |
| B13 | Corrected | N6 is now a stream rule: any number of reads for one object, more than one object in one read, and a limit | N6 |
| B14 | Corrected | Right. OSC 1.0: the server "must store the OSC Bundle until the specified time". The owner changed the answer of Q5 from A to B on 2 Dec. New rule N8. N5 no longer says that a bundle inside a bundle is applied with the outer one | N5, N8, K4, Q5 |
| B15 | Corrected | A capture gives the rate of the APC mini, not the delay of its scan. The table says so. The scan, the USB transfer and the beat time of VirtualDJ stay "not known": we have no clock that the finger or the sound and the message share | "What makes a not known part known" |
| B16 | The same as G-B6 | | |
| B17 | The same as G-B5, part 2 | The number of the report, 23,033 µs for 513 slots, is right, and the page uses it | |
| B18 | Corrected, one part refuted | The page says that the default mark of 10.67 µs is less than the 12 µs of table 6, and that `DmxWire` is true only if the widget keeps the bit time. Refuted: "require a compliant setting". The engine never writes the settings of the widget, and a receiver must accept 8 µs (E1.11-2024, table 7, row 2) | "Limits of this table" |
| B19 | The same as G-B7 | | |
| B20 | Corrected | True: `after_handoff` counts from the lowest to the highest patched slot (`dmx_usb_pro.rs:201-232`), and `SetChannel` can set each slot (`project.rs:234-237`). The bound is now slot 1 to slot 512. The defect goes to the lead | row `DmxWire`, "Limits of this table" |
| B21 | Refuted | The page asks for no capture of the DMX wire. The owner said: no instrument (Q4). The row says that `HostToAdapter` and `SlotGap` stay not known | "What makes a not known part known" |
| B22 | Corrected | P3 and M3 use the last packet of a frame | P3, M3 |
| B23 | Corrected | A count of a UDP output is about the socket of the host. The page says that no report says that the device has the frame | R4, the line after the output table, "not promised" |
| B24 | Corrected | Right: P3 holds a report between two edges, and a false report inside them passes. P3 now states that limit and its width. New rule P7: on a stepped clock each measured segment is exact | P3, P7, M4 |
| B25 | Corrected, one part refuted | Refuted for Phase 3: the body of #519 gives the slice 3 outputs. Corrected for the replacement: the fourth output gets M1 to M6 before the owner decides | Phase 4 condition 6 |
| B26 | Corrected | Frames match one to one, by wake number and output. A frame that only one engine made is a difference | Phase 4 condition 2 |
| B27 | Corrected | The old engine stops at 64 universes (`channel.rs:12`). Above that the oracle is the reference interpreter: differential tests at 65 and 1,024 universes | Phase 3 condition 2, raw material row 8 |
| B28 | Corrected | New check M6: locks, blocking calls and logs are banned at build time in the crates of the real-time threads, and a model check shows no wait on a queue | M6, K6 |
| B29 | Corrected | Art-Net 4, p.33 and p.64: the 44 Hz is the rate at which a gateway accepts ArtDmx. The row now says that the DMX side is the matter of the gateway | "Times behind a UDP output", `sources.md` |
| B30 | The same as G-B14 | With ± 600 ns the range for 480 pixels is 7,488 to 21,312 µs | `sources.md` |
| B31 | Corrected | Periods are rounded up: 33,334, 22,728 and 16,667 µs. Each sum uses them | tables of E(o) |

## Findings in the engine of today

No fix in this track. Each is one line to the lead.

| # | Finding | Where | From |
|---|---|---|---|
| 1 | After one refusal a UDP output counts 29 sent frames as failed. A press in that time gets a "press to light" of about 30 periods | `outputs/src/udp.rs:145-147, 164-168`, `engine/src/tick.rs:927` | G-B8, mail 349 |
| 2 | A connection is not read while 32 replies wait. An edit at the front can hold a press for 10 s | `engine-server/src/lib.rs:565-568, 600, 839` | G-B9, mail 349 |
| 3 | After a long stall two outputs of one rate can get two grids. Health judges by fixed targets | `engine/src/tick.rs:799`, `engine-core/src/health.rs:141-149` | G-B15, mail 349 |
| 4 | The report of the DMX wire ends at the highest patched slot, but `SetChannel` can set a higher slot | `outputs/src/dmx_usb_pro.rs:201-232` | T-B20 |
| 5 | `SerialLink` is reported as computed, 11,396 µs. Its source is an assumption, and ENTTEC calls the baud a dummy value | `dmx_usb_pro.rs:43-51, 229` | G-B6, T-B16 |
| 6 | `DmxWire` counts 44 µs for a slot. E1.11-2024 permits 44.90 µs, so the high end is 461 µs too low at the defaults. `docs/engine.md:138` says "rounded outward" | `outputs/src/dmx_usb_pro.rs:54` | G-B5, T-B17 |
| 7 | "Press to light" ends before `take`. For a UDP output the sends are in no report, and no report names them | `engine/src/lane.rs:920-922` | G-B2 |
| 8 | A press takes the lock that the admission of an edit takes | `engine-server/src/lib.rs:943, 1154` | T-B09. Near #525 |
| 9 | sACN sends unchanged data at the full rate. E1.31-2025, 6.6.2: 3 packets, then one each 800 to 1,000 ms | `docs/design/outputs-sacn.md:122` | found when I read the standard |

## Questions from this round

| # | Question | Recommended |
|---|---|---|
| Q7 | A tap that is shorter than one frame | answered after the round: B, the press stays (the lead, 2 Dec, under the order of the owner) |
| Q8 | The DMX USB Pro replaces about 1 of 11 frames at 44 a second, and the engine cannot see which. Does K7 hold a press for one frame, or for the time that the adapter states (2 frames here) | answered after the round: B, the time that the adapter states (the lead, 2 Dec) |

## Not checked

| What | Why |
|---|---|
| Nothing was built or run | the round changed two pages |
| The WS2812B data sheet | read by a search agent before round 1, on a mirror. Not read again |
| The defaults of the DMX USB Pro | the manual of the widget is not read. The API text does not state them |
| What macOS does when a thread uses more CPU time than it told the scheduler | G-B1 says "demotion". I found no Apple text for it. K3 does not depend on it |
| OS2L, the USB specs, the MIDI specs, the APC mini protocol, RFC 1122, the xnu source | not read again in round 1. No break was about their numbers |
