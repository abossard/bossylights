# Phase 1, round 3: the answers (#519)

Round 3 is the last round of Phase 1. This page starts with the rule that round 2 left open. The answers to the report of round 3 come after it.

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
