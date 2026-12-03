# Phase 1, round 3: the answers (#519)

Round 3 is the last round of Phase 1. This page starts with the rule that round 2 left open. The answers to the report of round 3 come after it: 20 of 24 corrected at the time of the round. The other 4 (B08, B16, B18, B21) are corrected in part 2E, on 3 Dec: each is option A, by the decision of the lead.

To run each scenario of this page:

`cd docs/design/vm/reference && CARGO_TARGET_DIR=/tmp/519-reference-target cargo run --example run -- ../rounds/phase-1-round-3.md`

## B10 of round 2: an item with a field number that arrives after a patch swap

```mermaid
flowchart LR
  IT["Item with an offer<br/>for field number k"] --> Q{"Does the patch in force<br/>have the number k?"}
  Q -- yes --> SAME["The offer is for field k<br/>also on other channels"]
  Q -- no --> REF["Refused, reason: field<br/>counted, in the trace"]
  SW["A patch swap"] -. "changes no number,<br/>uses no removed number again" .-> Q
```

Round 2 gave a swap a field map: `(fields (old new) (old gone))`. So a number could name another field after a swap, and an item that was made before the swap could go to the wrong field. The page had no rule for that item ("Not checked" of round 2).

Guidance of the lead (3 Dec, from `AGENTS.md`: no invalid state, refuse the command): an item that names a field that the new patch still has applies to it. An item that names a field that the new patch removed is refused with a reason and counted. It is never applied to another field.

| | Round 2 | Now |
|---|---|---|
| A field number | a place in the patch: 0 to the number of fields − 1, no gap | the identity of the field: 0 to 9,223,372,036,854,775,806, with gaps |
| A swap | a field map gives a field a new number | no field map. The same number is the same field. The patch can give it other channels |
| A removed number | free for another field | not used again: `(next h)` of the patch does not go down, and a new field gets `next` of the old patch or more |
| An item that arrives after the swap | no rule | the patch in force has the number: applied to that field. Not: refused, reason `field`, counted |
| A refusal | a word and a count | and one reason word in the trace record |

| Choice | For | Against |
|---|---|---|
| **A number is the identity (taken)** | the machine needs no fact about the sender. One rule for a late item, for an item that is too early, and for a number that was never there. The engine of today has the same idea: a grab names the field of a light, not an address (`rig/src/table.rs`) | the preparation of a patch must keep the number of each field, off the tick. Phase 2 needs a table from a number to a place |
| Each entry states the patch for which it was made, and the machine keeps the field maps | the numbers stay small | the machine needs each map from each patch that can still have an entry in a queue. That number has no bound: a wake can leave an entry in its queue (K4). A limit refuses a press for a field that is still there |
| Refuse each item of an older patch | simple | it refuses a press for a field that the new patch still has. The guidance forbids that |

Where the rule is: [semantics.md](../semantics.md), part V (the field type), part P (`field`, `next`), part F ("A field number from outside", "The reason", "An owed release"), S2, S6, part X.

| Case | Rule | The scenario below |
|---|---|---|
| The item names a field that the new patch has | applied to that field, on its new channels | field 0 moved to channel 2: the item gives `(2 255 0)` |
| The item names a field that the new patch removed | refused, reason `field`, counted. The channel that the field had is not touched, also when a new field has it | `(3 2 refused-item field)`, channel 1 stays 0 |
| A new patch uses a removed number again | the preparation refuses the swap | `again`: refused, `next` |
| A new patch has a lower `next` | the preparation refuses the swap | `low`: refused, `next` |
| A bundle with one such item | refused whole, reason `field` | `(3 5 refused-bundle field)` |
| The item names a field of a patch that is not yet in force | refused, reason `field` | the second machine |
| The value is wrong in another part too | reason `value` | `(3 2 refused-item value)` |
| A bundle that the machine held before the swap | it stays whole: the offer for the field that is gone is a gap (S6) | the third machine, wake 30 |
| A release that the engine owes, with a field that is gone | never refused (K4). It is named by the value that its hold stated. It runs with a gap | wake 40: `(owed 0)`, 0 refused |
| The same item when nothing is owed | refused, reason `field` | wake 50 |

Program `a` has field 0 on channel 0 and field 1 on channel 1. Program `b` moves field 0 to channel 2, removes field 1, and puts the new field 2 on channel 1. The port `grab` takes an offer, and the cell `o` keeps it.

```scenario
(program a (patch (space 3) (channel 0 0 0) (channel 1 0 0) (channel 2 0 0) (field 0 byte 0 fades latest (follows)) (field 1 byte 1 fades latest (follows)))
  (type s (variant (silent) (sounds (rec (rank (int 0 2)) (order (int 0 9)) (offers (arr 1 offer))))))
  (port grab offer)
  (block k (cell o offer (tag offer gap)) (on grab v (set o v)))
  (result (rec (sources (arr (tag s sounds (rec (rank 2) (order 1) (offers (arr (cell k o))))))) (raw (arr (tag raw free))) (master 255) (blackout false) (identify (arr (tag offer gap))))))
(program b (patch (space 3) (next 3) (channel 0 0 0) (channel 1 0 0) (channel 2 0 0) (field 0 byte 2 fades latest (follows)) (field 2 byte 1 fades latest (follows)))
  (type s (variant (silent) (sounds (rec (rank (int 0 2)) (order (int 0 9)) (offers (arr 1 offer))))))
  (port grab offer)
  (block k (cell o offer (tag offer gap)) (on grab v (set o v)))
  (result (rec (sources (arr (tag s sounds (rec (rank 2) (order 1) (offers (arr (cell k o))))))) (raw (arr (tag raw free))) (master 255) (blackout false) (identify (arr (tag offer gap))))))
(program again (patch (space 3) (next 3) (channel 0 0 0) (channel 1 0 0) (channel 2 0 0) (field 0 byte 2 fades latest (follows)) (field 1 byte 1 fades latest (follows)) (field 2 byte 1 fades latest (follows)))
  (type s (variant (silent) (sounds (rec (rank (int 0 2)) (order (int 0 9)) (offers (arr 1 offer))))))
  (port grab offer)
  (block k (cell o offer (tag offer gap)) (on grab v (set o v)))
  (result (rec (sources (arr (tag s sounds (rec (rank 2) (order 1) (offers (arr (cell k o))))))) (raw (arr (tag raw free))) (master 255) (blackout false) (identify (arr (tag offer gap))))))
(program low (patch (space 3) (channel 0 0 0) (channel 1 0 0) (channel 2 0 0) (field 0 byte 2 fades latest (follows)))
  (type s (variant (silent) (sounds (rec (rank (int 0 2)) (order (int 0 9)) (offers (arr 1 offer))))))
  (port grab offer)
  (block k (cell o offer (tag offer gap)) (on grab v (set o v)))
  (result (rec (sources (arr (tag s sounds (rec (rank 2) (order 1) (offers (arr (cell k o))))))) (raw (arr (tag raw free))) (master 255) (blackout false) (identify (arr (tag offer gap))))))
(start a)
(wake 10 (queue 3 (item 5 grab (tag word (rec (field 1) (value 65280))))))
(frame (0 0 rest) (1 255 0) (2 0 rest))
(wake 20 (queue 2 (swap 15 1 a b (k o keep)))
  (queue 3 (item 16 grab (tag word (rec (field 1) (value 32768))))))
(trace (2 1 swap) (3 2 refused-item field) (frame))
(count refused-item 1)
(cell k o (tag gap))
(frame (0 0 rest) (1 0 rest) (2 0 rest))
(wake 30 (queue 3 (item 25 grab (tag word (rec (field 0) (value 65280))))))
(trace (3 3 grab) (frame))
(frame (0 0 rest) (1 0 rest) (2 255 0))
(prepare-refused next again (k o keep))
(prepare-refused next low (k o keep))
(wake 40 (queue 3 (item 35 grab (tag word (rec (field 2) (value 16384))))))
(frame (0 0 rest) (1 64 0) (2 0 rest))
(wake 50 (queue 3 (bundle 45 now (grab (tag word (rec (field 2) (value 0)))) (grab (tag word (rec (field 1) (value 65280)))))))
(trace (3 5 refused-bundle field) (frame))
(count refused-bundle 1)
(cell k o (tag word (rec (field 2) (value 16384))))

(start a)
(wake 10 (queue 3 (item 5 grab (tag word (rec (field 2) (value 65280)))) (item 6 grab (tag word (rec (field 2) (value 70000))))))
(trace (3 1 refused-item field) (3 2 refused-item value) (frame))
(frame (0 0 rest) (1 0 rest) (2 0 rest))

(start a)
(wake 10 (queue 3
  (item 4 grab (tag word (rec (field 1) (value 65280))) (owes grab (tag word (rec (field 1) (value 0)))))
  (bundle 5 30 (grab (tag word (rec (field 1) (value 32768)))))))
(owed 1) (count held 1)
(frame (0 0 rest) (1 255 0) (2 0 rest))
(wake 20 (queue 2 (swap 15 1 a b (k o keep))))
(reports (1 runs)) (owed 1)
(cell k o (tag gap))
(wake 30)
(trace (3 2 grab) (frame))
(cell k o (tag gap))
(frame (0 0 rest) (1 0 rest) (2 0 rest))
(wake 40 (queue 3 (item 35 grab (tag word (rec (field 1) (value 0))))))
(trace (3 3 grab) (frame))
(owed 0) (count refused-item 0)
(wake 50 (queue 3 (item 45 grab (tag word (rec (field 1) (value 0))))))
(trace (3 4 refused-item field) (frame))
(count refused-item 1)
```

## Tests

| Test | States | A wrong version that it finds |
|---|---|---|
| `tests/page.rs`, `each_scenario_of_round_3_is_true` | the scenario above | 6 of 6: a removed number is used again; `next` goes down; the reason is `value` for a field that is gone; the owed release is named by the value after the swap; a held item keeps a field that is gone; the page states a false reason |
| `tests/round3.rs`, `an_item_reaches_its_own_field_or_nothing` | law L12 on 300 generated chains of 10 patches. A patch keeps fields, moves them to other channels, removes them and brings new ones. Some patches are wrong. After each swap an item comes for each number that a patch had, and for two numbers that no patch had | the first two wrong versions, at seed 0 and at seed 6. The cases have more than 100 refused swaps, more than 100 moved fields and more than 1,000 items for a field that is gone |

The reference has 21 tests, and all pass. `cargo clippy` has 0 findings. The Mixer still gives the bytes of `engine_core::frame` on 20,000 cases.

## What follows from the rule

| Fact | Where it goes |
|---|---|
| A bundle that the machine held before the swap is not refused: the offer for the field that is gone is a gap. The guidance of the lead names an item that arrives. This is the S6 rule of round 2, kept | **decided** (the lead, 3 Dec): as written. The bundle runs with a gap for the field that is gone |
| The engine owes a release, and a swap removed a field that the release names: the release is not refused, because K4 says "never refused". It runs with a gap | **decided** (the lead, 3 Dec, D150): as written. A release is never refused |
| The type `offer` has the tag `word` also in a patch with no field. So the reason is `field` there too, and a swap from a patch with no field can keep a cell of an offer. No stated count changed | part P |
| At a shared address, step 5 of the Mixer takes the field with the lower number first. A field that comes back has a higher number. The engine of today has one policy for each channel, so no byte of a patch of today depends on that order | part M, step 5 |
| Each item that arrives needs a check of its field numbers: one read for each number, in a table from a number to a place | Phase 2. The count of an instant does not have it |
| Which part of the engine keeps the table from a fixture to its field numbers, and how an adapter reads it | part 2 and Phase 2 |

## Round 3: the answers

Breaker: GPT 6.2 Astra on `62b8f339`. Report: `crew/reports/519-p1-r3-astra.md`. 24 breaks: 5 blockers, 16 major, 3 minor.

| | Breaks |
|---|---|
| All | 24 |
| Corrected, with a scenario that the runner runs | 20 |
| Partly | 1 (B18) |
| Open | 3 (B08, B16, B21) |

| # | Was | Answer | The change | What the runner says |
|---|---|---|---|---|
| B01 | blocker | Corrected | A channel that two fields with different `follows` have is written by no modifier: not by Master or a virtual dimmer (step 5), not by Blackout (step 7) | Part M, step 5. Dimmer and haze on one byte under Blackout: `(0 0 rest)`. The dimmer alone: 255 |
| B02 | major | Corrected | Identify writes a word whole or not at all | Step 6. `(0 0 rest) (1 17 rest)` |
| B03 | blocker | Corrected | A call counts 1 for each parameter. So each name is in the bound, and `work` covers the names | Part E. 40 parameters of 64 integers: the instant runs, no `LAW` |
| B04 | blocker | Corrected | A program that a swap brought takes no step at the next swap when it ran no instant of an entry. A frame does not count | S3. Round 2 page, B12: `x` is 0 with one wake and with two |
| B05 | major | Corrected | Late is by the turn: the time, then the place of the queue | Part F, step 5. `(count late 1)`, `(3 1 late)` |
| B06 | major | Corrected | The same rule: a bundle that comes to the store after a later turn is late | `(3 1 late) (3 1 refused-bundle store)` |
| B07 | blocker | Corrected, by `6ed7e278` | An owed release is named by the value that its hold stated. It runs with a gap for a field that is gone | "B10 of round 2" above: wake 40, `(owed 0)` |
| B08 | major | Corrected in part 2E | A bundle member with `owes`, and a release in a bundle | `tests/part_2e.rs`, `b08_...` |
| B09 | major | Corrected | Each part of a record or of an array whose old value fits its new type stays | Part S. Master 73 stays, the level goes to 100 |
| B10 | blocker | Corrected, by `6ed7e278` | No field map. A cell with an integer in the place of a field: the program that does not have that number is refused at load | `refused: ... outside the type` |
| B11 | major | Corrected | `[...]` does not match `/` | `(3 1 refused-item port)` |
| B12 | major | Corrected | `//` of OSC 1.1 | `//set` gives 17 |
| B13 | major | Corrected | A place of the store is for a message, not for a matched port | 1 place, `/desk/*`: held, then 17 |
| B14 | major | Corrected | In a bundle, a message that no port matches calls nothing. The trace has `unmapped` | `(3 1 unmapped) (3 1 /desk/set)`, 17 |
| B15 | major | Corrected | The store is counted as it is at the turn | `(3 1 refused-bundle store) (4 1 level)` |
| B16 | major | Corrected in part 2E | The tag as it was written and t1 in each trace record | `tests/part_2e.rs`, `b16_...` |
| B17 | major | Corrected | A packet that the adapter refused is an entry: a serial, no place, a record with the reason `packet` | `(3 1 refused-bundle packet) (3 2 level)` |
| B18 | major | Corrected in part 2E | The record of a refusal counts 1 + the integers that the check read. Part C has the term, the reference checks the count of each wake against its bound, and a scenario states the count | `tests/part_2e.rs`, `b18_...` |
| B19 | minor | Corrected, by `6ed7e278` | A swap has no `fields` form | a block with the name `fields` keeps its cell |
| B20 | minor | Corrected | `(space 0)` and a second `(space ...)` are refused | 2 lines |
| B21 | major | Corrected in part 2E | The program queue has 2 places, and a publish call that finds both taken is refused at the call | `tests/part_2e.rs`, `b21_...` |
| B22 | minor | Corrected | A swap that is not in the program queue has no receipt: its report has the receipt 0 | `(0 7 refused) (1 7 runs)` |
| B23 | major | Corrected | A shared byte has one policy at stage (c): that of the field with the lowest number | `(0 255 1)` |
| B24 | major | Corrected | At most 65,533 sources: the tag of a channel has two bytes | refused at load. Round 1 page, B25: 65,533 sources |

## Open at the time of the round

Each row is built now, with option A: [semantics.md](../semantics.md), "Part 2E". One sentence of B08 changed there: a release in a scheduled bundle is taken when the bundle runs, not when the bundle is accepted.

| # | Options | Recommended |
|---|---|---|
| B08 | A: a bundle member can state `owes`. The bundle is taken with each release, or not at all. A release in a bundle frees its place when the bundle is admitted: from then the held item is the obligation, and S2 keeps it. B: no hold in a bundle | **A**: full functionality. It needs a third part in each item of `Entry::Bundle` and in `lower` of `scenario.rs` |
| B16 | A: each entry has t1 of the adapter and the tag as it was written. The machine copies both to each record and reads neither. B: the adapter keeps them in a log of its own, with the queue and the serial | **A**: one trace (P4) |
| B18 | Add to the bound of a wake, in part C: for each of the 256 places, 1 + the size of the largest port type, also when the entry is refused. Add a scenario word that states the count of a record of a refusal | do it |
| B21 | A: the program queue has 2 places. A publish call when both are taken is refused at the call, off the tick, with no receipt. B: the preparation joins the maps of the swaps that wait | **A**: K5 stays true as it is written, and the tick has a fixed bound. The reference refuses a third swap of a wake with `INPUT` |

## Not checked

- No wrong version of the machine or of the Mixer was run against the scenarios B01 to B24 below.
- The read checker was not run on this part.
- `contract.md` does not have the changes of round 3 (K4: a place is for a message; K5: the receipt 0; N5: `unmapped`).
- Part C of `semantics.md` still has the old count of a call in its text for `work`; the table of part E has the new one.

## The scenarios

### B01

```scenario
(program haze (patch (space 1) (channel 0 0 255) (field 0 byte 0 fades latest (follows 0 1)) (field 1 byte 0 jumps latest (follows)))
  (type s (variant (silent) (sounds (rec (rank (int 0 2)) (order (int 0 9)) (offers (arr 1 offer)))))) 
  
  (result (rec (sources (arr (tag s silent))) (raw (arr (tag raw free))) (master 255) (blackout true) (identify (arr (tag offer gap))))))
(program alone (patch (space 1) (channel 0 0 255) (field 0 byte 0 fades latest (follows 0 1)))
  (type s (variant (silent) (sounds (rec (rank (int 0 2)) (order (int 0 9)) (offers (arr 1 offer)))))) 
  
  (result (rec (sources (arr (tag s silent))) (raw (arr (tag raw free))) (master 255) (blackout true) (identify (arr (tag offer gap))))))
(start haze) (wake 1) (frame (0 0 rest))
(start alone) (wake 1) (frame (0 255 rest))
```

### B02

```scenario
(program w (patch (space 2) (channel 0 0 0) (channel 1 17 0) (field 0 word 0 1 fades latest (follows) identify) (field 1 byte 1 jumps latest (follows)))
  (type s (variant (silent) (sounds (rec (rank (int 0 2)) (order (int 0 9)) (offers (arr 1 offer)))))) 
  
  (result (rec (sources (arr (tag s silent))) (raw (arr (tag raw free))) (master 255) (blackout false) (identify (arr (tag offer word (rec (field 0) (value 43981))))))))
(start w) (wake 1) (frame (0 0 rest) (1 17 rest))
```

### B03

```scenario
(program a (patch (space 1))
  (type s (variant (silent) (sounds (rec (rank (int 0 2)) (order (int 0 9)) (offers (arr 1 offer)))))) (fn f ((x0 (arr 64 (int 0 9))) (x1 (arr 64 (int 0 9))) (x2 (arr 64 (int 0 9))) (x3 (arr 64 (int 0 9))) (x4 (arr 64 (int 0 9))) (x5 (arr 64 (int 0 9))) (x6 (arr 64 (int 0 9))) (x7 (arr 64 (int 0 9))) (x8 (arr 64 (int 0 9))) (x9 (arr 64 (int 0 9))) (x10 (arr 64 (int 0 9))) (x11 (arr 64 (int 0 9))) (x12 (arr 64 (int 0 9))) (x13 (arr 64 (int 0 9))) (x14 (arr 64 (int 0 9))) (x15 (arr 64 (int 0 9))) (x16 (arr 64 (int 0 9))) (x17 (arr 64 (int 0 9))) (x18 (arr 64 (int 0 9))) (x19 (arr 64 (int 0 9))) (x20 (arr 64 (int 0 9))) (x21 (arr 64 (int 0 9))) (x22 (arr 64 (int 0 9))) (x23 (arr 64 (int 0 9))) (x24 (arr 64 (int 0 9))) (x25 (arr 64 (int 0 9))) (x26 (arr 64 (int 0 9))) (x27 (arr 64 (int 0 9))) (x28 (arr 64 (int 0 9))) (x29 (arr 64 (int 0 9))) (x30 (arr 64 (int 0 9))) (x31 (arr 64 (int 0 9))) (x32 (arr 64 (int 0 9))) (x33 (arr 64 (int 0 9))) (x34 (arr 64 (int 0 9))) (x35 (arr 64 (int 0 9))) (x36 (arr 64 (int 0 9))) (x37 (arr 64 (int 0 9))) (x38 (arr 64 (int 0 9))) (x39 (arr 64 (int 0 9)))) (int 0 9) 0) (port p (arr 64 (int 0 9)))
  (block k (cell c (int 0 9) 0) (on p v (set c (call f v v v v v v v v v v v v v v v v v v v v v v v v v v v v v v v v v v v v v v v v))))
  (result (rec (sources (arr (tag s silent))) (raw (arr (tag raw free))) (master 255) (blackout false) (identify (arr (tag offer gap))))))
(start a) (wake 1 (queue 3 (item 1 p (arr 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0)))) (cell k c 0)
```

### B05

```scenario
(program fader (patch (space 1) (channel 0 0 0) (field 0 byte 0 fades latest (follows 0 1)))
  (type s (variant (silent) (sounds (rec (rank (int 0 2)) (order (int 0 9)) (offers (arr 1 offer)))))) 
  (port level (int 0 255)) (block desk (cell level (int 0 255) 0) (on level x (set level x)))
  (result (rec (sources (arr (tag s sounds (rec (rank 2) (order 1) (offers (arr (tag offer word (rec (field 0) (value (* 256 (cell desk level))))))))))) (raw (arr (tag raw free))) (master 255) (blackout false) (identify (arr (tag offer gap))))))
(start fader)
(wake 20 (queue 4 (item 10 level 22)))
(wake 30 (queue 3 (item 10 level 11)))
(count late 1) (trace (3 1 late) (3 1 level) (frame))
```

### B06

```scenario
(program fader (patch (space 1) (channel 0 0 0) (field 0 byte 0 fades latest (follows 0 1)))
  (type s (variant (silent) (sounds (rec (rank (int 0 2)) (order (int 0 9)) (offers (arr 1 offer)))))) 
  (port level (int 0 255)) (block desk (cell level (int 0 255) 0) (on level x (set level x)))
  (result (rec (sources (arr (tag s sounds (rec (rank 2) (order 1) (offers (arr (tag offer word (rec (field 0) (value (* 256 (cell desk level))))))))))) (raw (arr (tag raw free))) (master 255) (blackout false) (identify (arr (tag offer gap))))))
(start fader 1)
(wake 20 (queue 4 (bundle 8 25 (level 22))))
(wake 30 (queue 3 (bundle 2 25 (level 11))))
(count late 1) (trace (3 1 late) (3 1 refused-bundle store) (4 1 level) (frame))
```

### B09

```scenario
(program a (patch (space 1) (channel 0 255 0) (field 0 byte 0 fades latest (follows 0)))
  (type s (variant (silent) (sounds (rec (rank (int 0 2)) (order (int 0 9)) (offers (arr 1 offer)))))) 
  (block desk (cell d (rec (master (int 0 255)) (level (int 0 255))) (rec (master 73) (level 200))))
  (result (rec (sources (arr (tag s silent))) (raw (arr (tag raw free))) (master (get (cell desk d) master)) (blackout false) (identify (arr (tag offer gap))))))
(program b (patch (space 1) (channel 0 255 0) (field 0 byte 0 fades latest (follows 0)))
  (type s (variant (silent) (sounds (rec (rank (int 0 2)) (order (int 0 9)) (offers (arr 1 offer)))))) 
  (block desk (cell d (rec (master (int 0 255)) (level (int 0 100))) (rec (master 0) (level 0))))
  (result (rec (sources (arr (tag s silent))) (raw (arr (tag raw free))) (master (get (cell desk d) master)) (blackout false) (identify (arr (tag offer gap))))))
(start a) (wake 1) (frame (0 73 rest))
(wake 2 (queue 2 (swap 2 1 a b (desk d (convert (rec (master 0) (level 100)))))))
(cell desk d (rec (master 73) (level 100))) (frame (0 73 rest))
```

### B10

```scenario
(program a (patch (space 2) (channel 0 0 0) (channel 1 0 0) (field 0 byte 0 fades latest (follows)))
  (type s (variant (silent) (sounds (rec (rank (int 0 2)) (order (int 0 9)) (offers (arr 1 offer)))))) (type o2 (variant (gap) (word (rec (field (int 0 0)) (value (int 0 65535))))))
  (block k (cell o o2 (tag o2 word (rec (field 0) (value 65280)))))
  (result (rec (sources (arr (tag s sounds (rec (rank 2) (order 1) (offers (arr (cell k o))))))) (raw (arr (tag raw free))) (master 255) (blackout false) (identify (arr (tag offer gap))))))
(start a) (wake 1) (frame (0 255 0))
(refused outside (program b (patch (space 2) (next 2) (channel 0 0 0) (channel 1 0 0) (field 1 byte 1 fades latest (follows)))
  (type s (variant (silent) (sounds (rec (rank (int 0 2)) (order (int 0 9)) (offers (arr 1 offer)))))) (type o2 (variant (gap) (word (rec (field (int 0 0)) (value (int 0 65535))))))
  (block k (cell o o2 (tag o2 word (rec (field 0) (value 65280)))))
  (result (rec (sources (arr (tag s sounds (rec (rank 2) (order 1) (offers (arr (cell k o))))))) (raw (arr (tag raw free))) (master 255) (blackout false) (identify (arr (tag offer gap)))))))
```

### B11

```scenario
(program osc (patch (space 1) (channel 0 0 0) (field 0 byte 0 fades latest (follows 0 1)))
  (type s (variant (silent) (sounds (rec (rank (int 0 2)) (order (int 0 9)) (offers (arr 1 offer)))))) 
  (port /desk/set (int 0 255)) (port /desk/clear (int 0 255)) (block desk (cell level (int 0 255) 0) (on /desk/set x (set level x)) (on /desk/clear x (set level 0)))
  (result (rec (sources (arr (tag s sounds (rec (rank 2) (order 1) (offers (arr (tag offer word (rec (field 0) (value (* 256 (cell desk level))))))))))) (raw (arr (tag raw free))) (master 255) (blackout false) (identify (arr (tag offer gap))))))
(start osc)
(wake 10 (queue 3 (item 5 /desk[!x]set 17)))
(trace (3 1 refused-item port) (frame)) (frame (0 0 0))
```

### B12

```scenario
(program osc (patch (space 1) (channel 0 0 0) (field 0 byte 0 fades latest (follows 0 1)))
  (type s (variant (silent) (sounds (rec (rank (int 0 2)) (order (int 0 9)) (offers (arr 1 offer)))))) 
  (port /desk/set (int 0 255)) (port /desk/clear (int 0 255)) (block desk (cell level (int 0 255) 0) (on /desk/set x (set level x)) (on /desk/clear x (set level 0)))
  (result (rec (sources (arr (tag s sounds (rec (rank 2) (order 1) (offers (arr (tag offer word (rec (field 0) (value (* 256 (cell desk level))))))))))) (raw (arr (tag raw free))) (master 255) (blackout false) (identify (arr (tag offer gap))))))
(start osc)
(wake 10 (queue 3 (item 5 //set 17)))
(frame (0 17 0))
```

### B13

```scenario
(program osc (patch (space 1) (channel 0 0 0) (field 0 byte 0 fades latest (follows 0 1)))
  (type s (variant (silent) (sounds (rec (rank (int 0 2)) (order (int 0 9)) (offers (arr 1 offer)))))) 
  (port /desk/set (int 0 255)) (port /desk/clear (int 0 255)) (block desk (cell level (int 0 255) 0) (on /desk/set x (set level x)) (on /desk/clear x (set level 0)))
  (result (rec (sources (arr (tag s sounds (rec (rank 2) (order 1) (offers (arr (tag offer word (rec (field 0) (value (* 256 (cell desk level))))))))))) (raw (arr (tag raw free))) (master 255) (blackout false) (identify (arr (tag offer gap))))))
(start osc 1)
(wake 5 (queue 3 (bundle 1 10 (/desk/* 17))))
(count held 1) (count refused-bundle 0)
(wake 10) (frame (0 17 0))
```

### B14

```scenario
(program osc (patch (space 1) (channel 0 0 0) (field 0 byte 0 fades latest (follows 0 1)))
  (type s (variant (silent) (sounds (rec (rank (int 0 2)) (order (int 0 9)) (offers (arr 1 offer)))))) 
  (port /desk/set (int 0 255)) (port /desk/clear (int 0 255)) (block desk (cell level (int 0 255) 0) (on /desk/set x (set level x)) (on /desk/clear x (set level 0)))
  (result (rec (sources (arr (tag s sounds (rec (rank 2) (order 1) (offers (arr (tag offer word (rec (field 0) (value (* 256 (cell desk level))))))))))) (raw (arr (tag raw free))) (master 255) (blackout false) (identify (arr (tag offer gap))))))
(start osc)
(wake 5 (queue 3 (bundle 1 now (/desk/set 17) (/unused 17))))
(trace (3 1 unmapped) (3 1 /desk/set) (frame)) (frame (0 17 0)) (count refused-bundle 0)
```

### B15

```scenario
(program fader (patch (space 1) (channel 0 0 0) (field 0 byte 0 fades latest (follows 0 1)))
  (type s (variant (silent) (sounds (rec (rank (int 0 2)) (order (int 0 9)) (offers (arr 1 offer)))))) 
  (port level (int 0 255)) (block desk (cell level (int 0 255) 0) (on level x (set level x)))
  (result (rec (sources (arr (tag s sounds (rec (rank 2) (order 1) (offers (arr (tag offer word (rec (field 0) (value (* 256 (cell desk level))))))))))) (raw (arr (tag raw free))) (master 255) (blackout false) (identify (arr (tag offer gap))))))
(start fader 1)
(wake 5 (queue 4 (bundle 1 10 (level 1))))
(wake 10 (queue 3 (bundle 10 20 (level 2))))
(trace (3 1 refused-bundle store) (4 1 level) (frame))
```

### B17

```scenario
(program fader (patch (space 1) (channel 0 0 0) (field 0 byte 0 fades latest (follows 0 1)))
  (type s (variant (silent) (sounds (rec (rank (int 0 2)) (order (int 0 9)) (offers (arr 1 offer)))))) 
  (port level (int 0 255)) (block desk (cell level (int 0 255) 0) (on level x (set level x)))
  (result (rec (sources (arr (tag s sounds (rec (rank 2) (order 1) (offers (arr (tag offer word (rec (field 0) (value (* 256 (cell desk level))))))))))) (raw (arr (tag raw free))) (master 255) (blackout false) (identify (arr (tag offer gap))))))
(start fader)
(wake 10 (queue 3 (bundle 1 7 (bundle 6 (level 1))) (item 2 level 5)))
(trace (3 1 refused-bundle packet) (3 2 level) (frame)) (count refused-bundle 1)
```

### B19

```scenario
(program a (patch (space 1))
  (type s (variant (silent) (sounds (rec (rank (int 0 2)) (order (int 0 9)) (offers (arr 1 offer)))))) 
  (block fields (cell x (int 0 9) 4))
  (result (rec (sources (arr (tag s silent))) (raw (arr (tag raw free))) (master 255) (blackout false) (identify (arr (tag offer gap))))))
(start a) (wake 1)
(wake 2 (queue 2 (swap 2 1 a a (fields x keep))))
(reports (1 runs)) (cell fields x 4)
```

### B20

```scenario
(refused space (program p (patch (space 0) (channel 3 0 0) (space 3))
  (type s (variant (silent) (sounds (rec (rank (int 0 2)) (order (int 0 9)) (offers (arr 1 offer)))))) 
  
  (result (rec (sources (arr (tag s silent))) (raw (arr (tag raw free))) (master 255) (blackout false) (identify (arr (tag offer gap)))))))
(refused part (program q (patch (space 1) (space 3))
  (type s (variant (silent) (sounds (rec (rank (int 0 2)) (order (int 0 9)) (offers (arr 1 offer)))))) 
  
  (result (rec (sources (arr (tag s silent))) (raw (arr (tag raw free))) (master 255) (blackout false) (identify (arr (tag offer gap)))))))
```

### B22

```scenario
(program a (patch (space 1))
  (type s (variant (silent) (sounds (rec (rank (int 0 2)) (order (int 0 9)) (offers (arr 1 offer)))))) 
  
  (result (rec (sources (arr (tag s silent))) (raw (arr (tag raw free))) (master 255) (blackout false) (identify (arr (tag offer gap))))))
(program b (patch (space 1))
  (type s (variant (silent) (sounds (rec (rank (int 0 2)) (order (int 0 9)) (offers (arr 1 offer)))))) 
  
  (result (rec (sources (arr (tag s silent))) (raw (arr (tag raw free))) (master 255) (blackout false) (identify (arr (tag offer gap))))))
(start a) (wake 1)
(wake 2 (queue 2 (swap 2 7 a b)) (queue 3 (swap 2 7 a b)))
(receipts (0 7 refused) (1 7 runs))
```

### B23

```scenario
(program a (patch (space 1) (channel 0 0 0) (field 0 byte 0 fades highest (follows)) (field 1 byte 0 fades latest (follows)))
  (type s (variant (silent) (sounds (rec (rank (int 0 2)) (order (int 0 9)) (offers (arr 1 offer)))))) 
  
  (result (rec (sources (arr (tag s sounds (rec (rank 2) (order 1) (offers (arr (tag offer word (rec (field 0) (value 256))))))) (tag s sounds (rec (rank 2) (order 2) (offers (arr (tag offer word (rec (field 1) (value 65280))))))))) (raw (arr (tag raw free))) (master 255) (blackout false) (identify (arr (tag offer gap))))))
(start a) (wake 1) (frame (0 255 1))
```

### B24

```scenario
(refused sources (program p (patch (space 1))
  (type s (variant (silent) (sounds (rec (rank (int 0 2)) (order (int 0 9)) (offers (arr 1 offer)))))) 
  
  (result (rec (sources (build i 65534 (tag s silent))) (raw (arr (tag raw free))) (master 255) (blackout false) (identify (arr (tag offer gap)))))))
```
