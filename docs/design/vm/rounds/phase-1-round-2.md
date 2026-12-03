# Phase 1, round 2: the answers (#519)

Round 2 of Phase 1 had one breaker: GPT 6.2 Astra, on commit `09f64acf`, part 1 of 2 of [semantics.md](../semantics.md). It said BROKEN, with 26 breaks: 8 blockers, 16 major, 2 minor. This page has one answer for each break. Each break but B13 has a scenario here that the runner runs: `reference/tests/page.rs` reads this page. B13 has a test in `reference/tests/round2.rs`.

| | Breaks |
|---|---|
| All | 26 |
| Corrected: the page and the runner changed, and the runner agrees | 26 |
| Refuted | 0 |

Round 3 changed 2 scenario lines of this page: B12 has `x` 0 also with two wakes, because a frame does not make the step of the next swap (round 3, B04). B24 has a wrong value, not a port that is not there (round 3, B14). The work before round 3 changed the answer and the scenario of B10 on this page ([phase-1-round-3.md](phase-1-round-3.md), "B10 of round 2"): the field map is gone, and a field number is the identity of the field.

Report: `crew/reports/519-p1-r2-astra.md`. I counted 26 rows against the verdict. Each of the 26 cases failed on `a604e7d3` as the report says, before the change.

To run each scenario of this page:

`cd docs/design/vm/reference && CARGO_TARGET_DIR=/tmp/519-reference-target cargo run --example run -- ../rounds/phase-1-round-2.md`

## What changed in the model

| Change | Before | Now | Breaks |
|---|---|---|---|
| The order of a wake | each entry was admitted first, then each one ran | one order for an arrival and for a due bundle | B01, B02, B24 |
| The store | a bundle with no item took no place; a bundle was checked when it ran | one place at least; checked when it arrives | B04, B24 |
| The arrival of a queue | started again in each wake | stays from wake to wake | B06 |
| The times | `sent`, `at`, `wake` | and `shown`, the time of the last frame | B08 |
| L2 | for each input | when no entry is late; a late entry is counted | B07 |
| An owed release | not in the machine | kept with its hold; a swap cannot refuse it | B03 |
| The map of a swap | `convert` had to name the old cell | a value that fits stays; a field number that is the same field in each patch (changed before round 3: no field map); no step of a program that was not used | B09, B10, B12 |
| A swap | a token; no work bound of its own | a receipt and a token; its own bound and work memory | B20, B22 |
| The patch types | a field was an integer; a raw hold had an index to `n` + 7 | a field type; a channel of the space or the slot of a dimmer; numbers to 2³² − 1 | B10, B11, B13, B18 |
| The Mixer | one key for each offer; fields in turn; Identify for each marked field | three stages; from the bytes after step 4; not on a shared channel without the mark, not under Blackout | B14 to B17 |
| The trace | instants only | and each refusal, held bundle and late entry, with queue and serial | B21 |
| A pattern | not in the machine | matched ports in the byte order of their names | B23 |
| The loader | | `(space n)` first; no port with the name of a trace word; `let` counts 1 | B19, B25, B26 |

Not a break, from the notes of the report: `contract.md` said that Q9 and Q10 were open. Both rows have the decision of the lead now (3 Dec, A and A).

## The answers

| # | Was | Answer | The change | Where, and what the runner says |
|---|---|---|---|---|
| B01 | blocker | Corrected | A wake has one order for each thing that happens: an entry arrives at its arrival, and a held bundle is due at its tag. A swap sees the store as it is at its place in that order. A bundle that arrives after the swap is checked against the new program | Part F, steps 2 to 5; S2. The swap `runs`, the bundle is held: `(2 1 swap) (3 1 held)`. With the bundle first, the swap is refused |
| B02 | blocker | Corrected | A held bundle stays in the store until its own turn. A swap before that turn sees it, also in the wake in which it is due | Part F, step 3; S2. `(1 refused)` with a cutoff at 20 and without it. Both give 200 at 30 |
| B03 | blocker | Corrected | An item can state the release that the engine owes for it (K4): `(owes port value)`. The hold is taken with its release, or not at all. The machine keeps each owed release until it comes. A swap is refused while the new program refuses one of them | Part F, "An owed release"; S2. The swap is refused while the hold is down. The release runs: 200. Then the same swap `runs` |
| B04 | blocker | Corrected | A bundle takes one place for each item, and one place when it has no item: in a wake and in the store. So the places bound the number of bundles. An empty bundle is valid and runs no instant | Part F, the limits and step 2b; `contract.md`, K4. One place: 1 held, 2 refused. Two places: 2 held, 1 refused, and a place is free again after the tag |
| B05 | major | Corrected | The adapter compares the two tags as they are written, in units of 2⁻³² s. The rounding comes after | Part F, "A packet". Tags 44 and 43: the packet is refused, the byte stays 0. Tags 107 and 108: 9 at 25, then 7 at 26 |
| B06 | major | Corrected | The arrival of the last entry of each queue is a part of the machine. It stays from wake to wake | Part F, the machine and step 1. Stamps 10 then 5: `sent` is 10 and 10 with one cutoff, and with a cutoff between them |
| B07 | major | Corrected | L2 has its condition: no entry is late. An entry is **late** when a cutoff takes it after an instant with a later time ran. That is the case of N7: two queues, two cutoffs. No press waits for another producer. Each late entry is counted and is in the trace | L2; part F, step 5. One cutoff: 12, `late` 0. Two cutoffs: 9, `late` 1, `(4 1 late)` |
| B08 | blocker | Corrected | A program can read `shown`: the frame time of the last frame. The engine program uses it to settle an end that a frame showed, as `settle` of the engine of today does before each frame (`engine/src/tick.rs`). The machine keeps it; no cell holds it; a frame still changes no cell. L2 names it with `wake` | Part B; S3; L2. With the frame at 15, the play has ended before the late swap: 0. Without that frame the swap extends it: 255 |
| B09 | major | Corrected | The same cell with a type that is not within the new type: a value that fits the new type stays. The `convert` gives the value only for a value that does not fit. The check of the text for `(old ...)` is gone: it proved nothing | Part S, the map table. Master 73 stays 73 with the converter of the breaker. Master 200 goes to 100 |
| B10 | major | Corrected | A field number is a value of a type of its own. Only `offer` has it, and only a number that is known at load is within it: a number from a cell is refused. **Changed before round 3:** a field number is the identity of the field. The same number is the same field in each patch, a swap has no field map, and `next` keeps a removed number from a second use. An offer for a field that is gone becomes a gap | Parts V, P, S6. The program of the breaker is refused at load. The patch of the breaker moves field 1 to channel 2, and the cell follows its field: `0 0 255`. A patch that wants the fixture of channel 1 to stay keeps its number. A patch with fewer fields and a lower `next` is refused |
| B11 | blocker | Corrected | A raw hold names a channel of the space, or the slot of a virtual dimmer: `(dimmed (rec (slot k) (byte b)))`. The slot is a place only inside one patch | Part P. A hold of channel 3 in a space of 1 is refused at load. The hold of slot 2 gives 50 before and after the space grows, and channel 3 stays 0 |
| B12 | major | Corrected | A program that a swap brought takes no step before the next swap, when it ran no instant and made no frame. So two swaps with nothing between them are the two maps in turn (`contract.md`, stop condition 3). A program that made a frame takes its step | S3, L7. One wake: `x` is 0, `(1 replaced) (2 runs)`. Two wakes: `x` is 1 |
| B13 | blocker | Corrected | A field number goes to 4,294,967,295 (before round 3: to 9,223,372,036,854,775,806, because a number is not used again). The Mixer does step 5 with a set, not with a list | Part P. `tests/round2.rs`, `the_last_field_at_the_owner_size`: 524,288 fields, the offer for field 524,287 gives the last byte |
| B14 | blocker | Corrected | Identify writes a channel only when each field that has the channel has the mark | Part M, step 6. Dimmer and haze on one channel: 0, tag rest. Both marked: 255 |
| B15 | major | Corrected | Under Blackout, Identify writes nothing (`channel-model.md`: "Blackout always does" hide it). A field that does not follow Blackout keeps its own byte | Part M, step 6. 255 with the tag identify, then Blackout: 7, tag rest |
| B16 | major | Corrected | Each field is computed from the bytes after step 4. A channel takes the result of the first field that has it, also when that field follows nothing | Part M, step 5. First field independent: 200. The word 0x0200 at 128 of 255: `1 1` |
| B17 | major | Corrected | Step 2 has three stages for each channel: the rank; in one field, the 16-bit distance; between two fields of a shared address, the distance of the byte of this channel. Each stage takes the greatest of a set by a total order | Part M, step 2. The byte 255 wins channel 0 in both orders of the sources; channel 1 keeps the fine half. In one pair, 0x0200 wins against 0x01FF |
| B18 | major | Corrected | A hold of a virtual dimmer that the patch does not have does nothing: its level stays 255. A hold of a channel that is not patched still sets it | Part M, steps 3 and 4. 200 with the tag rest; channel 1 has 9 with the tag raw |
| B19 | major | Corrected | `let` counts 1, as an expression and as a statement. So each form that names a value is in the bound, and B × (1 + Z) covers the names. The reference measures the most integers that the named values hold, and stops with `LAW` when it is more than `work` | Parts E, B, C; L10. 50 names: `(bound p 52) (counted p 52)`, memory `0 2756` |
| B20 | major | Corrected | The preparation gives each swap its own bound and its own work memory, with the same formula. Both are known off the tick, before the swap is published. The reference stops with `LAW` above either | S5, part C. The converter of the breaker: count 12292, `(prepared 1 12556 157665692)` |
| B21 | major | Corrected | The trace of a wake has a record for each instant, each refusal, each held bundle and each late entry. Each record has the queue, the serial, the stamp as it came and the tag | Part F, "The trace". The two runs differ: `(4 1 refused-bundle)` and `(3 1 refused-bundle)` |
| B22 | major | Corrected | Each swap has a receipt: its serial in the program queue, which the publish call returns. Each report has the receipt and the token | S4; `contract.md`, K5. `(2 7 refused) (1 7 runs)` and `(1 7 refused) (2 7 runs)` |
| B23 | major | Corrected | The name of an item can be an OSC address pattern. The machine matches it against the ports of the program in force when the item arrives. Each matched port gets the value, in the byte order of the port names. The message is whole: no match, or one port that refuses the value, refuses it | Part F, "A pattern"; `contract.md`, N5. `/desk/*`: clear, then set: 7. Three more patterns, two of them refused |
| B24 | major | Corrected | A bundle is checked when it arrives, against the program in force. A bundle that the program refuses takes no place. So the store has only accepted items, and only they can refuse a swap | Part F, step 2b; S2. The bad bundle is refused at once, the good one is held, the swap `runs`, and 200 comes at 30 |
| B25 | minor | Corrected | No port has the name of a trace word: `frame`, `swap`, `held`, `late`, `refused-item`, `refused-bundle`, `refused-swap` | Part P. Three ports are refused |
| B26 | minor | Corrected | `(space n)` must be the first part of the patch | Part P. `the patch has no (space n), or it is not first` |

## The scenarios

New words of a scenario: `(owes port value)` at the end of an item; `(trace (queue serial what) ...)` for each record of the last wake; `(receipts (receipt token word) ...)`; `(owed n)`; `(prepared token bound work)` for the last swap that was prepared with that token.

### B01

```scenario
(program a (patch (space 1))
  (type s (variant (silent) (sounds (rec (rank (int 0 2)) (order (int 0 9)) (offers (arr 1 offer))))))
  (port p (rec))
  (result (rec (sources (arr (tag s silent))) (raw (arr (tag raw free))) (master 255) (blackout false) (identify (arr (tag offer gap))))))
(program b (patch (space 1))
  (type s (variant (silent) (sounds (rec (rank (int 0 2)) (order (int 0 9)) (offers (arr 1 offer))))))
  (port p (int 0 9))
  (result (rec (sources (arr (tag s silent))) (raw (arr (tag raw free))) (master 255) (blackout false) (identify (arr (tag offer gap))))))
(start a 1) (wake 1)
(wake 10 (queue 2 (swap 5 1 a b)) (queue 3 (bundle 8 30 (p 7))))
(reports (1 runs)) (count held 1)
(trace (2 1 swap) (3 1 held) (frame))
(start a 1) (wake 1)
(wake 10 (queue 3 (bundle 3 30 (p (rec)))) (queue 2 (swap 5 1 a b)))
(reports (1 refused))
(trace (3 1 held) (2 1 refused-swap) (frame))
```

### B02

```scenario
(program fader (patch (space 1) (channel 0 0 0) (field 0 byte 0 fades latest (follows 0 1)))
  (type s (variant (silent) (sounds (rec (rank (int 0 2)) (order (int 0 9)) (offers (arr 1 offer))))))
  (port level (int 0 255)) (port master (int 0 255)) 
  (block desk (cell level (int 0 255) 0) (cell master (int 0 255) 255)
    (on level x (set level x)) (on master x (set master x)))
  (result (rec (sources (arr (tag s sounds (rec (rank 2) (order 1) (offers (arr (tag offer word (rec (field 0) (value (* 256 (cell desk level))))))))))) (raw (arr (tag raw free))) (master (cell desk master)) (blackout false) (identify (arr (tag offer gap))))))
(program renamed (patch (space 1) (channel 0 0 0) (field 0 byte 0 fades latest (follows 0 1)))
  (type s (variant (silent) (sounds (rec (rank (int 0 2)) (order (int 0 9)) (offers (arr 1 offer))))))
  (port lvl (int 0 255)) (port master (int 0 255)) 
  (block desk (cell level (int 0 255) 0) (cell master (int 0 255) 255)
    (on lvl x (set level x)) (on master x (set master x)))
  (result (rec (sources (arr (tag s sounds (rec (rank 2) (order 1) (offers (arr (tag offer word (rec (field 0) (value (* 256 (cell desk level))))))))))) (raw (arr (tag raw free))) (master (cell desk master)) (blackout false) (identify (arr (tag offer gap))))))
(start fader) (wake 10 (queue 3 (bundle 5 30 (level 200))))
(wake 20 (queue 2 (swap 15 1 fader renamed (desk level keep) (desk master keep)))) (reports (1 refused))
(wake 30) (frame (0 200 0))
(start fader) (wake 10 (queue 3 (bundle 5 30 (level 200))))
(wake 30 (queue 2 (swap 15 1 fader renamed (desk level keep) (desk master keep)))) (reports (1 refused)) (count refused-bundle 0)
(order (30 level) (30 frame)) (frame (0 200 0))
```

### B03

```scenario
(program a (patch (space 1) (channel 0 200 0) (field 0 byte 0 fades latest (follows 1)))
  (type s (variant (silent) (sounds (rec (rank (int 0 2)) (order (int 0 9)) (offers (arr 1 offer))))))
  (port hold bool) (block desk (cell down bool false) (on hold v (set down v)))
  (result (rec (sources (arr (tag s silent))) (raw (arr (tag raw free))) (master 255) (blackout (cell desk down)) (identify (arr (tag offer gap))))))
(program b (patch (space 1) (channel 0 200 0) (field 0 byte 0 fades latest (follows 1)))
  (type s (variant (silent) (sounds (rec (rank (int 0 2)) (order (int 0 9)) (offers (arr 1 offer))))))
  (block desk (cell down bool false))
  (result (rec (sources (arr (tag s silent))) (raw (arr (tag raw free))) (master 255) (blackout (cell desk down)) (identify (arr (tag offer gap))))))
(start a)
(wake 10 (queue 3 (item 5 hold true (owes hold false)))) (frame (0 0 rest)) (owed 1)
(wake 20 (queue 2 (swap 15 1 a b (desk down keep)))) (reports (1 refused))
(wake 30 (queue 3 (item 25 hold false))) (owed 0) (count refused-item 0) (frame (0 200 rest))
(wake 40 (queue 2 (swap 35 2 a b (desk down keep)))) (reports (2 runs))
```

### B04

```scenario
(program fader (patch (space 1) (channel 0 0 0) (field 0 byte 0 fades latest (follows 0 1)))
  (type s (variant (silent) (sounds (rec (rank (int 0 2)) (order (int 0 9)) (offers (arr 1 offer))))))
  (port level (int 0 255)) (port master (int 0 255)) 
  (block desk (cell level (int 0 255) 0) (cell master (int 0 255) 255)
    (on level x (set level x)) (on master x (set master x)))
  (result (rec (sources (arr (tag s sounds (rec (rank 2) (order 1) (offers (arr (tag offer word (rec (field 0) (value (* 256 (cell desk level))))))))))) (raw (arr (tag raw free))) (master (cell desk master)) (blackout false) (identify (arr (tag offer gap))))))
(start fader 1)
(wake 10 (queue 3 (bundle 1 100 (level 7)) (bundle 2 200) (bundle 3 300)))
(count held 1) (count refused-bundle 2)
(start fader 2)
(wake 10 (queue 3 (bundle 1 100) (bundle 2 200) (bundle 3 300)))
(count held 2) (count refused-bundle 1)
(wake 150) (order (150 frame))
(wake 160 (queue 3 (bundle 155 400))) (count held 3)
```

### B05

```scenario
(program fader (patch (space 1) (channel 0 0 0) (field 0 byte 0 fades latest (follows 0 1)))
  (type s (variant (silent) (sounds (rec (rank (int 0 2)) (order (int 0 9)) (offers (arr 1 offer))))))
  (port level (int 0 255)) (port master (int 0 255)) 
  (block desk (cell level (int 0 255) 0) (cell master (int 0 255) 255)
    (on level x (set level x)) (on master x (set master x)))
  (result (rec (sources (arr (tag s sounds (rec (rank 2) (order 1) (offers (arr (tag offer word (rec (field 0) (value (* 256 (cell desk level))))))))))) (raw (arr (tag raw free))) (master (cell desk master)) (blackout false) (identify (arr (tag offer gap))))))
(start fader)
(wake 11 (queue 3 (bundle 5 (osc 44) (level 9) (bundle (osc 43) (level 7)))))
(count refused-bundle 1) (frame (0 0 0))
(wake 30 (queue 3 (bundle 20 (osc 107) (level 9) (bundle (osc 108) (level 7)))))
(order (25 level) (26 level) (30 frame)) (frame (0 7 0))
```

### B06

Changed in round 4 (B08): `sent` is the stamp as it came, 5. The turn of the entry is 10, the arrival of the entry before it in its queue: `order` shows it. Both are equal with one cutoff and with two.

```scenario
(program fader (patch (space 1) (channel 0 0 0) (field 0 byte 0 fades latest (follows 0 1)))
  (type s (variant (silent) (sounds (rec (rank (int 0 2)) (order (int 0 9)) (offers (arr 1 offer))))))
  (port level (int 0 255)) (port master (int 0 255)) 
  (block desk (cell level (int 0 255) 0) (cell master (int 0 255) 255)
    (on level x (set level (clamp 0 255 sent))) (on master x (set master x)))
  (result (rec (sources (arr (tag s sounds (rec (rank 2) (order 1) (offers (arr (tag offer word (rec (field 0) (value (* 256 (cell desk level))))))))))) (raw (arr (tag raw free))) (master (cell desk master)) (blackout false) (identify (arr (tag offer gap))))))
(start fader)
(wake 30 (queue 3 (item 10 level 0) (item 5 level 0)))
(order (10 level) (10 level) (30 frame)) (sent (10 level) (5 level) (30 frame)) (frame (0 5 0))
(start fader)
(wake 15 (queue 3 (item 10 level 0)))
(wake 30 (queue 3 (item 5 level 0)))
(order (10 level) (30 frame)) (sent (5 level) (30 frame)) (frame (0 5 0)) (count late 0)
```

### B07

```scenario
(program fader (patch (space 1) (channel 0 0 0) (field 0 byte 0 fades latest (follows 0 1)))
  (type s (variant (silent) (sounds (rec (rank (int 0 2)) (order (int 0 9)) (offers (arr 1 offer))))))
  (port level (int 0 255)) (port master (int 0 255)) 
  (block desk (cell level (int 0 255) 0) (cell master (int 0 255) 255)
    (on level x (set level x)) (on master x (set master x)))
  (result (rec (sources (arr (tag s sounds (rec (rank 2) (order 1) (offers (arr (tag offer word (rec (field 0) (value (* 256 (cell desk level))))))))))) (raw (arr (tag raw free))) (master (cell desk master)) (blackout false) (identify (arr (tag offer gap))))))
(start fader)
(wake 30 (queue 3 (item 12 level 12)) (queue 4 (item 9 level 9)))
(frame (0 12 0)) (count late 0)
(start fader)
(wake 15 (queue 3 (item 12 level 12)))
(wake 30 (queue 4 (item 9 level 9)))
(frame (0 9 0)) (count late 1)
(order (12 level) (30 frame)) (sent (9 level) (30 frame))
(trace (4 1 late) (4 1 level) (frame))
```

### B08

```scenario
(program a (patch (space 1) (channel 0 255 0) (field 0 byte 0 fades latest (follows 0)))
  (type s (variant (silent) (sounds (rec (rank (int 0 2)) (order (int 0 9)) (offers (arr 1 offer))))))
  (block k (cell live bool true) (each (if (<= 10 (max at shown)) ((set live false)) ())))
  (result (rec (sources (arr (tag s silent))) (raw (arr (tag raw free))) (master (if (cell k live) 255 0)) (blackout false) (identify (arr (tag offer gap))))))
(program b (patch (space 1) (channel 0 255 0) (field 0 byte 0 fades latest (follows 0)))
  (type s (variant (silent) (sounds (rec (rank (int 0 2)) (order (int 0 9)) (offers (arr 1 offer))))))
  (block k (cell live bool true) (each (if (<= 40 (max at shown)) ((set live false)) ())))
  (result (rec (sources (arr (tag s silent))) (raw (arr (tag raw free))) (master (if (cell k live) 255 0)) (blackout false) (identify (arr (tag offer gap))))))
(start a)
(wake 15) (frame (0 0 rest)) (cell k live true)
(wake 20 (queue 2 (swap 7 1 a b (k live keep)))) (cell k live false) (frame (0 0 rest))
(start a)
(wake 20 (queue 2 (swap 7 1 a b (k live keep)))) (cell k live true) (frame (0 255 rest))
```

### B09

```scenario
(program a (patch (space 1) (channel 0 255 0) (field 0 byte 0 fades latest (follows 0)))
  (type s (variant (silent) (sounds (rec (rank (int 0 2)) (order (int 0 9)) (offers (arr 1 offer))))))
  (block desk (cell master (int 0 255) 73))
  (result (rec (sources (arr (tag s silent))) (raw (arr (tag raw free))) (master (cell desk master)) (blackout false) (identify (arr (tag offer gap))))))
(program b (patch (space 1) (channel 0 255 0) (field 0 byte 0 fades latest (follows 0)))
  (type s (variant (silent) (sounds (rec (rank (int 0 2)) (order (int 0 9)) (offers (arr 1 offer))))))
  (block desk (cell master (int 0 100) 0))
  (result (rec (sources (arr (tag s silent))) (raw (arr (tag raw free))) (master (cell desk master)) (blackout false) (identify (arr (tag offer gap))))))
(program c (patch (space 1) (channel 0 255 0) (field 0 byte 0 fades latest (follows 0)))
  (type s (variant (silent) (sounds (rec (rank (int 0 2)) (order (int 0 9)) (offers (arr 1 offer))))))
  (block desk (cell master (int 0 255) 200))
  (result (rec (sources (arr (tag s silent))) (raw (arr (tag raw free))) (master (cell desk master)) (blackout false) (identify (arr (tag offer gap))))))
(start a) (wake 10) (frame (0 73 rest))
(wake 20 (queue 2 (swap 15 7 a b (desk master (convert (if false (min 100 (old desk master)) 0))))))
(cell desk master 73) (frame (0 73 rest))
(start c) (wake 10)
(wake 20 (queue 2 (swap 15 8 c b (desk master (convert (min 100 (old desk master)))))))
(cell desk master 100)
```

### B10

```scenario
(refused outside (program number (patch (space 3) (channel 0 0 0) (channel 1 0 0) (channel 2 0 0) (field 0 byte 0 fades latest (follows)) (field 1 byte 1 fades latest (follows)))
  (type s (variant (silent) (sounds (rec (rank (int 0 2)) (order (int 0 9)) (offers (arr 1 offer))))))
  (block k (cell f (int 0 1) 1))
  (result (rec (sources (arr (tag s sounds (rec (rank 2) (order 1) (offers (arr (tag offer word (rec (field (cell k f)) (value 65280))))))))) (raw (arr (tag raw free))) (master 255) (blackout false) (identify (arr (tag offer gap)))))))
(program a (patch (space 3) (channel 0 0 0) (channel 1 0 0) (channel 2 0 0) (field 0 byte 0 fades latest (follows)) (field 1 byte 1 fades latest (follows)))
  (type s (variant (silent) (sounds (rec (rank (int 0 2)) (order (int 0 9)) (offers (arr 1 offer))))))
  (block k (cell o offer (tag offer word (rec (field 1) (value 65280)))))
  (result (rec (sources (arr (tag s sounds (rec (rank 2) (order 1) (offers (arr (cell k o))))))) (raw (arr (tag raw free))) (master 255) (blackout false) (identify (arr (tag offer gap))))))
(program b (patch (space 3) (channel 0 0 0) (channel 1 0 0) (channel 2 0 0) (field 0 byte 1 fades latest (follows)) (field 1 byte 2 fades latest (follows)))
  (type s (variant (silent) (sounds (rec (rank (int 0 2)) (order (int 0 9)) (offers (arr 1 offer))))))
  (block k (cell o offer (tag offer word (rec (field 1) (value 65280)))))
  (result (rec (sources (arr (tag s sounds (rec (rank 2) (order 1) (offers (arr (cell k o))))))) (raw (arr (tag raw free))) (master 255) (blackout false) (identify (arr (tag offer gap))))))
(program c (patch (space 3) (channel 0 0 0) (field 0 byte 0 fades latest (follows)))
  (type s (variant (silent) (sounds (rec (rank (int 0 2)) (order (int 0 9)) (offers (arr 1 offer))))))
  (block k (cell o offer (tag offer gap)))
  (result (rec (sources (arr (tag s sounds (rec (rank 2) (order 1) (offers (arr (cell k o))))))) (raw (arr (tag raw free))) (master 255) (blackout false) (identify (arr (tag offer gap))))))
(program d (patch (space 3) (next 2) (channel 0 0 0) (field 0 byte 0 fades latest (follows)))
  (type s (variant (silent) (sounds (rec (rank (int 0 2)) (order (int 0 9)) (offers (arr 1 offer))))))
  (block k (cell o offer (tag offer gap)))
  (result (rec (sources (arr (tag s sounds (rec (rank 2) (order 1) (offers (arr (cell k o))))))) (raw (arr (tag raw free))) (master 255) (blackout false) (identify (arr (tag offer gap))))))
(start a) (wake 1) (frame (0 0 rest) (1 255 0) (2 0 rest))
(prepare-refused next c (k o keep))
(wake 2 (queue 2 (swap 2 1 a b (k o keep))))
(cell k o (tag word (rec (field 1) (value 65280))))
(frame (0 0 rest) (1 0 rest) (2 255 0))
(start a) (wake 1)
(wake 2 (queue 2 (swap 2 2 a d (k o keep))))
(cell k o (tag gap)) (frame (0 0 rest) (1 0 rest))
```

### B11

```scenario
(refused outside (program index (patch (space 1) (channel 0 200 0) (field 0 byte 0 fades latest (follows 2)) (channel 3 255 0) (field 1 byte 3 fades latest (follows)))
  (type s (variant (silent) (sounds (rec (rank (int 0 2)) (order (int 0 9)) (offers (arr 1 offer))))))
  
  (result (rec (sources (arr (tag s silent))) (raw (arr (tag raw held (rec (channel 3) (byte 64))))) (master 255) (blackout false) (identify (arr (tag offer gap)))))))
(program a (patch (space 1) (channel 0 200 0) (field 0 byte 0 fades latest (follows 2)) (channel 3 255 0) (field 1 byte 3 fades latest (follows)))
  (type s (variant (silent) (sounds (rec (rank (int 0 2)) (order (int 0 9)) (offers (arr 1 offer))))))
  (block k (cell h raw (tag raw dimmed (rec (slot 2) (byte 64)))))
  (result (rec (sources (arr (tag s silent))) (raw (arr (cell k h))) (master 255) (blackout false) (identify (arr (tag offer gap))))))
(program b (patch (space 4) (channel 0 200 0) (field 0 byte 0 fades latest (follows 2)) (channel 6 255 0) (field 1 byte 6 fades latest (follows)))
  (type s (variant (silent) (sounds (rec (rank (int 0 2)) (order (int 0 9)) (offers (arr 1 offer))))))
  (block k (cell h raw (tag raw free)))
  (result (rec (sources (arr (tag s silent))) (raw (arr (cell k h))) (master 255) (blackout false) (identify (arr (tag offer gap))))))
(start a) (wake 10) (frame (0 50 rest))
(wake 20 (queue 2 (swap 15 1 a b (k h keep))))
(frame (0 50 rest) (3 0 rest))
```

### B12

Changed in round 4 (B05): in the second half, `b` made the frame of wake 2. So `b` is in use, and the swap of wake 3 takes its `each` step: `x` is 1. Round 3, B04 said 0 (a frame does not count). That let a second swap bring back a play that a frame showed as ended. `contract.md`, K5 says "replaced before use" only of a program that made no frame.

```scenario
(program a (patch (space 1))
  (type s (variant (silent) (sounds (rec (rank (int 0 2)) (order (int 0 9)) (offers (arr 1 offer))))))
  (block k (cell x (int 0 2) 0))
  (result (rec (sources (arr (tag s silent))) (raw (arr (tag raw free))) (master 255) (blackout false) (identify (arr (tag offer gap))))))
(program b (patch (space 1))
  (type s (variant (silent) (sounds (rec (rank (int 0 2)) (order (int 0 9)) (offers (arr 1 offer))))))
  (block k (cell x (int 0 2) 0) (each (set x 1)))
  (result (rec (sources (arr (tag s silent))) (raw (arr (tag raw free))) (master 255) (blackout false) (identify (arr (tag offer gap))))))
(program c (patch (space 1))
  (type s (variant (silent) (sounds (rec (rank (int 0 2)) (order (int 0 9)) (offers (arr 1 offer))))))
  (block k (cell x (int 0 2) 0))
  (result (rec (sources (arr (tag s silent))) (raw (arr (tag raw free))) (master 255) (blackout false) (identify (arr (tag offer gap))))))
(start a) (wake 1)
(wake 2 (queue 2 (swap 2 1 a b (k x keep)) (swap 2 2 b c (k x keep))))
(cell k x 0) (reports (1 replaced) (2 runs))
(start a) (wake 1)
(wake 2 (queue 2 (swap 2 1 a b (k x keep))))
(wake 3 (queue 2 (swap 3 2 b c (k x keep))))
(cell k x 1)
```

### B14

```scenario
(program haze (patch (space 1) (channel 0 0 0) (field 0 byte 0 fades latest (follows 0 1) identify) (field 1 byte 0 jumps latest (follows)))
  (type s (variant (silent) (sounds (rec (rank (int 0 2)) (order (int 0 9)) (offers (arr 1 offer))))))
  
  (result (rec (sources (arr (tag s silent))) (raw (arr (tag raw free))) (master 255) (blackout false) (identify (arr (tag offer word (rec (field 0) (value 65280))))))))
(program both (patch (space 1) (channel 0 0 0) (field 0 byte 0 fades latest (follows 0 1) identify) (field 1 byte 0 jumps latest (follows) identify))
  (type s (variant (silent) (sounds (rec (rank (int 0 2)) (order (int 0 9)) (offers (arr 1 offer))))))
  
  (result (rec (sources (arr (tag s silent))) (raw (arr (tag raw free))) (master 255) (blackout false) (identify (arr (tag offer word (rec (field 0) (value 65280))))))))
(start haze) (wake 10) (frame (0 0 rest))
(start both) (wake 10) (frame (0 255 identify))
```

### B15

```scenario
(program a (patch (space 1) (channel 0 7 0) (field 0 byte 0 fades latest (follows) identify))
  (type s (variant (silent) (sounds (rec (rank (int 0 2)) (order (int 0 9)) (offers (arr 1 offer))))))
  (port bo bool) (block k (cell b bool false) (on bo v (set b v)))
  (result (rec (sources (arr (tag s silent))) (raw (arr (tag raw free))) (master 255) (blackout (cell k b)) (identify (arr (tag offer word (rec (field 0) (value 65280))))))))
(start a) (wake 1) (frame (0 255 identify))
(wake 2 (queue 3 (item 2 bo true))) (frame (0 7 rest))
```

### B16

```scenario
(program first (patch (space 1) (channel 0 200 0) (field 0 byte 0 fades latest (follows)) (field 1 byte 0 fades latest (follows 0)))
  (type s (variant (silent) (sounds (rec (rank (int 0 2)) (order (int 0 9)) (offers (arr 1 offer))))))
  
  (result (rec (sources (arr (tag s silent))) (raw (arr (tag raw free))) (master 0) (blackout false) (identify (arr (tag offer gap))))))
(program word (patch (space 2) (channel 0 2 0) (channel 1 0 0) (field 0 byte 0 fades latest (follows 0)) (field 1 word 0 1 fades latest (follows 0)))
  (type s (variant (silent) (sounds (rec (rank (int 0 2)) (order (int 0 9)) (offers (arr 1 offer))))))
  
  (result (rec (sources (arr (tag s silent))) (raw (arr (tag raw free))) (master 128) (blackout false) (identify (arr (tag offer gap))))))
(start first) (wake 10) (frame (0 200 rest))
(start word) (wake 10) (frame (0 1 rest) (1 1 rest))
```

### B17

```scenario
(program a (patch (space 2) (channel 0 0 0) (channel 1 0 0) (field 0 word 0 1 fades highest (follows)) (field 1 byte 0 fades highest (follows)))
  (type s (variant (silent) (sounds (rec (rank (int 0 2)) (order (int 0 9)) (offers (arr 1 offer))))))
  
  (result (rec (sources (arr (tag s sounds (rec (rank 2) (order 1) (offers (arr (tag offer word (rec (field 0) (value 256))))))) (tag s sounds (rec (rank 2) (order 2) (offers (arr (tag offer word (rec (field 1) (value 65280))))))))) (raw (arr (tag raw free))) (master 255) (blackout false) (identify (arr (tag offer gap))))))
(program turned (patch (space 2) (channel 0 0 0) (channel 1 0 0) (field 0 word 0 1 fades highest (follows)) (field 1 byte 0 fades highest (follows)))
  (type s (variant (silent) (sounds (rec (rank (int 0 2)) (order (int 0 9)) (offers (arr 1 offer))))))
  
  (result (rec (sources (arr (tag s sounds (rec (rank 2) (order 2) (offers (arr (tag offer word (rec (field 1) (value 65280))))))) (tag s sounds (rec (rank 2) (order 1) (offers (arr (tag offer word (rec (field 0) (value 256))))))))) (raw (arr (tag raw free))) (master 255) (blackout false) (identify (arr (tag offer gap))))))
(program pair (patch (space 2) (channel 0 0 0) (channel 1 0 0) (field 0 word 0 1 fades highest (follows)) (field 1 byte 0 fades highest (follows)))
  (type s (variant (silent) (sounds (rec (rank (int 0 2)) (order (int 0 9)) (offers (arr 1 offer))))))
  
  (result (rec (sources (arr (tag s sounds (rec (rank 2) (order 2) (offers (arr (tag offer word (rec (field 0) (value 511))))))) (tag s sounds (rec (rank 2) (order 1) (offers (arr (tag offer word (rec (field 0) (value 512))))))))) (raw (arr (tag raw free))) (master 255) (blackout false) (identify (arr (tag offer gap))))))
(start a) (wake 10) (frame (0 255 1) (1 0 0))
(start turned) (wake 10) (frame (0 255 0) (1 0 1))
(start pair) (wake 10) (frame (0 2 1) (1 0 1))
```

### B18

```scenario
(program a (patch (space 1) (channel 0 200 0) (field 0 byte 0 fades latest (follows 2)))
  (type s (variant (silent) (sounds (rec (rank (int 0 2)) (order (int 0 9)) (offers (arr 1 offer))))))
  
  (result (rec (sources (arr (tag s silent))) (raw (arr (tag raw dimmed (rec (slot 2) (byte 0))))) (master 255) (blackout false) (identify (arr (tag offer gap))))))
(program free (patch (space 2) (channel 0 200 0) (field 0 byte 0 fades latest (follows 2)))
  (type s (variant (silent) (sounds (rec (rank (int 0 2)) (order (int 0 9)) (offers (arr 1 offer))))))
  
  (result (rec (sources (arr (tag s silent))) (raw (arr (tag raw held (rec (channel 1) (byte 9))))) (master 255) (blackout false) (identify (arr (tag offer gap))))))
(start a) (wake 10) (frame (0 200 rest))
(start free) (wake 10) (frame (0 200 rest) (1 9 raw))
```

### B19

```scenario
(program a (patch (space 1))
  (type s (variant (silent) (sounds (rec (rank (int 0 2)) (order (int 0 9)) (offers (arr 1 offer))))))
  (port p bool) (block k (on p v (let x0 v) (let x1 v) (let x2 v) (let x3 v) (let x4 v) (let x5 v) (let x6 v) (let x7 v) (let x8 v) (let x9 v) (let x10 v) (let x11 v) (let x12 v) (let x13 v) (let x14 v) (let x15 v) (let x16 v) (let x17 v) (let x18 v) (let x19 v) (let x20 v) (let x21 v) (let x22 v) (let x23 v) (let x24 v) (let x25 v) (let x26 v) (let x27 v) (let x28 v) (let x29 v) (let x30 v) (let x31 v) (let x32 v) (let x33 v) (let x34 v) (let x35 v) (let x36 v) (let x37 v) (let x38 v) (let x39 v) (let x40 v) (let x41 v) (let x42 v) (let x43 v) (let x44 v) (let x45 v) (let x46 v) (let x47 v) (let x48 v) (let x49 v)))
  (result (rec (sources (arr (tag s silent))) (raw (arr (tag raw free))) (master 255) (blackout false) (identify (arr (tag offer gap))))))
(start a) (memory 0 2756) (bound p 52)
(wake 1 (queue 3 (item 1 p true))) (counted p 52)
```

### B20

```scenario
(program a (patch (space 1))
  (type s (variant (silent) (sounds (rec (rank (int 0 2)) (order (int 0 9)) (offers (arr 1 offer))))))
  
  (result (rec (sources (arr (tag s silent))) (raw (arr (tag raw free))) (master 255) (blackout false) (identify (arr (tag offer gap))))))
(program b (patch (space 1))
  (type s (variant (silent) (sounds (rec (rank (int 0 2)) (order (int 0 9)) (offers (arr 1 offer))))))
  (block k (cell c (int 0 255) 0))
  (result (rec (sources (arr (tag s silent))) (raw (arr (tag raw free))) (master 255) (blackout false) (identify (arr (tag offer gap))))))
(start a) (wake 10)
(wake 20 (queue 2 (swap 15 1 a b (k c (convert (at (build i 4096 (mod i 256)) 7))))))
(cell k c 7)
(counted swap 12292) (prepared 1 12556 157665692)
```

### B21

```scenario
(program fader (patch (space 1) (channel 0 0 0) (field 0 byte 0 fades latest (follows 0 1)))
  (type s (variant (silent) (sounds (rec (rank (int 0 2)) (order (int 0 9)) (offers (arr 1 offer))))))
  (port level (int 0 255)) (port master (int 0 255)) 
  (block desk (cell level (int 0 255) 0) (cell master (int 0 255) 255)
    (on level x (set level x)) (on master x (set master x)))
  (result (rec (sources (arr (tag s sounds (rec (rank 2) (order 1) (offers (arr (tag offer word (rec (field 0) (value (* 256 (cell desk level))))))))))) (raw (arr (tag raw free))) (master (cell desk master)) (blackout false) (identify (arr (tag offer gap))))))
(start fader 1)
(wake 10 (queue 3 (bundle 1 30 (level 1))) (queue 4 (bundle 2 30 (level 1))))
(count refused-bundle 1)
(trace (3 1 held) (4 1 refused-bundle) (frame))
(start fader 1)
(wake 10 (queue 4 (bundle 1 30 (level 1))) (queue 3 (bundle 2 30 (level 1))))
(count refused-bundle 1)
(trace (4 1 held) (3 1 refused-bundle) (frame))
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
(wake 2 (queue 2 (swap 2 7 a b) (swap 2 7 a b)))
(receipts (2 7 refused) (1 7 runs))
(start a) (wake 1)
(wake 2 (queue 2 (swap 2 7 b b) (swap 2 7 a b)))
(receipts (1 7 refused) (2 7 runs))
```

### B23

```scenario
(program fader (patch (space 1) (channel 0 0 0) (field 0 byte 0 fades latest (follows 0 1)))
  (type s (variant (silent) (sounds (rec (rank (int 0 2)) (order (int 0 9)) (offers (arr 1 offer))))))
  (port /desk/set (int 0 255)) (port master (int 0 255)) (port /desk/clear (int 0 255))
  (block desk (cell level (int 0 255) 0) (cell master (int 0 255) 255)
    (on /desk/set x (set level x)) (on master x (set master x)) (on /desk/clear x (set level 0)))
  (result (rec (sources (arr (tag s sounds (rec (rank 2) (order 1) (offers (arr (tag offer word (rec (field 0) (value (* 256 (cell desk level))))))))))) (raw (arr (tag raw free))) (master (cell desk master)) (blackout false) (identify (arr (tag offer gap))))))
(start fader)
(wake 10 (queue 3 (item 5 /desk/* 7)))
(order (5 /desk/clear) (5 /desk/set) (10 frame)) (frame (0 7 0))
(trace (3 1 /desk/clear) (3 1 /desk/set) (frame))
(wake 20 (queue 3 (item 15 /desk/[a-c]* 7))) (order (15 /desk/clear) (20 frame)) (frame (0 0 0))
(wake 30 (queue 3 (item 25 /desk/{dim,off} 9))) (count refused-item 1)
(wake 40 (queue 3 (item 35 /desk/?et 9))) (frame (0 9 0))
(wake 50 (queue 3 (item 45 /* 1))) (count refused-item 2)
```

### B24

```scenario
(program fader (patch (space 1) (channel 0 0 0) (field 0 byte 0 fades latest (follows 0 1)))
  (type s (variant (silent) (sounds (rec (rank (int 0 2)) (order (int 0 9)) (offers (arr 1 offer))))))
  (port level (int 0 255)) (port master (int 0 255)) 
  (block desk (cell level (int 0 255) 0) (cell master (int 0 255) 255)
    (on level x (set level x)) (on master x (set master x)))
  (result (rec (sources (arr (tag s sounds (rec (rank 2) (order 1) (offers (arr (tag offer word (rec (field 0) (value (* 256 (cell desk level))))))))))) (raw (arr (tag raw free))) (master (cell desk master)) (blackout false) (identify (arr (tag offer gap))))))
(start fader 1)
(wake 10 (queue 3 (bundle 2 30 (level 999)) (bundle 3 25 (level 200))))
(count refused-bundle 1) (count held 1)
(trace (3 1 refused-bundle) (3 2 held) (frame))
(wake 20 (queue 2 (swap 15 7 fader fader (desk level keep) (desk master keep))))
(reports (7 runs))
(wake 30) (frame (0 200 0))
```

### B25

```scenario
(refused-part port (port frame bool) (block k (on frame v)))
(refused-part port (port swap bool))
(refused-part port (port refused-item bool))
```

### B26

```scenario
(refused space (program a (patch (channel 3 200 0) (space 1) (field 0 byte 3 fades latest (follows)))
  (type s (variant (silent) (sounds (rec (rank (int 0 2)) (order (int 0 9)) (offers (arr 1 offer))))))
  
  (result (rec (sources (arr (tag s silent))) (raw (arr (tag raw free))) (master 255) (blackout false) (identify (arr (tag offer gap)))))))
```

### B13

`tests/round2.rs` makes the text of a patch with 524,288 channels and 524,288 byte fields, and one source with an offer for field 524,287. The program loads, and the last byte of the frame is 200.

## Tests of round 2

`reference/tests/round2.rs` has three tests.

| Test | States | A wrong version that it finds |
|---|---|---|
| `the_last_field_at_the_owner_size` | B13: 524,288 fields load, and the offer for the last field gives the last byte | the limit of 65,535 |
| `an_address_pattern_matches_as_osc_says` | B23: 7 patterns that match and 6 that do not | |
| `the_cutoffs_do_not_change_the_frame` | L2 on 300 generated lists of entries. Each list runs with one cutoff and with many. An entry can be published later than its stamp. When no entry is late, the last frame, the cells and `now` are equal. With one queue and no bundle, no entry can be late | a machine that forgets the arrival of a queue between two wakes (B06): case 0 has a late entry. A machine that runs a scheduled bundle at its arrival when its tag is in the same wake: case 1 has another frame |

The reference has 19 tests, and all pass. The Mixer still gives the bytes of `engine_core::frame` on 20,000 cases. The Clock of `engine/1-time.vm` still agrees with the Clock of today.

## Not checked

- No wrong version of the Mixer was run against the new scenarios of B14 to B18.
- The measured memory of the named values (B19) has no case that reaches the limit: the bound is far above each scenario.
- B03: the machine knows an owed release only when the item states it. Which commands of the engine program owe a release is part 2.
- B10: a field number in an item comes from outside. The page had no rule for an item that was made for the patch before a swap and arrives after it. **Closed before round 3:** [phase-1-round-3.md](phase-1-round-3.md), "B10 of round 2".
