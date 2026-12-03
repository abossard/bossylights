# Phase 1, round 1: the answers (#519)

Round 1 of Phase 1 had one breaker: GPT 6.2 Astra, on commit `84a5ec9d`, part 1 of 2 of [semantics.md](../semantics.md). It said BROKEN, with 34 breaks: 9 blockers, 21 major, 4 minor. This page has one answer for each break. A break that the runner showed has a scenario here that the runner runs: `reference/tests/page.rs` reads this page.

| | Breaks |
|---|---|
| All | 34 |
| Corrected: the page and the runner changed, and the runner agrees | 32 |
| Open: part 2 of this phase, which was not built at `84a5ec9d` | 2 (B26, B27) |
| Refuted | 0 |

Report: `crew/reports/519-p1-r1-astra.md`. I counted 34 rows against the verdict.

Round 3 changed 2 scenario lines: B25 has 65,533 sources and the places 1 and 65,532, because the tag of a channel has two bytes (round 3, B24). Also the bundle of B07 has a wrong value, not a port that is not there, because a message that no port matches calls nothing and the other messages run (round 3, B14). Round 2 changed 4 scenario lines of this page ([phase-1-round-2.md](phase-1-round-2.md)): B18 has the numbers 1197930, 1094 and 1082, because `let` counts 1 (round 2, B19). B20 holds the virtual dimmer with `dimmed` and its slot (B11). B21 has the tag `raw` under Blackout, because Identify writes nothing there (B15).

To run each scenario of this page:

`cd docs/design/vm/reference && CARGO_TARGET_DIR=/tmp/519-reference-target cargo run --example run -- ../rounds/phase-1-round-1.md`

## What changed in the model

| Change | Before | Now | Breaks |
|---|---|---|---|
| The times of an instant | `at`, `n` | `sent`, `at`, `wake`. No number of a wake | B01, B02 |
| The frame instant | ran on the cells, with a port `frame` | runs on a copy. A frame changes no state | B02 |
| A swap | ran no block; went in a command queue; had a name | the old program goes to the time of the swap first; one program queue; the identity is the text; a token and reports | B03, B04, B06, B29 |
| The map of a swap | `start` for each cell | the same cell is kept, or converted from its own old value | B05 |
| A bundle | could be split by a refused item or by a swap; raised its queue | whole or refused; a scheduled bundle is at its tag on each side of the cutoff | B07, B11, B13, B14 |
| The patch | policy of a channel; field numbers by place; no clash; no control channel | policy of a field; written numbers; a channel in two fields; control channels; a mark for Identify | B09, B20 to B23 |
| What the Mixer reads | 8 levels | `master`, `blackout` as a truth value, `identify` | B20, B21, B33 |
| Cells | each block reads each cell | private, or `shared` | B28 |
| Bounds and memory | a port with no `on` part had 0; unchecked sums; names only | 1 + the size of the value; checked sums; a number that is safe | B17, B18, B19 |

## The answers

| # | Was | Answer | The change | Where, and what the runner says |
|---|---|---|---|---|
| B01 | blocker | Corrected | A block reads `sent`: the effective time of the entry before it is raised to `now`. `at` is the time that never goes back. The trace has both | Part B, part F step 5. Scenario B01: `sent` 499 and 501 give beat 0 and beat 1, with `at` 505 for both |
| B02 | blocker | Corrected | No port `frame`. The frame instant runs on a copy of the cells, and the copy is dropped. `n` is not a name. A frame changes no cell and not `now` | D4, part F step 6, part X. Scenario B02: the frame at 20 is the same with and without a wake at 10; the cell stays 0. `(on frame ...)` is refused |
| B03 | blocker | Corrected | A swap instant first runs `each` of each block of the old program at the time of the swap. Then the map reads | S3. Scenario B03: the play ends at 10, the swap is at 15, the frame at 20 has 0, tag rest |
| B04 | blocker | Corrected | One program queue (queue 2) holds each swap in the order of preparation. Its place is before each command queue. A swap in another queue is refused | Part F, the queue table, step 2a. Scenario B04: `v3: 200`; then a swap in queue 3: `(3 refused)` |
| B05 | blocker | Corrected | `start` is permitted only for a cell that the old program does not have. A cell that can be kept must be kept. A `convert` of a cell that is in both programs must read its old value | Part S, the map table. Scenario B05: `start: the cell desk master is in both programs, so the swap must keep it` |
| B06 | blocker | Corrected | The identity of a program is its whole text. A swap names the text that it replaces. The runner refuses a second program with one name | Part P, S2. `tests/round1.rs`: `a_second_program_of_one_name_is_refused`, `a_swap_against_another_text_of_the_same_name_is_refused` (reported `refused`, the frame stays 9) |
| B07 | major | Corrected | A bundle is checked whole before its first instant: one refused item refuses each item. A swap is refused at the tick when a held bundle has an item that the new program refuses | Part F "An instant", S2. Scenario B07: the swap is refused, the bundle applies both items at 30; a bundle with one bad item changes nothing |
| B08 | major | Corrected | The page said "with no instant between". That was false. "Replaced before use" means: the program made no frame. An instant between two swaps runs in the middle program | S4, L7. Scenario 5 of the page, wake 4: the item at 3150 runs in `v1`, the frame has 4, `(3 replaced) (4 runs)` |
| B09 | major | Corrected | The number of a field is written in the patch: `(field k byte at ...)`. The order of the text does not give it | Part P "The patch", S6. Scenario B09: two texts with the fields in two orders give `200 0`, also after a swap |
| B10 | major | Corrected | The value of an item is written whole: a literal. The runner evaluates no name of a program | Example 1 of the page. `tests/round1.rs`: `the_value_of_an_item_is_not_a_name` gives `k is not a number` |
| B11 | major | Corrected | A scheduled bundle (tag after its arrival) has its tag as effective time on each side of the cutoff, and it raises no other entry. `contract.md`, N5 has the same rule now | Part F steps 2b, 2c. Scenario B11: one cutoff at 20 and two cutoffs at 9 and 20 both give `1` at 20 |
| B12 | major | Corrected | The entries are admitted in the order: arrival, place of the queue, serial. The machine sorts the queues | Part F step 2. Scenario B12: both listings refuse the bundle of queue 4 and give `10` |
| B13 | blocker | Corrected | A bundle takes one place of a wake for each item. A bundle of more than 256 items is refused whole. More than 256 places in one wake is not an input of a wake | Part F, the limits and step 2a. `tests/round1.rs`: `a_bundle_of_more_than_256_items_is_refused_whole`, `a_wake_takes_256_places_of_commands` |
| B14 | major | Corrected | The runner takes a bundle in a bundle: `(bundle stamp tag element ...)` with `(bundle tag element ...)` as an element. Each bundle is an entry of its own. A child with a tag before its parent refuses the packet | Part F "A packet". Scenario B14: 10 at 20, then 20 at 30; the bad packet is counted and changes nothing |
| B15 | major | Corrected | The stamp of a beat is its heard time. The published time is a part of its value | Part F, the entry table (`tempo-feeds.md`, 5c). Scenario B15: `(2760 beat) (2765 a)` |
| B16 | blocker | Corrected | `div` and `mod` are computed with no step outside 128 bits. The check refuses a `div` whose range does not fit | Part E. Scenario B16: `mod` of the least and of the greatest integer by 3 and by −3; the quotient of the least integer by 3 |
| B17 | major | Corrected | Each sum of bounds is a checked sum. A program with a bound that does not fit 128 bits is refused | Part E, first paragraph. Scenario B17: three blocks, each with a bound of about 1.27 × 10^38: `a range or a bound does not fit 128 bits` |
| B18 | major | Corrected | The memory is `cells` and `work`. `work` is at most B × (1 + Z): each form makes or reads at most one value. The runner prints both for each program | Part C. Scenario B18: the program with a local array of 512 integers has `(memory 2 1197930)` and the frame bound 1094. The number is safe and large: Phase 2 gives a smaller one |
| B19 | major | Corrected | The bound of a port is 1 + the size of its type + the blocks. An instant counts 1 + the size of its value | Part C. Scenario B19: `(bound p 2) (counted p 2)`, and 3 for a record of 2 parts. Each count on the page is worked again |
| B20 | major | Corrected | The control channels `n` + 2 to `n` + 7 are in the channel space of the Mixer. A source or a raw hold wins them as each channel. The result has no levels: `master` and `blackout` only | Part P, part M steps 2 to 4 (`channel-model.md`). Scenario B20: rest 255 gives 200; Show 128 gives 100; Manual 64 wins: 50; a raw hold 255: 200. A patch of 524,288 channels with the control channel 524,290 loads |
| B21 | major | Corrected | Identify is a part of the result and step 6 of the Mixer: after Master and the virtual dimmers, before Blackout. The patch marks the fields that Identify can write | Part M step 6 (`channel-model.md:154`). Scenario B21: Master 0 gives 255 with the tag identify; Blackout gives 0; a field without the mark stays |
| B22 | major | Corrected | A channel can be in two fields. Step 2 of the Mixer is for each channel | Part P (`owner-rules.md:20`), part M. Scenario B22: a word on 0 and 1 and a byte on 1: the later start wins channel 1, in both directions; channel 0 keeps its half of the word |
| B23 | major | Corrected | The policy is of the field, not of the channel. A pair cannot have two | Part P "The patch" (`channel-model.md`: "one policy for both halves"). Scenario B23: a pair that follows Blackout goes to `0 0`; a channel with a policy is refused |
| B24 | major | Corrected | Two offers of one source for one field: on a `highest` field the greater distance from dark, else the first. That is the engine of today | Part M step 2. Scenario B24: 1 then 255 and 255 then 1 give 255; on a `latest` field 7 then 9 gives 7 |
| B25 | major | Corrected | The place of a source is a whole number of 32 bits in the Mixer and in the tag. Nothing wraps | Part M, last paragraph. Scenario B25: places 1 and 65,536: `(0 1 1)` |
| B26 | blocker | **Open: part 2** | The page at `84a5ec9d` was part 1 of 2. `Lingering` is row 2 of "Not in part 1". The machine gives what the block needs: the outcomes as items, `sent`, `wake` | Not corrected in this round |
| B27 | major | **Open: part 2** | The Clock, the plays and the curves as a program are rows 1, 3 and 7 of "Not in part 1" | Not corrected in this round |
| B28 | major | Corrected | A cell is private to its block. Another block reads it only when the block marks it `shared`. The engine program keeps the state of each source private | D6, part B, part X (`theory.md:378`). Scenario B28: `there is no cell (cell show strength) that this text can read` |
| B29 | major | Corrected | A swap has a token of its sender. The wake gives reports: `refused`, `replaced`, `runs` | S4. Scenario B04: `(1 replaced) (2 runs)`. Scenario 5 of the page |
| B30 | minor | Corrected | A block is checked with the definitions that are written before it | Part B. Scenario B30: `no function later is defined before this one` |
| B31 | minor | Corrected | The runner checks that a stated byte is a byte | `tests/round1.rs`: `a_frame_statement_with_256_is_false` |
| B32 | major | Corrected | A time is a whole number of nanoseconds. An OSC tag goes to the least nanosecond that is not before it | Part B, part F "A packet". Scenario B32: 43 units are 10.01 ns: the tag is 11. The frame at 10 has 0, the frame at 11 has 7 |
| B33 | minor | Corrected | `blackout` is `bool` in the result | Part P. Scenario B33: `(blackout 1)` is refused |
| B34 | minor | Corrected | The page said "the exact range". The rule is interval arithmetic: each operand independent. The page says so now, with `(- x x)` as its example | Part E, first row of arithmetic |

## Two things for the lead

| # | Point |
|---|---|
| 1 | B01 shows a fact of the engine of today: a press that reaches the tick after a later frame time picks its beat from the settled Clock, not from its sent time (`clock.rs:501-506`). Part 2 can give the bytes of today, or it can use `sent`. Not both. **Answer of the lead (3 Dec):** not a defect. Owner rule of 22 Nov: a late beat press starts when the engine sees it. Part 2 gives the bytes of today |
| 2 | Open point O4 of the page: a play that starts "now" starts at the frame time of the wake. That is the one place where the engine of today depends on the wake times. **Answer of the lead (3 Dec):** `wake`, by the same owner rule. L2 states the exception |

## The scenarios

Each expected value is worked by hand from the rules of the page.

### B01

```scenario
(program beats
  (port a (int 0 1)) (port other (rec))
  (patch (space 1))
  (type source (variant (silent) (sounds (rec (rank (int 0 2)) (order (int 0 9)) (offers (arr 1 offer))))))
  (block k (cell p (int 0 18446744073709551) 9) (cell q (int 0 18446744073709551) 9)
    (on a x (if (= x 0) ((set p (div sent 500))) ((set q (div sent 500))))))
  (result (rec (sources (arr (tag source silent))) (raw (arr (tag raw free))) (master 255) (blackout false) (identify (arr (tag offer gap))))))
(start beats)
(wake 510 (queue 4 (item 505 other (rec))))
(wake 520 (queue 3 (item 499 a 0) (item 501 a 1)))
(order (505 a) (505 a) (520 frame))
(sent (499 a) (501 a) (520 frame))
(cell k p 0) (cell k q 1)
```

### B02

```scenario
(refused-part port (block a (cell c (int 0 9) 0) (on frame x (set c 1))))
(program count
  (patch (space 1) (channel 0 0 0) (field 0 byte 0 fades latest (follows 0 1)))
  (type source (variant (silent) (sounds (rec (rank (int 0 2)) (order (int 0 9)) (offers (arr 1 offer))))))
  (block c (cell n (int 0 255) 0) (each (set n (clamp 0 255 (+ (cell n) 1)))))
  (result (rec (sources (arr (tag source sounds (rec (rank 2) (order 1) (offers (arr (tag offer word (rec (field 0) (value (* 256 (cell c n))))))))))) (raw (arr (tag raw free))) (master 255) (blackout false) (identify (arr (tag offer gap))))))
(start count)
(wake 20)
(frame (0 1 0)) (cell c n 0)
(start count)
(wake 10)
(frame (0 1 0)) (cell c n 0)
(wake 20)
(frame (0 1 0)) (cell c n 0)
```

### B03

The byte 200 is on while `on` is true. The old program ends the play at 10 or later.

```scenario
(program old
  (patch (space 1) (channel 0 0 0) (field 0 byte 0 fades latest (follows 0 1)))
  (type source (variant (silent) (sounds (rec (rank (int 0 2)) (order (int 0 9)) (offers (arr 1 offer))))))
  (block c (cell on bool true) (each (if (<= 10 at) ((set on false)) ())))
  (result (rec (sources (arr (if (cell c on) (tag source sounds (rec (rank 2) (order 1) (offers (arr (tag offer word (rec (field 0) (value 51200))))))) (tag source silent)))) (raw (arr (tag raw free))) (master 255) (blackout false) (identify (arr (tag offer gap))))))
(program next
  (patch (space 1) (channel 0 0 0) (field 0 byte 0 fades latest (follows 0 1)))
  (type source (variant (silent) (sounds (rec (rank (int 0 2)) (order (int 0 9)) (offers (arr 1 offer))))))
  (block c (cell on bool true))
  (result (rec (sources (arr (if (cell c on) (tag source sounds (rec (rank 2) (order 1) (offers (arr (tag offer word (rec (field 0) (value 51200))))))) (tag source silent)))) (raw (arr (tag raw free))) (master 255) (blackout false) (identify (arr (tag offer gap))))))
(start old)
(wake 5)
(frame (0 200 0))
(wake 20 (queue 2 (swap 15 1 old next (c on keep))))
(order (15 swap) (20 frame))
(cell c on false)
(frame (0 0 rest))
```

### B04

```scenario
(program v1
  (patch (space 1) (channel 0 0 0) (field 0 byte 0 fades latest (follows 0 1)))
  (type source (variant (silent) (sounds (rec (rank (int 0 2)) (order (int 0 9)) (offers (arr 1 offer))))))
  (result (rec (sources (arr (tag source sounds (rec (rank 2) (order 1) (offers (arr (tag offer word (rec (field 0) (value 12800))))))))) (raw (arr (tag raw free))) (master 255) (blackout false) (identify (arr (tag offer gap))))))
(program v2
  (patch (space 1) (channel 0 0 0) (field 0 byte 0 fades latest (follows 0 1)))
  (type source (variant (silent) (sounds (rec (rank (int 0 2)) (order (int 0 9)) (offers (arr 1 offer))))))
  (result (rec (sources (arr (tag source sounds (rec (rank 2) (order 1) (offers (arr (tag offer word (rec (field 0) (value 25600))))))))) (raw (arr (tag raw free))) (master 255) (blackout false) (identify (arr (tag offer gap))))))
(program v3
  (patch (space 1) (channel 0 0 0) (field 0 byte 0 fades latest (follows 0 1)))
  (type source (variant (silent) (sounds (rec (rank (int 0 2)) (order (int 0 9)) (offers (arr 1 offer))))))
  (result (rec (sources (arr (tag source sounds (rec (rank 2) (order 1) (offers (arr (tag offer word (rec (field 0) (value 51200))))))))) (raw (arr (tag raw free))) (master 255) (blackout false) (identify (arr (tag offer gap))))))
(start v1)
(wake 10)
(frame (0 50 0))
(wake 20 (queue 2 (swap 15 1 v1 v2) (swap 15 2 v2 v3)))
(frame (0 200 0))
(reports (1 replaced) (2 runs))
(count replaced 1)
(wake 30 (queue 3 (swap 25 3 v3 v1)))
(frame (0 200 0))
(reports (3 refused))
(count refused-swap 1)
```

### B05

```scenario
(program fader
  (port level (int 0 255)) (port master (int 0 255))
  (patch (space 1) (channel 0 0 0) (field 0 byte 0 fades latest (follows 0 1)))
  (type source (variant (silent) (sounds (rec (rank (int 0 2)) (order (int 0 9)) (offers (arr 1 offer))))))
  (block desk (cell level (int 0 255) 0) (cell master (int 0 255) 255)
    (on level x (set level x)) (on master x (set master x)))
  (result (rec (sources (arr (tag source sounds (rec (rank 2) (order 1) (offers (arr (tag offer word (rec (field 0) (value (* 256 (cell desk level))))))))))) (raw (arr (tag raw free))) (master (cell desk master)) (blackout false) (identify (arr (tag offer gap))))))
(program next
  (port level (int 0 255)) (port master (int 0 255))
  (patch (space 1) (channel 0 0 0) (field 0 byte 0 fades latest (follows 0 1)))
  (type source (variant (silent) (sounds (rec (rank (int 0 2)) (order (int 0 9)) (offers (arr 1 offer))))))
  (block desk (cell level (int 0 255) 0) (cell master (int 0 255) 255)
    (on level x (set level x)) (on master x (set master x)))
  (result (rec (sources (arr (tag source sounds (rec (rank 2) (order 1) (offers (arr (tag offer word (rec (field 0) (value (* 256 (cell desk level))))))))))) (raw (arr (tag raw free))) (master (cell desk master)) (blackout false) (identify (arr (tag offer gap))))))
(start fader)
(prepare-refused start next (desk level keep) (desk master start))
```

### B07

```scenario
(program fader
  (port level (int 0 255)) (port master (int 0 255))
  (patch (space 1) (channel 0 0 0) (field 0 byte 0 fades latest (follows 0 1)))
  (type source (variant (silent) (sounds (rec (rank (int 0 2)) (order (int 0 9)) (offers (arr 1 offer))))))
  (block desk (cell level (int 0 255) 0) (cell master (int 0 255) 255)
    (on level x (set level x)) (on master x (set master x)))
  (result (rec (sources (arr (tag source sounds (rec (rank 2) (order 1) (offers (arr (tag offer word (rec (field 0) (value (* 256 (cell desk level))))))))))) (raw (arr (tag raw free))) (master (cell desk master)) (blackout false) (identify (arr (tag offer gap))))))
(program renamed
  (port lvl (int 0 255)) (port master (int 0 255))
  (patch (space 1) (channel 0 0 0) (field 0 byte 0 fades latest (follows 0 1)))
  (type source (variant (silent) (sounds (rec (rank (int 0 2)) (order (int 0 9)) (offers (arr 1 offer))))))
  (block desk (cell level (int 0 255) 0) (cell master (int 0 255) 255)
    (on lvl x (set level x)) (on master x (set master x)))
  (result (rec (sources (arr (tag source sounds (rec (rank 2) (order 1) (offers (arr (tag offer word (rec (field 0) (value (* 256 (cell desk level))))))))))) (raw (arr (tag raw free))) (master (cell desk master)) (blackout false) (identify (arr (tag offer gap))))))
(start fader)
(wake 10 (queue 3 (bundle 5 30 (level 200) (master 0))))
(count held 1)
(wake 20 (queue 2 (swap 15 1 fader renamed (desk level keep) (desk master keep))))
(reports (1 refused))
(count refused-swap 1)
(wake 30)
(order (30 level) (30 master) (30 frame))
(cell desk level 200) (cell desk master 0)
(wake 40 (queue 3 (bundle 35 now (level 9) (level 999))))
(order (40 frame))
(count refused-bundle 1)
(cell desk level 200)
```

### B09

```scenario
(program ab
  (patch (space 2) (channel 0 0 0) (channel 1 0 0) (field 0 byte 0 fades latest (follows)) (field 1 byte 1 fades latest (follows)))
  (type source (variant (silent) (sounds (rec (rank (int 0 2)) (order (int 0 9)) (offers (arr 1 offer))))))
  (result (rec (sources (arr (tag source sounds (rec (rank 2) (order 1) (offers (arr (tag offer word (rec (field 0) (value 51200))))))))) (raw (arr (tag raw free))) (master 255) (blackout false) (identify (arr (tag offer gap))))))
(program ba
  (patch (space 2) (channel 0 0 0) (channel 1 0 0) (field 1 byte 1 fades latest (follows)) (field 0 byte 0 fades latest (follows)))
  (type source (variant (silent) (sounds (rec (rank (int 0 2)) (order (int 0 9)) (offers (arr 1 offer))))))
  (result (rec (sources (arr (tag source sounds (rec (rank 2) (order 1) (offers (arr (tag offer word (rec (field 0) (value 51200))))))))) (raw (arr (tag raw free))) (master 255) (blackout false) (identify (arr (tag offer gap))))))
(start ab)
(wake 5)
(frame (0 200 0) (1 0 rest))
(wake 10 (queue 2 (swap 7 1 ab ba)))
(frame (0 200 0) (1 0 rest))
```

### B11

```scenario
(program fader
  (port level (int 0 255)) (port master (int 0 255))
  (patch (space 1) (channel 0 0 0) (field 0 byte 0 fades latest (follows 0 1)))
  (type source (variant (silent) (sounds (rec (rank (int 0 2)) (order (int 0 9)) (offers (arr 1 offer))))))
  (block desk (cell level (int 0 255) 0) (cell master (int 0 255) 255)
    (on level x (set level x)) (on master x (set master x)))
  (result (rec (sources (arr (tag source sounds (rec (rank 2) (order 1) (offers (arr (tag offer word (rec (field 0) (value (* 256 (cell desk level))))))))))) (raw (arr (tag raw free))) (master (cell desk master)) (blackout false) (identify (arr (tag offer gap))))))
(start fader)
(wake 20 (queue 3 (bundle 5 15 (level 1)) (item 8 level 2)))
(order (8 level) (15 level) (20 frame))
(frame (0 1 0))
(start fader)
(wake 9 (queue 3 (bundle 5 15 (level 1)) (item 8 level 2)))
(frame (0 2 0))
(wake 20)
(order (15 level) (20 frame))
(frame (0 1 0))
```

### B12

The store has 1 place. Both bundles arrive at 5: queue 3 has the place before queue 4.

```scenario
(program fader
  (port level (int 0 255)) (port master (int 0 255))
  (patch (space 1) (channel 0 0 0) (field 0 byte 0 fades latest (follows 0 1)))
  (type source (variant (silent) (sounds (rec (rank (int 0 2)) (order (int 0 9)) (offers (arr 1 offer))))))
  (block desk (cell level (int 0 255) 0) (cell master (int 0 255) 255)
    (on level x (set level x)) (on master x (set master x)))
  (result (rec (sources (arr (tag source sounds (rec (rank 2) (order 1) (offers (arr (tag offer word (rec (field 0) (value (* 256 (cell desk level))))))))))) (raw (arr (tag raw free))) (master (cell desk master)) (blackout false) (identify (arr (tag offer gap))))))
(start fader 1)
(wake 10 (queue 3 (bundle 5 20 (level 10))) (queue 4 (bundle 5 20 (level 20))))
(count held 1) (count refused-bundle 1)
(wake 20)
(frame (0 10 0))
(start fader 1)
(wake 10 (queue 4 (bundle 5 20 (level 20))) (queue 3 (bundle 5 20 (level 10))))
(count held 1) (count refused-bundle 1)
(wake 20)
(frame (0 10 0))
```

### B14

```scenario
(program fader
  (port level (int 0 255)) (port master (int 0 255))
  (patch (space 1) (channel 0 0 0) (field 0 byte 0 fades latest (follows 0 1)))
  (type source (variant (silent) (sounds (rec (rank (int 0 2)) (order (int 0 9)) (offers (arr 1 offer))))))
  (block desk (cell level (int 0 255) 0) (cell master (int 0 255) 255)
    (on level x (set level x)) (on master x (set master x)))
  (result (rec (sources (arr (tag source sounds (rec (rank 2) (order 1) (offers (arr (tag offer word (rec (field 0) (value (* 256 (cell desk level))))))))))) (raw (arr (tag raw free))) (master (cell desk master)) (blackout false) (identify (arr (tag offer gap))))))
(start fader)
(wake 10 (queue 3 (bundle 5 20 (level 10) (bundle 30 (level 20)))))
(count held 2)
(wake 25)
(order (20 level) (25 frame))
(frame (0 10 0))
(wake 35)
(order (30 level) (35 frame))
(frame (0 20 0))
(wake 45 (queue 3 (bundle 40 60 (level 1) (bundle 50 (level 2)))))
(count refused-bundle 1) (count held 2)
(wake 70)
(frame (0 20 0))
```

### B15

```scenario
(program tempo
  (port a (rec)) (port beat (rec (heard (int 0 9223372036854775807)) (published (int 0 9223372036854775807))))
  (patch (space 1))
  (type source (variant (silent) (sounds (rec (rank (int 0 2)) (order (int 0 9)) (offers (arr 1 offer))))))
  (result (rec (sources (arr (tag source silent))) (raw (arr (tag raw free))) (master 255) (blackout false) (identify (arr (tag offer gap))))))
(start tempo)
(wake 2780 (queue 3 (item 2765 a (rec))) (queue 0 (item 2760 beat (rec (heard 2760) (published 2772)))))
(order (2760 beat) (2765 a) (2780 frame))
```

### B16

```scenario
(program floor
  (patch (space 1))
  (type source (variant (silent) (sounds (rec (rank (int 0 2)) (order (int 0 9)) (offers (arr 1 offer))))))
  (block k
    (cell low (int 0 2) (mod -170141183460469231731687303715884105728 3))
    (cell high (int 0 2) (mod 170141183460469231731687303715884105727 3))
    (cell down (int -2 0) (mod 170141183460469231731687303715884105727 -3))
    (cell quotient (int -56713727820156410577229101238628035243 0) (div -170141183460469231731687303715884105728 3)))
  (result (rec (sources (arr (tag source silent))) (raw (arr (tag raw free))) (master 255) (blackout false) (identify (arr (tag offer gap))))))
(start floor)
(cell k low 1) (cell k high 1) (cell k down -2) (cell k quotient -56713727820156410577229101238628035243)
```

### B17

```scenario
(refused fit (program wide
  (patch (space 1))
  (type source (variant (silent) (sounds (rec (rank (int 0 2)) (order (int 0 9)) (offers (arr 1 offer))))))
  (block a (cell c (int 0 9) 0) (each (for i 4294967295 (for j 4294967295 (for k 4294967295 (for l 536870912 (set c 0)))))))
  (block b (cell c (int 0 9) 0) (each (for i 4294967295 (for j 4294967295 (for k 4294967295 (for l 536870912 (set c 0)))))))
  (block d (cell c (int 0 9) 0) (each (for i 4294967295 (for j 4294967295 (for k 4294967295 (for l 536870912 (set c 0)))))))
  (result (rec (sources (arr (tag source silent))) (raw (arr (tag raw free))) (master 255) (blackout false) (identify (arr (tag offer gap)))))))
```

### B18

`each`: the array has the bound 512 × 2, the `set` has 4. The result has 64. The frame instant: 1 + 1028 + 64 = 1093. `work` is 1093 × 1094.

```scenario
(program local
  (patch (space 1) (channel 0 0 0) (field 0 byte 0 fades latest (follows 0 1)))
  (type source (variant (silent) (sounds (rec (rank (int 0 2)) (order (int 0 9)) (offers (arr 1 offer))))))
  (block k (cell a (int 0 255) 0) (cell b (int 0 255) 0)
    (each (let v (build i 512 i)) (set a (clamp 0 255 (at v 14)))))
  (result (rec (sources (arr (tag source sounds (rec (rank 2) (order 1) (offers (arr (tag offer word (rec (field 0) (value (* 256 (cell k a))))))))))) (raw (arr (tag raw free))) (master 255) (blackout false) (identify (arr (tag offer gap))))))
(start local)
(memory 2 1197930)
(bound frame 1094)
(wake 10)
(frame (0 14 0))
(counted frame 1082)
```

### B19

```scenario
(program idle
  (port p (int 0 9)) (port q (rec (a (int 0 9)) (b bool)))
  (patch (space 1))
  (type source (variant (silent) (sounds (rec (rank (int 0 2)) (order (int 0 9)) (offers (arr 1 offer))))))
  (result (rec (sources (arr (tag source silent))) (raw (arr (tag raw free))) (master 255) (blackout false) (identify (arr (tag offer gap))))))
(start idle)
(wake 10 (queue 3 (item 5 p 1) (item 6 q (rec (a 1) (b true)))))
(order (5 p) (6 q) (10 frame))
(bound p 2) (counted p 2)
(bound q 3) (counted q 3)
```

### B20

The space has 4 channels, so channel 6 is the control channel of the virtual dimmer 2. Field 0 follows Master, Blackout and that dimmer. 200 × 128 / 255 = 100.39. 200 × 64 / 255 = 50.2.

```scenario
(program rests
  (patch (space 4)
    (channel 0 0 0) (field 0 byte 0 fades latest (follows 0 1 2))
    (channel 6 255 0) (field 1 byte 6 fades latest (follows)))
  (type source (variant (silent) (sounds (rec (rank (int 0 2)) (order (int 0 9)) (offers (arr 1 offer))))))
  (result (rec (sources (arr (tag source sounds (rec (rank 2) (order 1) (offers (arr (tag offer word (rec (field 0) (value 51200))))))) (tag source silent) (tag source silent))) (raw (arr (tag raw free))) (master 255) (blackout false) (identify (arr (tag offer gap))))))
(program show
  (patch (space 4)
    (channel 0 0 0) (field 0 byte 0 fades latest (follows 0 1 2))
    (channel 6 255 0) (field 1 byte 6 fades latest (follows)))
  (type source (variant (silent) (sounds (rec (rank (int 0 2)) (order (int 0 9)) (offers (arr 1 offer))))))
  (result (rec (sources (arr (tag source sounds (rec (rank 2) (order 1) (offers (arr (tag offer word (rec (field 0) (value 51200))))))) (tag source sounds (rec (rank 1) (order 9) (offers (arr (tag offer word (rec (field 1) (value 32768))))))) (tag source silent))) (raw (arr (tag raw free))) (master 255) (blackout false) (identify (arr (tag offer gap))))))
(program manual
  (patch (space 4)
    (channel 0 0 0) (field 0 byte 0 fades latest (follows 0 1 2))
    (channel 6 255 0) (field 1 byte 6 fades latest (follows)))
  (type source (variant (silent) (sounds (rec (rank (int 0 2)) (order (int 0 9)) (offers (arr 1 offer))))))
  (result (rec (sources (arr (tag source sounds (rec (rank 2) (order 1) (offers (arr (tag offer word (rec (field 0) (value 51200))))))) (tag source sounds (rec (rank 1) (order 9) (offers (arr (tag offer word (rec (field 1) (value 32768))))))) (tag source sounds (rec (rank 2) (order 1) (offers (arr (tag offer word (rec (field 1) (value 16384))))))))) (raw (arr (tag raw free))) (master 255) (blackout false) (identify (arr (tag offer gap))))))
(program held
  (patch (space 4)
    (channel 0 0 0) (field 0 byte 0 fades latest (follows 0 1 2))
    (channel 6 255 0) (field 1 byte 6 fades latest (follows)))
  (type source (variant (silent) (sounds (rec (rank (int 0 2)) (order (int 0 9)) (offers (arr 1 offer))))))
  (result (rec (sources (arr (tag source sounds (rec (rank 2) (order 1) (offers (arr (tag offer word (rec (field 0) (value 51200))))))) (tag source sounds (rec (rank 1) (order 9) (offers (arr (tag offer word (rec (field 1) (value 32768))))))) (tag source sounds (rec (rank 2) (order 1) (offers (arr (tag offer word (rec (field 1) (value 16384))))))))) (raw (arr (tag raw dimmed (rec (slot 2) (byte 255))))) (master 255) (blackout false) (identify (arr (tag offer gap))))))
(start rests) (wake 1) (frame (0 200 0))
(start show) (wake 1) (frame (0 100 0))
(start manual) (wake 1) (frame (0 50 0))
(start held) (wake 1) (frame (0 200 0))
(program whole-space
  (patch (space 524288) (channel 524290 255 0) (field 0 byte 524290 fades latest (follows)))
  (type source (variant (silent) (sounds (rec (rank (int 0 2)) (order (int 0 9)) (offers (arr 1 offer))))))
  (result (rec (sources (arr (tag source silent))) (raw (arr (tag raw free))) (master 255) (blackout false) (identify (arr (tag offer gap))))))
```

### B21

```scenario
(program blink
  (patch (space 2)
    (channel 0 0 0) (field 0 byte 0 fades latest (follows 0 1) identify)
    (channel 1 0 0) (field 1 byte 1 jumps latest (follows)))
  (type source (variant (silent) (sounds (rec (rank (int 0 2)) (order (int 0 9)) (offers (arr 1 offer))))))
  (result (rec (sources (arr (tag source sounds (rec (rank 2) (order 1) (offers (arr (tag offer word (rec (field 0) (value 65280)))))))))
    (raw (arr (tag raw held (rec (channel 0) (byte 255))))) (master 0) (blackout false) (identify (arr (tag offer word (rec (field 0) (value 65280))) (tag offer word (rec (field 1) (value 65280))))))))
(program dark
  (patch (space 2)
    (channel 0 0 0) (field 0 byte 0 fades latest (follows 0 1) identify)
    (channel 1 0 0) (field 1 byte 1 jumps latest (follows)))
  (type source (variant (silent) (sounds (rec (rank (int 0 2)) (order (int 0 9)) (offers (arr 1 offer))))))
  (result (rec (sources (arr (tag source sounds (rec (rank 2) (order 1) (offers (arr (tag offer word (rec (field 0) (value 65280)))))))))
    (raw (arr (tag raw held (rec (channel 0) (byte 255))))) (master 0) (blackout true) (identify (arr (tag offer word (rec (field 0) (value 65280))) (tag offer word (rec (field 1) (value 65280))))))))
(program unmarked
  (patch (space 2)
    (channel 0 0 0) (field 0 byte 0 fades latest (follows 0 1))
    (channel 1 0 0) (field 1 byte 1 jumps latest (follows)))
  (type source (variant (silent) (sounds (rec (rank (int 0 2)) (order (int 0 9)) (offers (arr 1 offer))))))
  (result (rec (sources (arr (tag source sounds (rec (rank 2) (order 1) (offers (arr (tag offer word (rec (field 0) (value 65280)))))))))
    (raw (arr (tag raw held (rec (channel 0) (byte 255))))) (master 0) (blackout false) (identify (arr (tag offer word (rec (field 0) (value 65280))) (tag offer word (rec (field 1) (value 65280))))))))
(start blink) (wake 1) (frame (0 255 identify) (1 0 rest))
(start dark) (wake 1) (frame (0 0 raw) (1 0 rest))
(start unmarked) (wake 1) (frame (0 0 raw) (1 0 rest))
```

### B22

The word 4660 is 18 and 52. The byte field offers 200.

```scenario
(program clash
  (patch (space 2) (channel 0 0 0) (channel 1 0 0)
    (field 0 word 0 1 fades latest (follows))
    (field 1 byte 1 fades latest (follows)))
  (type source (variant (silent) (sounds (rec (rank (int 0 2)) (order (int 0 9)) (offers (arr 1 offer))))))
  (result (rec (sources (arr (tag source sounds (rec (rank 2) (order 1) (offers (arr (tag offer word (rec (field 0) (value 4660))))))) (tag source sounds (rec (rank 2) (order 2) (offers (arr (tag offer word (rec (field 1) (value 51200))))))) )) (raw (arr (tag raw free))) (master 255) (blackout false) (identify (arr (tag offer gap))))))
(program clash-other-way
  (patch (space 2) (channel 0 0 0) (channel 1 0 0)
    (field 0 word 0 1 fades latest (follows))
    (field 1 byte 1 fades latest (follows)))
  (type source (variant (silent) (sounds (rec (rank (int 0 2)) (order (int 0 9)) (offers (arr 1 offer))))))
  (result (rec (sources (arr (tag source sounds (rec (rank 2) (order 2) (offers (arr (tag offer word (rec (field 0) (value 4660))))))) (tag source sounds (rec (rank 2) (order 1) (offers (arr (tag offer word (rec (field 1) (value 51200))))))) )) (raw (arr (tag raw free))) (master 255) (blackout false) (identify (arr (tag offer gap))))))
(start clash) (wake 1) (frame (0 18 0) (1 200 1))
(start clash-other-way) (wake 1) (frame (0 18 0) (1 52 0))
```

### B23

```scenario
(program pair
  (patch (space 2) (channel 0 0 0) (channel 1 0 0) (field 0 word 0 1 fades latest (follows 1)))
  (type source (variant (silent) (sounds (rec (rank (int 0 2)) (order (int 0 9)) (offers (arr 1 offer))))))
  (result (rec (sources (arr (tag source sounds (rec (rank 2) (order 1) (offers (arr (tag offer word (rec (field 0) (value 65535))))))))) (raw (arr (tag raw free))) (master 255) (blackout true) (identify (arr (tag offer gap))))))
(start pair) (wake 1) (frame (0 0 0) (1 0 0))
(refused part (program halves (patch (space 2) (channel 0 0 0 fades latest (follows)) (channel 1 0 0 fades latest (follows 1)))))
```

### B24

```scenario
(program up
  (patch (space 1) (channel 0 0 0) (field 0 byte 0 fades highest (follows)))
  (type source (variant (silent) (sounds (rec (rank (int 0 2)) (order (int 0 9)) (offers (arr 2 offer))))))
  (result (rec (sources (arr (tag source sounds (rec (rank 2) (order 1) (offers (arr
    (tag offer word (rec (field 0) (value 256))) (tag offer word (rec (field 0) (value 65280))))))))) (raw (arr (tag raw free))) (master 255) (blackout false) (identify (arr (tag offer gap))))))
(program down
  (patch (space 1) (channel 0 0 0) (field 0 byte 0 fades highest (follows)))
  (type source (variant (silent) (sounds (rec (rank (int 0 2)) (order (int 0 9)) (offers (arr 2 offer))))))
  (result (rec (sources (arr (tag source sounds (rec (rank 2) (order 1) (offers (arr
    (tag offer word (rec (field 0) (value 65280))) (tag offer word (rec (field 0) (value 256))))))))) (raw (arr (tag raw free))) (master 255) (blackout false) (identify (arr (tag offer gap))))))
(program first
  (patch (space 1) (channel 0 0 0) (field 0 byte 0 fades latest (follows)))
  (type source (variant (silent) (sounds (rec (rank (int 0 2)) (order (int 0 9)) (offers (arr 2 offer))))))
  (result (rec (sources (arr (tag source sounds (rec (rank 2) (order 1) (offers (arr
    (tag offer word (rec (field 0) (value 1792))) (tag offer word (rec (field 0) (value 2304))))))))) (raw (arr (tag raw free))) (master 255) (blackout false) (identify (arr (tag offer gap))))))
(start up) (wake 1) (frame (0 255 0))
(start down) (wake 1) (frame (0 255 0))
(start first) (wake 1) (frame (0 7 0))
```

### B25

```scenario
(program many
  (patch (space 1) (channel 0 0 0) (field 0 byte 0 fades latest (follows)))
  (type source (variant (silent) (sounds (rec (rank (int 0 2)) (order (int 0 9)) (offers (arr 1 offer))))))
  (result (rec
    (sources (build i 65533 (if (= i 1) (tag source sounds (rec (rank 2) (order 1) (offers (arr (tag offer word (rec (field 0) (value 256))))))) (if (= i 65532) (tag source sounds (rec (rank 2) (order 1) (offers (arr (tag offer word (rec (field 0) (value 512))))))) (tag source silent)))))
    (raw (arr (tag raw free))) (master 255) (blackout false) (identify (arr (tag offer gap))))))
(start many) (wake 1) (frame (0 1 1))
```

### B28

```scenario
(refused-part read
  (block show (cell strength (int 0 255) 123))
  (block manual (cell got (int 0 255) 0) (each (set got (cell show strength)))))
```

### B30

```scenario
(refused-part before (block b (cell c (int 0 9) 0) (each (let x (call later)))) (fn later () (int 1 1) 1))
```

### B32

43 × 10⁹ / 2³² = 10.01.

```scenario
(program fader
  (port level (int 0 255)) (port master (int 0 255))
  (patch (space 1) (channel 0 0 0) (field 0 byte 0 fades latest (follows 0 1)))
  (type source (variant (silent) (sounds (rec (rank (int 0 2)) (order (int 0 9)) (offers (arr 1 offer))))))
  (block desk (cell level (int 0 255) 0) (cell master (int 0 255) 255)
    (on level x (set level x)) (on master x (set master x)))
  (result (rec (sources (arr (tag source sounds (rec (rank 2) (order 1) (offers (arr (tag offer word (rec (field 0) (value (* 256 (cell desk level))))))))))) (raw (arr (tag raw free))) (master (cell desk master)) (blackout false) (identify (arr (tag offer gap))))))
(start fader)
(wake 10 (queue 3 (bundle 5 (osc 43) (level 7))))
(count held 1)
(frame (0 0 0))
(wake 11)
(order (11 level) (11 frame))
(frame (0 7 0))
```

### B33

```scenario
(refused Mixer (program one
  (patch (space 1) (channel 0 0 0) (field 0 byte 0 fades latest (follows 0 1)))
  (type source (variant (silent) (sounds (rec (rank (int 0 2)) (order (int 0 9)) (offers (arr 1 offer))))))
  (result (rec (sources (arr (tag source silent))) (raw (arr (tag raw free))) (master 255) (blackout 1) (identify (arr (tag offer gap)))))))
```
