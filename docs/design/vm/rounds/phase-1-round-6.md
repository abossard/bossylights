# Phase 1, round 6: part 2C and less room (#519)

Part 2C is "a tap gives light" (K7): part K of [semantics.md](../semantics.md), at `ab07ab08`. The report of the breaker (GPT 6.2 Astra) has 21 breaks: 7 blockers, 13 major, 1 minor.

| Answer | Breaks | Count |
|---|---|---|
| Corrected in the program or in the reference, with a test that runs | B01, B02, B03, B04, B05, B06, B07, B08, B09, B10, B11, B12, B13, B17, B18, B19, B20 | 17 |
| Corrected before the round, by part 2D. With a test that runs | B14 | 1 |
| Corrected in the tests or on the page | B16, B21 | 2 |
| Answered with a rule for the desk, and a test that runs. No change of the machine | B15 | 1 |
| Refuted | none | 0 |
| Open | none | 0 |

| Blockers | |
|---|---|
| Corrected | B01, B02, B03, B04, B09, B13, B14 |
| Open | none |

**Each break has an answer.** The lead confirmed the design of B08 and B10 and the rule of the desk for B15 on 3 Dec (comment 7383122260 on #519). Each has its own section below.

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
| B17 | major | The counts of K7 are counts of the machine, and no cell has them. New statement: `(count name n)` and `(count (name i) n)` (`semantics.md`, part B, "A count of the program"). No form reads a count, and a swap keeps each count. A count is kept exactly when the cell changes of its instant are kept: not in a frame instant, not in an entry that the program refuses (L13), not in the step of a swap that is refused. The three blocks add to one count `lingers` and to one count `excused` for each output. `4-engine.vm`, `kernel.rs`, `machine.rs` | `b17_a_count_of_an_output_that_is_gone_...`: two outputs, a tap, output 1 is removed with the obligation open: `excused` of output 1 is 1. The swap to one output runs, each count stays, and the new program adds to the same counts. `b17_a_count_is_kept_...`: a small program, 10 wakes, each case of "kept" and "dropped", 6 texts that the load refuses, and the count of one refusal by hand: 15 |
| B18 | major | An excused obligation is `none` in the duty: its event counts it, and no function reads it after that. The type `ob` has no `excused`. So a closed obligation of a removed output is the zero of its type, and the swap has room (R4). Not the change that I proposed first: a `Carried` obligation of an attached output stays, because a later frame that fails can excuse it (B07). `3-plays.vm`, `excuse` | `b18_...`: a raw hold of 200, output 1 takes its frame and is removed, no count moves. The swap from 2 outputs to 1 runs, the byte stays 200, and a release ends the hold. With output 1 attached, the same swap is refused: `outputs attached 1`. The program before the change fails with `raw held 0 some duty obs 1` |
| B19 | major | A swap cuts each last place of a held item that the new port does not have, when that place is the zero of its type. It is the inverse of the pad, and the rule of a cell (R4). The same rule is for an owed release. `kernel.rs`, `trimmed`; `machine.rs`, `moved`. Not the change that the report proposes: the machine does not keep the item as the sender wrote it. By part V the item of 1 place and the item with the zero in place 2 are one value for the wide port, so the cut loses nothing. An item that comes in with more places than its port is refused, as before | `b19_...`: a held item of 1 place, a swap to 2 places and back to the same first program: the two swaps run, and the item runs at its time: 255. An item with `true` in place 2 refuses the swap with `held`. The machine before the change refuses the swap back |
| B16 | major | A sender gives no place that the look does not have. The machine gives the zero of the type to each missing place (round 5, B05). The encoder of the tests gave Normal speed to places that the look did not use: that was the defect | `b16_...`: a look of one step, and a swap from 2 items to 1: it runs, and the byte stays 255 |
| B06 | major | One design with B20. A new name of the instant, `wake-number`: the number of the wake, which is the frame number (`semantics.md`, part B). An outcome names its frame by the run of the output and that number. The duty keeps `from`, the number of the first wake whose frame can carry the press: a frame carries the press when its number is `from` or more and its frame time is `pressed` or more. A play that a command starts is new in its wake. A play that the `each` of an instant starts on its beat has the wake of its `start`: the frames with no entry showed it. An outcome of another run than the run that the output has now changes nothing. `3-plays.vm`: `nth`, `run`, `link`, `duty`, `carries`, `current`, `duty-waits`, `launch`. `machine.rs`, `Times`. L2 names `wake-number`, and it has a new limit: an added wake with no entry gives each later wake a higher number, so the `from` of a later duty is higher. `tests/old_engine_wake.rs` compares the cells with the wakes numbered again | `b06_...`: two wakes at 100 ms, the first dark, the tap in the second. The outcome of the first frame ends no linger; the outcome of the frame of 125 ms ends it. Before the change: no light. `tests/os2l_beat.rs`, `a_look_that_a_beat_starts_...`: a beat in a wake with the frame time of the dark wake before it. `tests/linger_law.rs`: one wake in 8 has the frame time of the wake before it; 2 mutants (no number, no run) fail |
| B20 | major | The item `outcome` is a `report`: the output, the run, the number of the frame, the frame time, `t4`, and the result as the adapter has it: `accepted` with w(o), `dropped`, `failed`, `nobody-listens`. K7 reads the smaller event `heard`. Decision in it, for the lead to confirm: `nobody-listens` reads as `failed`. No device got the frame, so the obligation is excused at once and counted, and no source lingers 11 periods for an output that nobody hears. `contract.md`: the row of Art-Net, K7, P4, and conditions 1 of the two lists | `b20_...`: nobody listens: the linger ends and `excused` is 1. An outcome of run 1 for an output in run 2 carries no press. Two frames with the write time 101 ms are two items, and the port takes both |
| B08 | major | A source that is released stays in its cell until its duty is **closed**: each obligation is none. No `each` statement and no release ends a source at the frame time. The result hides a released source whose duty is done at the frame time, so each frame is as before. `removed` and `attached` read `sent`, the stamp of the report, and not `wake`. A `Carried` obligation becomes none, with no count, when the output proves its time: the result of a frame at or after that time which `take` got | `b08_...`: a hold with the time 151 ms; the device goes at 130 ms; the wake of 160 ms takes the report, in 3 orders with the release: the count is 1. The device goes at 155 ms: 0. A `dropped` result and a result of another run prove nothing: a frame of 125 ms that fails after them is counted |
| B10 | major | A play that ends is counted as a linger when an obligation is `Owed`, or `Carried` with a time after the first nanosecond at which the play is at its end. The rule reads no frame time. The model of `tests/linger_law.rs` is a plain K7 observer now: it keeps each press until a new press of the same source, and it does not do what the program does at each instant | `b10_...`: the scenario of the report: the count is 1. A stay of 0: 0. An obligation with the time of the end to the nanosecond: 0. With 1 ns more: 1 |
| B21 | minor | Example 6 and `tests/linger.rs` use the frame of 550 ms with a write at 551 ms. The page says that the example does not count the 11 periods of `silent` | `cargo test --test page --test linger` |

One wrong version of R7 passes: R7 for each number, also outside a variant. No test shows that a number outside a variant is for the `convert` to decide.

## B08 and B10: one design, confirmed by the lead on 3 Dec

One time, `wake`, gave two answers before: "does this frame show the source" and "did the device get its stay time". Now they are apart.

```mermaid
stateDiagram-v2
  [*] --> Held: press
  Held --> Lingers: release, duty not done<br/>at the frame time
  Held --> Kept: release, duty done<br/>at the frame time
  Lingers --> Kept: a frame time at or after<br/>the time of each obligation
  Kept --> [*]: duty closed
  Held --> [*]: release, duty closed
```

| State | A frame shows it | A report can count a tap |
|---|---|---|
| Held | yes | yes |
| Lingers | yes | yes |
| Kept (in its cell only) | no | yes |
| Gone | no | no |

| Decision | Why | Cost |
|---|---|---|
| A released source stays in its cell until its duty is closed | A wake can take a report after the frame time of an obligation. With a sweep at a time, a `removed` report or a failed frame that a later wake takes finds no source | A released source is in its cell for 1 or 2 wakes more. A swap that makes its place go is refused for room in that time |
| **New rule for each adapter:** an output gives the results of the frames that `take` got in the order of the frames | Only then a result for a frame at or after w(o) + stay(o) proves that no older frame can fail. `dropped` proves nothing: P4 lets the adapter report a frame that `take` did not get before an older frame fails | One rule in `contract.md`, K7. The port thread of each output has that order today. The lead: each adapter test must prove the order |
| `removed` and `attached` read the stamp of the report | The stamp is the time of the event. The frame time of the wake that takes the report is later | A report of an output must have the time of its event as its stamp (part F) |
| `lingers` for a play that ends reads the end time, not the frame times | A frame changes no cell (D4, L2). So no cell knows which frame was the first after the end | The count has a play that ends before its tap had its stay time, also when no frame is between the end and that time: no frame showed that linger |

I chose this in place of the change that I proposed before ("the `each` statements must not end a linger in the instant of an `output` item"). That change is not sufficient: a command with an earlier stamp in the same wake runs `each` too, and a report that a later wake takes finds no source.

## B15: a rule for the desk, confirmed by the lead on 3 Dec

What the report says is true: the machine refuses a swap that removes field 1 and makes the room of the words smaller, when a play has a word that only field 1 read. The machine does not know which words a look reads: a word is a plain value, and a target names the fields (part 2B).

| Option | The change | Cost |
|---|---|---|
| **A, recommended and written** | A rule for the desk, R8 of part S: a swap that changes the patch makes no size smaller. The edit of the user runs at once. Less room is a swap of its own: `room` refuses it while a play has a value in a place that goes, and the desk sends it again later | No change of the machine. A size stays larger while a play has the old word: memory and tick work (corrected in [round 7](phase-1-round-7.md#r8-results)) |
| B | A swap brings `plan` items. The machine runs them in the old program, on the copy of the cells, before the check for room. The desk compiles each look that plays again | A new part of a swap, with its cost bound. A kept play takes no plan today |
| C | A function of the old program packs each look before the check | A pack function for each shape of a tree in the engine text: the largest change |
| D | Each word has the number of its field | Equal rows of words are not shared (the design before part 2B): memory for each light |

Before, I proposed that the room check reads which words the targets can offer. That is option C with the rule in the machine: I do not recommend it now. With option A no valid edit of the user is refused, and the refusal stays the one safe answer of the machine.

| Evidence | |
|---|---|
| `b15_...` in `tests/round6.rs` | The two changes in one swap: refused with `room`, part `sources slots 0 some look tree words 1`, and the frame stays 255, 255. The change of the patch with each size as it is: it runs, and the frame is 255 and rest. Less room in a swap of its own: refused while the play has word 1. After the release: it runs |

## Notes of the breaker

| Note of the breaker | Answer |
|---|---|
| 2,964 linger starts, not 2,951. 773 of the 8,060 pairs are plays with no word, which the frame does not show | True, and corrected with B10. The count has a new rule for a play that ends, and the generator has stamps now, so the number is new: 3,321 lingers in the 300 seeds, 650 of them plays that reached their end. The model and the program count the same in each seed |
| The generator repeats 1,676 results of one output and frame, and 911 of them change the status | True, and corrected with B06. The rig of the test gives one result for each frame that an output served: 4 frames of 5 for an output with a device. The next wake takes most results, and some come up to 3 wakes later, also after the output has another run. 300 seeds, with the numbers after B08 and B10: 18,000 frames, 3,321 lingers, 6,779 excused obligations, 0 differences |

## Not checked

| | |
|---|---|
| R7 | Only the swap of `b13`. The earlier rounds pass with it |
| B05 | One tempo, one beat. No test has a change of the tempo between the crossing and the next instant |
| B01 | **For the lead.** A tap in a gap of a look that loops lingers until the look gives a word: the light of the tap comes later, at most one loop later. That follows from the decision; a hold of the pad for the time of the tap gives no light. `beat-at` knows one tempo before the tempo in force: an outcome of a frame from before two changes of the tempo samples a wrong time. A look whose words no row offers has words, so it is not dark: after its release it lingers with no end. I did not check that `look-valid` refuses such a look. Each outcome samples the look of each play: the bound of the port `output` is larger. Wrong versions: only the program before the change. The 28 wrong versions of `tests/linger_law.rs` did not run again |
| B02 | A play that Stay keeps at its end is not released: it shows its end row, also when that row is 0. No test has a start on a beat |
| B08 | A new press of a source that was released takes its place, and the place of each obligation that is not closed: a report that comes later counts no tap for the old press. When the list `late` is full, the play goes, and only an obligation that is open at the frame time is counted. No test has a `removed` report with a stamp after a later report of the same output: one adapter gives its reports in order. No test has an output that gives no result after the time: the source stays in its cell until `removed` |
| B10 | `ended-by` reads `beat-at` for a time before the time of the Clock: it knows one tempo before the tempo in force, as `play-lit` does. One look in the directed test, one tempo. The generated plays have one step |
| B15 | The desk is not built: R8 is a rule for Phase 2 and for the ticket of the desk. A kept play, and a play that lingers, keep a size larger until they go. No test has a size other than the room of the words |
| B03 | "The same pad" is the same `number` of a `start` (confirmed by the lead, 3 Dec). `tests/linger_law.rs` passes with no change: I did not check that its generator starts another pad in a slot whose play lingers. A swap map needs an entry for the new cell |
| B09 | The lead confirmed 64 places: 16 outputs have 4 places each. A dropped `removed` report leaves a tap of that output until the next report of the output: the adapter must give the state of its output again, and no rule says that yet. The machine does not stop a command input that names the port `output`: the adapter of that input must not have the address. The tests of part K before this round send the reports in a command queue. No scenario on the page uses `(queue reports ...)` |
| B18 | One swap, with a raw hold. A play, a grab and a Blackout hold use the same function `excuse`: no swap test for them. A count of excuses for the output that goes refuses no swap now (B17) |
| B17 | The engine has one count `lingers` for the three blocks: the numbers for raw holds, Blackout holds and plays apart are gone, because `contract.md` asks for one. No test has a count at 2⁶⁴ − 1. The table of the counts in the engine, and how the swap gives its sums to the reader off the tick, are a statement of part C: not built, and Phase 2 must give the limit of the count places. No test has a count statement in the step of a swap of the engine program |
| B19 | One type: an array of `bool`. No test has an array in a record or in a variant, and no test has an owed release. The trace has the item as the machine holds it |
| B07 | The model of the law test has the rule. The 300 generated runs pass. No count of how many runs have a failed frame for a `Carried` obligation |
