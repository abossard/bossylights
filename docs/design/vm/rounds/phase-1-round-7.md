# Phase 1, round 7: part K after round 6 (#519)

The breaker (GPT 6.2 Astra) read [semantics.md](../semantics.md) at `fa0a8a23`. The report has 22 breaks: 8 blockers, 12 major, 2 minor.

| Answer | Breaks | Count |
|---|---|---|
| Corrected, with a test that runs | R7-01 to R7-16, R7-18 to R7-22 | 21 |
| Refuted | none | 0 |
| Open limit | R7-17 | 1 |

**Round 7 is complete, not Phase 1.** R7-17 stays open with three options. The proposal tables below record the original review. The results sections give the rules that were built and tested. In particular, point 5 uses prepared growth, not a wait for a slot.

```mermaid
flowchart LR
  A["A. The reports of an output<br/>R7-01 02 03 04 06 07 14 17"] --> K["Part K"]
  B["B. What a play owes<br/>R7-05 09 11 12 13"] --> K
  C["C. A slot with a play that lingers<br/>R7-15 16"] --> K
  D["D. The rule R8 of the desk<br/>R7-08 10"] --> S["Part S"]
  E["E. The machine<br/>R7-18 19 20 21 22"] --> F["Parts B, F, S"]
```

## For the lead

| # | Point | Changes | Why |
|---|---|---|---|
| 1 | **No report of an output is dropped.** A frame box is free again only when its result is in the report queue. An adapter starts a new run only when the report of the end of the old run is in the queue. A wake takes 64 reports and leaves the others in the queue | The decision on B09 of round 6: "a report that finds the 64 places full is dropped and counted" | R7-01: a dropped failure, and then a later result in the order, closed the duty with no count. A dropped `removed` left the byte at 200 with no end |
| 2 | The reports of one output are in the order of their events. The result of each frame of a run comes before the report that the run ended | It adds to the adapter rule of round 6 (the order of the results) | R7-02: a `removed` report before the result of an accepted frame counted a tap that the device got |
| 3 | `silent` closes each obligation of its output. Open at the stamp of the report: excused and counted. Not open: none | Round 6: `silent` changed only an `Owed` obligation | R7-07, R7-06: K7 says "no frame for 11 periods" excuses. So a released source stays at most 11 periods, not "1 or 2 wakes" |
| 4 | **A play that is released, or that ended, shows one row that does not change: its tap row.** The tap row is the row of the press time when that row has a word. Else it is the row of the first frame that showed a word of the play. A play with no such frame owes nothing | Round 6, B01 and B02: a play that lingers ran on, and after its end it showed the row of its press time | R7-12: a loop that runs on can be dark in each frame. R7-13: an empty first row lost a bright second row. R7-11: the program sampled an old frame again with the new look and the new tempo |
| 5 | **The list `late` goes.** A slot whose play lingers is not free: the desk gives a `start` of another pad another slot. A `start` of another pad into such a slot is refused with the reason `slot`. A `start` of the same pad takes the place | Round 6, B03: the list `late` with `plays` places | R7-16: a full list excused a healthy output. R7-15: a new press of the pad did not end the play in the list. With the rule, no tap is lost and no list can be full |
| 6 | R8, second rule for the desk: a swap for less room is never the base of another swap. The desk prepares the next swap after the report of that one. An edit of the user waits at most 1 wake | It adds to R8 | R7-08: an edit that was prepared on a swap for less room was refused with `from` when that swap had no room |
| 7 | Art-Net with a listener for some universes of an output only: K7 knows an output, not a universe. I propose a limit on the page, and no change | New | R7-17. A count for each universe needs the universe of each tap: the table "Open" has the options |

## A. The reports of an output

| Break | Severity | True? | The change that I propose |
|---|---|---|---|
| R7-01 | blocker | True | Point 1. The reference keeps the reports over 64 for the next wake. The count `dropped-report` goes |
| R7-02 | major | True | Point 2: a rule for each adapter. The test rig keeps that order, and a directed test has the case |
| R7-03 | major | True | The result of a frame gets one more word: `not-called`, for a frame that `take` did not get. `dropped` is then a result of `take`. A result of `take` proves the time of an obligation. `not-called` proves nothing |
| R7-04 | major | True | The test rig gives each result the stamp `t4`, and a wake takes a result only when its time is at or after that stamp. The reports go in the report queue. Example 6 gets the right stamps |
| R7-06 | major | True | Point 3. A `dropped` result of `take` proves the time too (R7-03). The page says "at most 11 periods" |
| R7-07 | blocker | True | Point 3 |
| R7-14 | major | True | The block `outputs` goes after the other blocks in the text. So their `each` statements read the attachments of the instant before (D1), and a play that starts on a beat gets the attachments from before the report |
| R7-17 | major | True | Point 7: see "Open" |

## B. What a play owes

| Break | Severity | True? | The change that I propose |
|---|---|---|---|
| R7-11 | blocker | True | Point 4. No function samples an old frame again. Each instant reads only the last frame, with the Clock as that frame had it (a new shared cell `showed`), and keeps the numbers of the last 4 frames that showed a word of the play. A frame after the release shows the tap row, so it has a word |
| R7-12 | blocker | True | Point 4: the tap row does not change, so each frame after the release has the light |
| R7-13 | blocker | True | Point 4: the tap row is the row of the frame that showed the word, also when the first row is empty |
| R7-09 | major | True | A play that is released goes when the row that it shows has no word: a patch that removed each of its fields leaves nothing to show |
| R7-05 | major | True | The count of a play that ends waits for the output: an `Owed` obligation counts only when a report of that output with a stamp at or after the end time came. A new shared cell has the stamp of the last report of each output |

## C. A slot with a play that lingers

| Break | Severity | True? | The change that I propose |
|---|---|---|---|
| R7-15 | blocker | True | Point 5. A `start` also ends each released play of the same pad in each other slot |
| R7-16 | blocker | True | Point 5: no list, so no full list. The refusal `slot` is the answer of `AGENTS.md`: refuse the command, never lose a state |

## D. The rule R8 of the desk

| Break | Severity | True? | The change that I propose |
|---|---|---|---|
| R7-08 | blocker | True | Point 6 |
| R7-10 | minor | True | The page said "memory only". It is memory and work: the count of an instant that reads the larger value. The numbers of the report go on the page: 2,513 and 2,723 for one receipt |

## E. The machine

| Break | Severity | True? | The change that I propose |
|---|---|---|---|
| R7-18 | major | True | A place of a held item that goes is tested against the zero of its old type. A new place gets the zero of its new type |
| R7-19 | major | True | The index of a count is refused at load when its type has a number that is more than 2⁶⁴ − 1 |
| R7-20 | major | True | The report queue takes only items of the port `output`. Each other item there is refused with `queue` |
| R7-21 | major | True | A record has the value of the item as it came, also for a shorter array and after a swap. The value that runs is apart |
| R7-22 | minor | True | The shared encoder of the tests gives no item to a place that the look does not use. The B16 test of round 6 runs with that encoder |

## Open

| Break | Options | Recommended |
|---|---|---|
| R7-17 | A: a limit on the page. One result for one frame of an output: `nobody-listens` only when no universe of the output has a listener. A tap for a universe with no listener is then `Carried`. The trace has each `send` (P4). B: one K7 output for each universe of an Art-Net output: up to 128 for one output, and each tap still owes each of them. C: the result has one part for each universe, and the Mixer says which universes a source wrote to: a new output of the Mixer | **A** for Phase 1. C is the full answer, and it is a change of the Mixer: Phase 2 |

## Machine results

`tests/round6.rs` has one regression for each machine break. Both directions of the old-zero test run. The trace test checks two different messages in a held bundle after a swap. B16 now sends the shared encoder’s look. All five tests failed before the changes.

## Report results

| Case | Evidence in the reference |
|---|---|
| 67 reports with commands full | `round6::b09`: the first wake takes 64. The next takes the last three in order. |
| No free frame box | `linger_law::no_box_skips`: four results wait for the queue. The fifth frame gets no box. The skip count is one. The four results precede removal. |
| Time of an event | The generated rig puts `t4` in both the report and its stamp. It cannot publish the result before `t4`. Example 6 uses the report queue. |
| Silence and busy writes | `round6::b08` checks silence on both sides of the deadline. A busy `take` proves the time; `not-called` does not. |
| Removal on the beat | `round6::r7_14`: a play starts in the removal instant. The count is one because it uses the old attachment. |
| Art-Net | R7-17 remains open. Option A reports by output for now. B and C remain options; no decision excludes a universe. See “Open”. |

The four boxes belong to the reference adapter. Phase 3 must test the adapters with actual devices. This reference test does not measure a device or a thread deadline.

## Slot results

| Case | Result |
|---|---|
| Wrong slot | `round6::r7_15`: another pad cannot displace a released play. A press of the same pad in another slot ends the old play. |
| All slots owe an output | `round6::r7_16`: both plays owe a UDP output its first frame. Its stay time is zero. The desk prepares growth. The trace contains `swap`, `start`, `frame` at one cutoff. Both channels show their expected bytes. |
| Show limit | With the same slots and no room to grow, the desk returns `show-play-limit` for the delay report. This is not an excused obligation. |

[Lead decision](https://github.com/abossard/bossylights/issues/519#issuecomment-7385913308): grow at the same cutoff instead of waiting for the stay time. The reference has no product desk or user interface.

## Tap row results

| Break | Test and result |
|---|---|
| R7-11 | `r7_11`: frame 2 had a gap. A plan edit then supplied 255 for seven frames. The delayed receipt of frame 2 did not end the tap. The receipt of frame 3 did. |
| R7-12 | `r7_12`: the released loop still offers 255 at 125 ms, in the gap of the running loop. At its deadline of 151 ms it offers nothing. |
| R7-13 | `r7_13`: the press row is empty. An empty wake shows 255 at 125 ms. The play ends before the next entry. Its row still gives 255 at 150 ms. No empty wake changed a cell. A separate test refuses a bundle before release. The row survives the refusal. |
| R7-09 | `r7_09`: the patch removes the only field. Release leaves no occupied slot or linger count. A later swap to less room succeeds. |
| R7-05 | `r7_05`: the play ends at 115.121 ms. The receipt of the write at 101 ms arrives at 150 ms. With or without an empty wake at 125 ms, zero stay gives count 0; 50 ms gives 1. |

All five tests failed before the changes. The four frame boxes do **not** put a limit of four wakes on a receipt. Each box keeps the offered bits of its frame. The queued receipt keeps those bits until the cutoff takes it. `first-rows` retains the first nonempty row across empty wakes, not just the last frame. Part B specifies its lifetime and part C gives its bound. Neither measure requires a wait on the output thread.

## R8 results

| Break | Evidence |
|---|---|
| R7-08 | `round6::r7_08`: the edit arrives before the receipt of the swap for less room. On refusal, the desk prepares the edit against the original program. On success, it uses the smaller program. In both cases the next frame moves from `255 0` to `0 255`. A different receipt or token releases no edit. |
| R7-10 | `round6::r7_10`: one play, one field, one live word. Only the room for the look words changes. Both receipts return the same byte and source tag. |

| Room for words | State and observed rows (integer places) | Bound on work memory (integer places) | Receipt (operations) | Receipt bound (operations) |
|---:|---:|---:|---:|---:|
| 1 | 241 | 2,402,551,150,272 | 1,694 | 979,181 |
| 16 | 271 | 2,407,389,635,352 | 1,859 | 980,111 |

The old rule prepared the edit against a shrink that failed. Its frame stayed at `255 0`. The old memory-only claim also failed. Neither the cost bound nor the receipt count measures elapsed time. Phase 2 still needs a tighter bound for work memory.

## Separate decision on held releases

[Lead, D150](https://github.com/abossard/bossylights/issues/519#issuecomment-7384042009): a release in a held bundle must run at its tag even if another item refuses the bundle. This decision is separate from the 22 breaks. Round 8 reviews `e266950d`, before this correction.

| D150 check | Result |
|---|---|
| At tag 50 | The machine rolls back the bundle and records its refusal. It runs the two owed releases in message order. It skips a duplicate and installs no new hold. The unrelated hold stays active. |
| Directed test (`part_2e::d150_a_refused_held_bundle_runs_only_its_owed_releases_at_the_tag`) | Before the change, channel 0 stayed at 200. After the change, the frame is `0 180`. A planted version that stopped after the first owed release gave 9 instead of 0. |
| Work bound (part C) | The bound includes the release calls after rollback, even when admission and the tag fall in the same wake. |
