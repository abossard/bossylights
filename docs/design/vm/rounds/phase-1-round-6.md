# Phase 1, round 6: part 2C and less room (#519)

Part 2C is "a tap gives light" (K7): part K of [semantics.md](../semantics.md), at `ab07ab08`. The report of the breaker (GPT 6.2 Astra) has 21 breaks: 7 blockers, 13 major, 1 minor.

| Answer | Breaks | Count |
|---|---|---|
| Corrected in the program or in the reference, with a test that runs | B01, B02, B03, B04, B05, B07, B09, B11, B12, B13, B18, B19 | 12 |
| Corrected before the round, by part 2D. With a test that runs | B14 | 1 |
| Corrected in the tests or on the page | B16, B21 | 2 |
| Refuted | none | 0 |
| Accepted and open, each with a proposed change | B06, B08, B10, B15, B17, B20 | 6 |

| Blockers | |
|---|---|
| Corrected | B01, B02, B03, B04, B09, B13, B14 |
| Open | none |

**The round is not complete.** Each open break is true: I refute none of them. The 3 notes of the breaker are open too (the last table).

To run the tests of this page: `cd docs/design/vm/reference && CARGO_TARGET_DIR=/tmp/519-reference-target cargo test --test round6 --test linger --test linger_law`.

## Corrected

| Break | Severity | The change | Evidence in `tests/round6.rs` |
|---|---|---|---|
| B01 | blocker | An outcome is for a play only when the play offered a word in that frame. The instant of the outcome samples the look at the frame time: `beat-at` gives the beat of a time in the past. A frame with no word of the play carries no press, excuses none and counts none. A look with no word has no duty, so it never lingers. `3-plays.vm`, `play-lit`, `play-hears`, `look-dark`, `play-duty`, `plays-event`, `plays-lost`. The model of `tests/linger_law.rs` has the rule | `b01_...`: nothing for 30.24 ms, then 255. Start and Keep at 100 ms: the play goes and lingers. The frames of 100 ms and 125 ms are dark and end nothing. The frame of 150 ms shows 255, and its outcome ends the linger: 1 linger, 0 excuses. A look with no word: no linger. The program before the change shows rest at 150 ms |
| B02 | blocker | A play that lingers after its end shows the row of its press time. A play at its end whose row of the press time has no word goes: a hold of its pad gives no light. `3-plays.vm`, `shown-at`, `play-void`, `sweep`; `today.rs`, the result | `b02_...`: 255 and then 0, once, 7.56 ms each, Manual, a stay of 50 ms. The play ends at 115.12 ms. The frames of 125 ms and 150 ms show 255. At 151 ms: rest. The program before the change shows 0 at 125 ms |
| B03 | blocker | The block `sources` has a second list, `late`, with `plays` places. A `start` into a slot moves a play that lingers there to that list when the play has another `number`. The Mixer reads the list as sources after the slots and the grabs. The sweep, the events of the outputs and the counts read it. The room rule of a swap reads it as each cell. A full list: the play goes, and its open obligations are counted in `excused`. `3-plays.vm`, `park`, `late-full`, `drop-count`; `4-engine.vm`, `start`; `today.rs`, the result | `b03_...`: pad 7 starts and is released, pad 8 starts in the same slot, before one cutoff. The frame is 255, 255 until 150 ms. At 151 ms pad 7 is at rest. The same pad again: the new press shows, and the list is empty. The program that never moves a play gives `0 255`, the frame of the report. `b03_a_full_list_...`: 4 pads in one slot before one cutoff, with 2 places in the list. The third pad finds it full: 1 excuse for output 0, 3 lingers. A swap to targets of one place is refused with `room`: the part is `sources late 0 some look targets 0 size` |
| B04 | blocker | The handler of `identify` reads `held-dark`: the latch, or a connection that did not release. A hold that lingers is dark only for the Mixer. `4-engine.vm` | `b04_...`: the bundle "Blackout off, Identify" at 125 ms is taken. The frame is dark until 151 ms, then Identify shows 255. 1 wrong version fails |
| B05 | major | `launch` gives the duty the time of the crossing as `pressed`. Each frame from the crossing shows the play, so its outcome counts. `3-plays.vm` | `b05_...`: start for the next beat, a frame with no entry at 500 ms, its outcome and a release at 525 ms: rest, and no linger. 1 wrong version fails |
| B07 | major | `duty-event` and `duty-lost` excuse a `Carried` obligation when a frame with the press fails before the obligation is met. The model of `tests/linger_law.rs` has the same rule | `b07_...`: accepted at 101 ms, the frame of 125 ms fails: rest, and 1 excuse. A frame that fails after 151 ms changes nothing. 2 wrong versions fail |
| B09 | blocker | The outputs have a report queue of their own, with 64 places in a wake. A report takes no place of a command and needs none. At equal times a report comes after each command and before a beat. A report that finds the 64 places full is dropped and counted as `dropped-report` (the lead, 3 Dec). A bundle in that queue, and an item there that states a hold, is refused with `queue`. `machine.rs`, `REPORTS`, `MOST_REPORTS`; part F; part C; `contract.md`, K4 | `b09_...`: a kept place of a release and 255 commands take the 256 places. The report `removed` is taken, and the tap ends when output 0 takes its frame. The same report in a command queue gets `full`, and the byte is 200 at 1,000 ms. A wake with 67 reports takes 64 and counts 3 as dropped |
| B11 | major | The handler of `grabs` counts the lingers of each change of the group. `4-engine.vm`, type `grab-run` | `b11_b12_...`: "free, start" as one group and as two items: the count is 1 in both. 1 wrong version fails |
| B12 | major | `batch` is the number of the grabs plus 1 | The same test has room for one grab, and the port takes the group of 2 changes. 1 wrong version fails |
| B13 | blocker | New rule R7 (part S). The swap is refused with `room` when a number inside a variant is not in its new range. `machine.rs`, `lost`. Not the change that the report proposes: the size is not converted. No play is lost, and the desk must release the play first | `b13_...`: the swap is refused, the record names `sources slots 0 some look targets 0 size`, the byte stays 255. A look with a target of one place stays through the same swap. 1 wrong version fails |
| B14 | blocker | Part 2D gave the tree `count`, the number of its words. A swatch is whole when it ends at or before `count`. The room of the program is not in the rule (`9b91a3e7`, law L5) | `b14_...`: the swap from 4 to 3 words runs, and the byte is 255 before and after. 1 wrong version fails |
| B18 | major | An excused obligation is `none` in the duty: its event counts it, and no function reads it after that. The type `ob` has no `excused`. So a closed obligation of a removed output is the zero of its type, and the swap has room (R4). Not the change that I proposed first: a `Carried` obligation of an attached output stays, because a later frame that fails can excuse it (B07). `3-plays.vm`, `excuse` | `b18_...`: a raw hold of 200, output 1 takes its frame and is removed, no count moves. The swap from 2 outputs to 1 runs, the byte stays 200, and a release ends the hold. With output 1 attached, the same swap is refused: `outputs attached 1`. The program before the change fails with `raw held 0 some duty obs 1` |
| B19 | major | A swap cuts each last place of a held item that the new port does not have, when that place is the zero of its type. It is the inverse of the pad, and the rule of a cell (R4). The same rule is for an owed release. `kernel.rs`, `trimmed`; `machine.rs`, `moved`. Not the change that the report proposes: the machine does not keep the item as the sender wrote it. By part V the item of 1 place and the item with the zero in place 2 are one value for the wide port, so the cut loses nothing. An item that comes in with more places than its port is refused, as before | `b19_...`: a held item of 1 place, a swap to 2 places and back to the same first program: the two swaps run, and the item runs at its time: 255. An item with `true` in place 2 refuses the swap with `held`. The machine before the change refuses the swap back |
| B16 | major | A sender gives no place that the look does not have. The machine gives the zero of the type to each missing place (round 5, B05). The encoder of the tests gave Normal speed to places that the look did not use: that was the defect | `b16_...`: a look of one step, and a swap from 2 items to 1: it runs, and the byte stays 255 |
| B21 | minor | Example 6 and `tests/linger.rs` use the frame of 550 ms with a write at 551 ms. The page says that the example does not count the 11 periods of `silent` | `cargo test --test page --test linger` |

One wrong version of R7 passes: R7 for each number, also outside a variant. No test shows that a number outside a variant is for the `convert` to decide.

## Open

Each row has the change that I propose. None is built. The lead confirmed the three rows with "decision" on 3 Dec (comment on #519): B01 with B02, B17, and B06 with B20. R7 for B13 is confirmed too, and B18, B19, the 64 places of B09 and "the same pad is the same number" of B03.

| Break | Severity | What is true | The change that I propose |
|---|---|---|---|
| B06 | major | Two wakes can have one time. An outcome names its frame by the frame time only | One design with B20: the outcome names the frame by the run of the output and the number of the frame. The duty keeps the number of the frame of the press |
| B08 | major | The `each` of an instant ends a linger at the frame time of the wake. A `removed` item with an earlier stamp comes after it, and it is not counted | The handler of `output` settles the event at its own time before the linger ends. The `each` statements must not end a linger in the instant of an `output` item |
| B10 | major | `lingers` counts a linger only when an instant sees it. The report counted 2,964 starts in the 300 seeds, and the test 2,951 | The first instant after the end of a play counts the linger from the end time and the duty, also when the duty is met then. `tests/linger_law.rs` must count the same |
| B15 | major | The swap is refused for a word in a place that goes, also when no field reads that word. The refusal is safe: nothing is lost. But the edit is valid | The room check reads which words the targets can offer after S6, for the type `look` only. That needs a rule of the program in the check: a decision on where that rule is written |
| B17 | major | A count of excuses for an output that is gone refuses a swap to fewer outputs | Decision. The counts leave the cells: a statement `(count name n)` adds to the counts of the machine, which no swap removes |
| B20 | major | The `outcome` item has no `nobody-listens`, no `t4` and no run. Two frames with one write time give one item | With B06: the item has the native outcome, the run, the number of the frame, `t4` and the write time. The duty reads the smaller K7 event. `contract.md` rows 98, 279, 356 |

| Note of the breaker | Answer |
|---|---|
| 2,964 linger starts, not 2,951. 773 of the 8,060 pairs are plays with no word, which the frame does not show | True. With B10 |
| The generator repeats 1,676 results of one output and frame, and 911 of them change the status | True. The generator must give one result for each frame that an output served, and vary the wake that takes it. After B07 a repeat with `failed` excuses a `Carried` obligation, so the repeats are not harmless |

## Not checked

| | |
|---|---|
| R7 | Only the swap of `b13`. The earlier rounds pass with it |
| B05 | One tempo, one beat. No test has a change of the tempo between the crossing and the next instant |
| B01 | **For the lead.** A tap in a gap of a look that loops lingers until the look gives a word: the light of the tap comes later, at most one loop later. That follows from the decision; a hold of the pad for the time of the tap gives no light. `beat-at` knows one tempo before the tempo in force: an outcome of a frame from before two changes of the tempo samples a wrong time. A look whose words no row offers has words, so it is not dark: after its release it lingers with no end. I did not check that `look-valid` refuses such a look. Each outcome samples the look of each play: the bound of the port `output` is larger. Wrong versions: only the program before the change. The 28 wrong versions of `tests/linger_law.rs` did not run again |
| B02 | A play that Stay keeps at its end is not released: it shows its end row, also when that row is 0. No test has a start on a beat |
| B03 | "The same pad" is the same `number` of a `start`: my reading of "the same source" in K7, not confirmed. `tests/linger_law.rs` passes with no change: I did not check that its generator starts another pad in a slot whose play lingers. A swap map needs an entry for the new cell |
| B09 | The lead confirmed 64 places: 16 outputs have 4 places each. A dropped `removed` report leaves a tap of that output until the next report of the output: the adapter must give the state of its output again, and no rule says that yet. The machine does not stop a command input that names the port `output`: the adapter of that input must not have the address. The tests of part K before this round send the reports in a command queue. No scenario on the page uses `(queue reports ...)` |
| B18 | One swap, with a raw hold. A play, a grab and a Blackout hold use the same function `excuse`: no swap test for them. A count of excuses for the output that goes still refuses the swap: B17 is open |
| B19 | One type: an array of `bool`. No test has an array in a record or in a variant, and no test has an owed release. The trace has the item as the machine holds it |
| B07 | The model of the law test has the rule. The 300 generated runs pass. No count of how many runs have a failed frame for a `Carried` obligation |
