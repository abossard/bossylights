# The semantics of the engine core (#519, Phase 1)

Status: Phase 1, part 1 of 2, before its first breaker round. This part gives the language, the machine and the swap. Part 2 gives the engine of today as a program: the Clock, the plays with `Lingering` (K7), the curves, and each row of `who-wins.md`. The list is at the end.

The executable form of this page is [reference/](reference/). Each block below that starts with `scenario` is run from this page by `reference/tests/page.rs`. To run them, or a scenario of your own:

`cd docs/design/vm/reference && CARGO_TARGET_DIR=/tmp/519-reference-target cargo run --example run -- ../semantics.md`

## The whole semantics in one picture

```mermaid
flowchart LR
  IN["Items of wake N<br/>commands, beats,<br/>bundles, swaps"] --> ORD["Order<br/>by effective time,<br/>queue, place"]
  ORD --> INST["One instant for each item<br/>each block, in the written order"]
  ST[("Cells<br/>the state,<br/>fixed shape")] <--> INST
  INST --> FR["Frame instant<br/>then the result:<br/>a pure expression"]
  FR --> MIX["The one Mixer<br/>who-wins.md"]
  MIX --> OUT(["Frame N<br/>1 byte for each channel"])
```

| Layer | Is | Decides |
|---|---|---|
| **Kernel** | types and expressions. Each expression has a value, a range and a cost bound | what a value is |
| **Block** | cells, and statements that set them | what the state is and who writes it |
| **Program** | ports, a patch, blocks in an order, one result | what a frame is made from |
| **Machine** | the wake, the order of items, the swap, the Mixer | when each thing happens. A program cannot change it |

## Decisions

Each one is a target for the breakers. Sources: [sources.md](sources.md), "Earlier work, ideas only".

| # | Decision | Why | Source |
|---|---|---|---|
| D1 | Synchronous dataflow in its scheduled form. An instant runs each block once, in the order of the program text. A block reads the cells of a block before it as they are in this instant, and the cells of a block after it as they were at the end of the instant before | that second read is the delay of Lustre (`pre`). So a loop without a delay cannot be written, and no check for it is needed. Memory and time have a bound by construction | Halbwachs and others 1991; Benveniste and others 2003: "block diagrams contain no zero-delay loops" |
| D2 | A block is a definition in the kernel, not native code. The engine may run a native form of a block when differential tests show equal results (Phase 3) | the cost bound of K2 comes from the text. A new effect is data, loaded live | Wilhelm and others 2008; the eBPF verifier |
| D3 | One kind of number: the integer with a range in its type. Each range fits a signed integer of 128 bits | the check refuses each overflow, each division by 0 and each index outside an array. Floats cannot give equal bytes on two machines. Each number of the engine of today is an integer with a written rounding (`engine-core/src/evaluate.rs:160-480`) | |
| D4 | The logical instant is one item, not one wake. A wake is a list of instants and then one frame instant | a wake of the engine of today applies each command after the clock settles to its time (`engine/src/tick.rs:403-494`) | |
| D5 | The Mixer is a part of the machine. The result of a program is what the Mixer reads: offers, raw holds and levels. No expression makes a frame byte | `AGENTS.md`: who wins "is decided only in the Mixer table" | `docs/design/who-wins.md` |
| D6 | The state is in cells. Only the block that owns a cell sets it. A function reads no cell | a swap needs the identity and the type of each part of the state (K5) | |
| D7 | A swap is an item in the order of the wake. It has a map with one entry for each cell of the new program: `keep`, `start` or `convert`. A swap instant runs no block | K5 and its laws | Erlang `code_change`; scsynth node replace |
| D8 | The text form is lists in parentheses: the form that is checked is the form that is written | no rule of precedence that a reader and the interpreter can read in two ways | |
| D9 | K7 is not a rule of the machine. The machine gives the outcomes of the outputs to the program as items. The block that owns a source keeps it in `Lingering` | only that block has the values that the source must still offer. Part 2 has the state tables | `contract.md`, K7 |
| D10 | Chance is not in the language. A hash of (seed, cell, slot) is an expression | law L1 | `docs/design/effects.md`, part 3 |

## V. Values and types

| Type | Written | Its values | Size |
|---|---|---|---|
| Integer | `(int lo hi)` | each integer from `lo` to `hi`, both in it. `lo` ≤ `hi` | 1 |
| Truth value | `bool` | `true`, `false` | 1 |
| Record | `(rec (name T) ...)` | one value for each name, in the written order. `(rec)` has one value | the sum of its parts |
| Variant | `(variant (tag T) ...)` | one of the tags, with a value of the type of that tag. `(tag)` is short for `(tag (rec))` | 1 + the largest part |
| Array | `(arr n T)` | `n` values of `T`. `n` is 1 or more and is known at load | `n` × the size of `T` |

Type `A` is **within** type `B` when each value of `A` is a value of `B`: an integer range inside the other, the same names, tags and lengths, and each part within its part. The **join** of two types is the smallest type that both are within. Two types of different shape have no join.

There is no other type: no function as a value, no text, no float, no pointer, no type that names itself. The size of a type is the number of integers that the machine keeps for one value.

## E. Expressions

An expression has no effect. The check gives each expression a type and a **bound** with no input. The run gives it a value and a **count**. `n`, `lo` and `hi` are numbers or constants, known at load.

| Form | Type. Refused when | Value | Count (the parts are added) |
|---|---|---|---|
| a number, `true`, `false`, a name | `(int n n)`, `bool`, the type of the name | | 0 |
| `(let x a body)` | of `body`, with `x` as `a` | | 0 |
| `(+ a b)` `(- a b)` `(* a b)` `(min a b)` `(max a b)` `(neg a)` `(abs a)` | the exact range of the results. Refused when that range does not fit 128 bits | | 1 |
| `(div a b)` `(mod a b)` | `div`: the least and the greatest of the four corners. `mod`: 0 to `hi(b)` − 1 for a positive `b`, `lo(b)` + 1 to 0 for a negative `b`. Refused when the range of `b` has 0 | `div` rounds toward minus infinity. `mod` is `a − b × (div a b)` | 1 |
| `(clamp lo hi a)` | `(int lo hi)` | `lo` when `a` < `lo`, `hi` when `a` > `hi`, else `a` | 1 |
| `(in x a lo hi then else)` | the join of both. `x` is `(int lo hi)` in `then` | `then` when `lo` ≤ `a` ≤ `hi`, else `else` | 1 + the branch that runs |
| `(= a b)` `(< a b)` `(<= a b)` | `bool`. Integers only | | 1 |
| `(and a b)` `(or a b)` `(not a)` | `bool`. Both parts run | | 1 |
| `(if c a b)` | the join of `a` and `b` | | 1 + the branch that runs |
| `(rec (name a) ...)` | the record of the types | | 1 + the size of the value |
| `(get r name)` | the type of that part | | 1 |
| `(with r name a)` | the type of `r` with that part as `a` | a copy of `r` with the new part | 1 + the size of the value |
| `(tag T name a)` | `T`. Refused when `a` is not within the type of the tag. `(tag T name)` has the value of `(rec)` | | 1 + the size of the value |
| `(match v (tag x body) ...)` | the join of the bodies. Refused when a tag is missing or there twice | the body of the tag of `v`, with `x` as its value | 1 + the body that runs |
| `(arr a b ...)` | `(arr n J)`, `J` the join of the parts | | 1 + the size of the value |
| `(build i n body)` | `(arr n T)`. `i` is `(int 0 n-1)` | `body` for `i` = 0 to `n` − 1 | for each `i`: 1 + the size of the part + `body` |
| `(at v i)` | the type of a part. Refused when the type of `i` is not within `(int 0 n-1)` | | 1 |
| `(put v i a)` | `(arr n J)`, `J` the join of the part type and `a`. The same rule for `i` | a copy with the new part | 1 + the size of the value |
| `(for i n (x T start) body)` | `T`. Refused when `start` or `body` is not within `T` | `x` starts as `start`. For `i` = 0 to `n` − 1, `x` becomes `body` | for each `i`: 1 + `body` |
| `(call f a ...)` | the result type of `f`. Refused when a value is not within the type of its parameter, or when `f` is not defined before this text | the body of `f`, which sees only its parameters | 1 + the body |
| `(cell c)` `(cell b c)` | the type of the cell. Only in a block and in the result | the cell as it is now. `(cell c)` is a cell of this block | 1 |
| `(old b c)` | the type of that cell of the old program. Only in the map of a swap | | 1 |

The **bound** of a form is its count with two changes: a branch counts as its most expensive arm, and a made value counts as the size of its type. The size of a value is never more than the size of its type: a variant value has the size 1 + its part. So the count is never more than the bound.

Parts run from left to right. An expression that the check accepts has a value for each input: `tests/sound.rs` runs 19,178 accepted expressions from a generator, each on 4 inputs, and finds no error, no value outside its type and no count above its bound. The check refused 10,822 others.

## B. Blocks

| Part | Written | Rule |
|---|---|---|
| Cell | `(cell name T start)` | `start` is an expression with no name and no cell. Refused when it is not within `T` |
| Each | `(each statement ...)` | runs in each instant, before the statements of the port |
| On | `(on port x statement ...)` | runs in an instant of that port, with `x` as the value of the item. At most one for each port |

In a block, `at` is the time of the instant and `n` is the number of the wake. Both are `(int 0 9223372036854775807)`. No other time can be read.

| Statement | Rule | Count |
|---|---|---|
| `(let x a)` | names `a` to the end of its list | 0 |
| `(set c a)` `(set (c selector ...) a)` | `c` is a cell of this block. A selector is the name of a part, or `(at i)`. Refused when `a` is not within the type of the place. The indexes run first, from left to right, then `a`, then the write | 1 + the size of the value |
| `(if c (statement ...) (statement ...))` | | 1 + the list that runs |
| `(in x a lo hi (statement ...) (statement ...))` | as the expression | 1 + the list that runs |
| `(match v (tag x statement ...) ...)` | each tag once | 1 + the list that runs |
| `(for i n statement ...)` | `i` = 0 to `n` − 1 | for each `i`: 1 + the list |

Statements run in the written order. A read of a cell after a `set` gives the new value.

## P. A program

`(program name part ...)`. Each part can name only a constant, a type or a function that is written before it. So no function calls itself, and no type names itself.

| Part | Written | Rule |
|---|---|---|
| Constant | `(const name a)` | an integer expression with no name and no cell |
| Type | `(type name T)` | |
| Function | `(fn name ((x T) ...) T body)` | refused when `body` is not within the result type |
| Port | `(port name T)` | where an item can go. `frame` is a port of each program, with the type `(rec)`. Only the machine sends to it |
| Patch | `(patch (space n) (channel at rest dark fades\|jumps latest\|highest (follows slot ...)) ... (field byte at) (field word coarse fine) ...)` | once. What the fixture files say about each channel (`who-wins.md`). `n` channels, 1 to 524,288 (1,024 universes). A field has the number of its place, from 0. Refused: a channel that is patched twice, a field with a channel that is not patched or that is in a field before it |
| Block | `(block name part ...)` | cells first, then `each`, then the `on` parts. The statements can read each cell of the program |
| Result | `(result a)` | last. An expression over the cells, `at` and `n`. Its type must be what the Mixer reads |

The patch defines two types. `offer` is `(variant (gap) (word (rec (field (int 0 F-1)) (value (int 0 65535)))))` for `F` fields; with no field it has only `gap`. `raw` is `(variant (free) (held (rec (channel (int 0 n-1)) (byte (int 0 255)))))`.

**What the Mixer reads:** `(rec (sources (arr S source)) (raw (arr R raw)) (levels (arr 8 (int 0 255))))`, where `source` is `(variant (silent) (sounds (rec (rank (int 0 2)) (order (int 0 9223372036854775807)) (offers (arr K offer)))))`. `S`, `R` and `K` are the choice of the program. Each part can be a type within the part that is written here. Rank 0 is Autopilot, 1 is Show, 2 is Manual. Level 0 is Master, level 1 is Blackout (0 is on), levels 2 to 7 are the virtual dimmers.

## M. The Mixer

The Mixer is `who-wins.md`, rules 1 to 3 and "After the winner". Its executable form is `reference/src/mix.rs`: 18 rows of `who-wins.md` with bytes worked by hand (`tests/who_wins.rs`), and 0 differences against `engine_core::frame` on 20,000 generated cases (`tests/old_engine_mix.rs`). Identify is not in it yet: part 2.

The machine makes the rules total for each result that a program can give:

| Case | Rule |
|---|---|
| Two sources offer one field with equal rank, equal distance from dark (with `highest`) and equal order | the source with the lower place in `sources` wins |
| One source has two offers for one field | the offer with the later place in its `offers` stays |
| Two raw holds name one channel | the hold with the later place in `raw` stays |
| A channel that is not patched | 0, tag rest. A raw hold can set it. It follows nothing |

Frame N has one byte and one tag (rest, raw, or the place of the source) for each channel of the space.

## F. Wake N

`wake : (machine, time T, the taken entries of each queue) -> (machine', frame N)`

The machine is: the program, the value of each cell, `now` (the time of the last instant, 0 at start), N, the store of held bundles with its number of places, one serial counter for each queue, and the counts. An entry is an item `(stamp, port, value)`, a bundle `(stamp, tag, items)` or a swap `(stamp, the swap)`. The stamp is the clock value that the adapter read before the queue (`contract.md`, N5). Each queue has a number: 0 is the beat queue, 1 is the reading queue of the Clock, 2 and up are the command queues by the number of their input. Each queue has a **place** for step 6: the command queues come first, by their number, then the beat queue, then the reading queue. So at equal times a command goes before a beat (O1: `contract.md`, N5; `tempo-feeds.md`, 5c).

| Step | Rule |
|---|---|
| 1 | N becomes N + 1 |
| 2 | Each entry gets the next serial of its queue, in queue order |
| 3 | A bundle with a tag time greater than T goes to the store. When the store is full, the bundle is refused whole and counted (N8) |
| 4 | Each other entry gets an **effective time**. A bundle with a tag time: the greater of its stamp and its tag. Each other entry: its stamp. Then, in queue order, each effective time is raised to the effective time of the entry before it in its queue in this wake. So the order of a queue stays |
| 5 | Each held bundle with a tag time of T or less leaves the store. Its effective time is its tag, and it keeps its queue and its serial |
| 6 | All these entries are put in one order: effective time, then the place of the queue, then serial |
| 7 | For each entry in that order: an item is one instant; a bundle is one instant for each of its items, in packet order, all at one time; a swap is part S. The time of an instant is the greater of the effective time and `now`. Then `now` is that time |
| 8 | The frame instant: its time is the greater of T and `now`. Its port is `frame` |
| 9 | The result is evaluated in the frame instant, after the blocks. The Mixer makes frame N from it and from the patch |

**An instant** of port `p` with value `v`: for each block in the written order, its `each` statements run, then its `on p` statements. An item is **refused** and counted, and nothing runs and `now` stays, when the program has no port `p`, when `v` is not a value of the type of `p`, or when `p` is `frame`.

So frame N is a function of the program, the cells after frame N−1, T, and the entries. Which outputs are due does not enter it: each output that is served in wake N gets parts of this one frame. The program gets two more kinds of item on its ports: the outcomes of the outputs with w(o), and the attached outputs with stay(o) (D9, part 2).

## S. A swap

A swap is prepared off the tick, against the program that it replaces: `from`. It brings the new program and a map with exactly one entry for each cell of the new program.

| Entry | The new cell gets | Refused at preparation when |
|---|---|---|
| `(block cell keep)` | the value of the cell with the same block name and cell name in `from` | `from` has no such cell, or its type is not within the new type |
| `(block cell start)` | its start value | |
| `(block cell (convert a))` | the value of `a`, which reads cells of `from` with `(old b c)` | `a` is not within the new type |

| # | Rule at the tick |
|---|---|
| S1 | A swap is an entry in the order of the wake (step 6). Each instant before it runs the old program. Each instant after it runs the new one |
| S2 | When the name of the program of the machine is not `from`, the swap is refused and counted, and nothing changes. Each prepared program has a name that no other program of the run has |
| S3 | Each entry of the map reads the cells of the old program as they were before the swap. Then the machine has the new program and the new cells. No block runs, and `now` stays |
| S4 | When the old program made no frame, it is counted as replaced before use (K5) |
| S5 | The count of a swap is, for each cell, 1 + the size of the value, plus the count of each `convert`. Its bound uses the sizes of the types. Phase 2 can give `keep` a smaller count |

So frame N−1 is whole from one program, and frame N is whole from the newest program before the cutoff: the frame instant is the last instant of a wake.

## X. What the language cannot express

| Not expressible | What stops it |
|---|---|
| A function that calls itself, also through another function | a part names only what is written before it |
| A loop with no constant bound | `for` and `build` take a number that is known at load. There is no other loop |
| A value of a size that is not known at load | each type has one size. No type names itself |
| A read of a clock, a file, a device, or chance | no such form. The time is `at`, the same for each block of an instant |
| A loop in the graph without a delay | D1: the read of a later block is the value of the instant before |
| An integer outside its range, a division by 0, an index outside an array | the type rules of part E |
| A write to the cell of another block | `set` takes a cell of its own block |
| A frame byte that the Mixer did not make | the result has the type that the Mixer reads, and no form makes a frame |
| A source that reads the output of the Mixer | the frame is not a value of the language. The control channels of the virtual dimmers are levels of the result |
| Memory that grows | the cells have fixed types. A name lives to the end of its list |

## C. The cost bound and the memory

| | Rule |
|---|---|
| Bound of a port | the sum, over the blocks, of the bound of `each` and of the `on` part of that port. For `frame`: plus the bound of the result |
| Bound of a wake | for each instant, the bound of its port; for each swap, its bound; plus the count of the Mixer, a formula of the offers and the channels (Phase 2) |
| Refusal | the engine refuses a program whose bounds, at the largest wake of K4, are more than the unit budget (K2). The unit budget is a number of Phase 2 |
| Memory | the sum of the sizes of the cell types, plus the largest depth of names. Both are known at load |

## L. The laws

| # | Law | Checked by |
|---|---|---|
| L1 | The same inputs give the same frame | `tests/page.rs` runs each scenario twice. No form reads a clock or chance |
| L2 | A frame does not depend on the rate of an output | (a) by part F: the due outputs are not an input. (b) an added wake with no entry changes no later frame when no later entry has a stamp before its time: **not checked yet**, part 2, with the Clock |
| L3 | Each press stays for the stay time of each attached output. A release never waits | **part 2** (D9) |
| L4 | A swap obeys K5 | scenario 5: S1, S3 |
| L5 | A swap keeps each play, hold, Blackout, Master and the Clock | scenario 5 for `keep`. For the cells of the engine program: **part 2** |
| L6 | A refused swap leaves the state as it was | scenario 5: at preparation and at the tick (S2) |
| L7 | Replaced before use: the state is the result of each map in turn, with no instant between | scenario 5: two swaps at one cutoff (S3, S4) |
| L8 | Two swaps in two wakes give the state of the interpreter that runs them in turn | by S1 to S3: there is no other rule. Generated swaps: **part 2** |
| L9 | Each program ends within its cost bound | the machine of the reference stops with `LAW` when the count of an instant or of a swap is more than its bound. `tests/sound.rs` |
| L10 | Memory after the load is constant | the machine of the reference stops with `LAW` when a cell has a value outside its type, after each instant |
| L11 | The order of offers does not matter | part M makes the order of the Mixer total. `tests/who_wins.rs` runs each row in both orders |

## Examples

Each expected byte and count below is worked by hand from the rules of this page.

### 1. A fader and Master

`(frame (channel byte who) ...)` states bytes of the last frame; `who` is `rest`, `raw` or the place of a source. `(order (time port) ...)` states the instants of the last wake.

| Wake | Item | Byte of channel 0 | Worked |
|---|---|---|---|
| 1 | none | 0 | the source offers the word 0 |
| 2 | `level` 200 | 200 | the word is 200 × 256; a byte field takes the high byte |
| 3 | `master` 128 | 100 | 0 + 200 × 128 / 255 = 100.39 |
| 4 | `level` 3 | 2 | 3 × 128 / 255 = 1.506: rounded half away from dark |

Counts: `(set level x)` is 1 + 1. The result has the bound 99 and the count 86. `offer` has the size 3, the source type 6, `raw` 3. The bound of `levels` is 8 × (1 + 1 + 3); its count is 5 + 7 × 4, because only `i` = 0 reads the cell. `(tag raw free)` has the bound 1 + 3 and the count 1 + 1.

```scenario
(program fader
  (port level (int 0 255))
  (port master (int 0 255))
  (patch (space 2)
    (channel 0 0 0 fades latest (follows 0 1))
    (field byte 0))
  (type source (variant (silent) (sounds (rec (rank (int 0 2)) (order (int 0 9)) (offers (arr 1 offer))))))
  (block desk
    (cell level (int 0 255) 0)
    (cell master (int 0 255) 255)
    (on level x (set level x))
    (on master x (set master x)))
  (result (rec
    (sources (arr (tag source sounds (rec (rank 2) (order 1)
      (offers (arr (tag offer word (rec (field 0) (value (* 256 (cell desk level)))))))))))
    (raw (arr (tag raw free)))
    (levels (build i 8 (if (= i 0) (cell desk master) 255))))))
(start fader)
(wake 1000)
(frame (0 0 0) (1 0 rest))
(wake 2000 (queue 2 (item 1500 level 200)))
(frame (0 200 0))
(order (1500 level) (2000 frame))
(bound level 2) (counted level 2)
(bound frame 99) (counted frame 86)
(wake 3000 (queue 2 (item 2500 master 128)))
(frame (0 100 0))
(wake 4000 (queue 2 (item 3500 level 3)))
(frame (0 2 0))
```

### 2. The delay

Two programs with the same two blocks in two orders. `a` adds 1 to `y` of `b`. `b` copies `x` of `a`.

| After instant | `a` first: x, y | `b` first: x, y | Why |
|---|---|---|---|
| 1 | 1, 1 | 1, 0 | `b` first reads `x` of the instant before: 0 |
| 2 | 2, 2 | 2, 1 | |

```scenario
(program a-first
  (port tick (rec))
  (patch (space 1))
  (type source (variant (silent) (sounds (rec (rank (int 0 2)) (order (int 0 9)) (offers (arr 1 offer))))))
  (block a (cell x (int 0 100) 0) (on tick v (set x (clamp 0 100 (+ (cell b y) 1)))))
  (block b (cell y (int 0 100) 0) (on tick v (set y (cell a x))))
  (result (rec (sources (arr (tag source silent))) (raw (arr (tag raw free))) (levels (build i 8 255)))))
(program b-first
  (port tick (rec))
  (patch (space 1))
  (type source (variant (silent) (sounds (rec (rank (int 0 2)) (order (int 0 9)) (offers (arr 1 offer))))))
  (block b (cell y (int 0 100) 0) (on tick v (set y (cell a x))))
  (block a (cell x (int 0 100) 0) (on tick v (set x (clamp 0 100 (+ (cell b y) 1)))))
  (result (rec (sources (arr (tag source silent))) (raw (arr (tag raw free))) (levels (build i 8 255)))))
(start a-first)
(wake 100 (queue 2 (item 10 tick (rec))))
(cell a x 1) (cell b y 1)
(wake 200 (queue 2 (item 110 tick (rec))))
(cell a x 2) (cell b y 2)
(start b-first)
(wake 100 (queue 2 (item 10 tick (rec))))
(cell a x 1) (cell b y 0)
(wake 200 (queue 2 (item 110 tick (rec))))
(cell a x 2) (cell b y 1)
```

### 3. The order of a wake

The store has 1 place. The cell `last` keeps the last value that a port got.

| Wake, T | Entry | Effective time | Why |
|---|---|---|---|
| 1, 1000 | queue 2: item, stamp 600 | 600 | |
| | queue 0: item, stamp 700 | 700 | |
| | queue 2: bundle, stamp 650, tag 900 | 900 | the tag is not after T, so it applies now, at its tag |
| | queue 2: item, stamp 660 | 900 | raised to the bundle before it in its queue |
| | queue 3: item, stamp 900 | 900 | after queue 2: the queue number |
| | queue 0: item, stamp 900 | 900 | a beat. After each command of the same time (O1) |
| | queue 3: bundle, tag 5000 | held | |
| | queue 3: bundle, tag 6000 | refused | the store is full |
| 2, 5000 | queue 2: items, stamps 4000 and 5000 | 4000, 5000 | |
| | the held bundle | 5000 | after the item of queue 2 at 5000: queue 3 |
| 3, 5500 | queue 2: item, stamp 100 | 100, runs at 5000 | `now` is 5000 |
| | item to a port that is not there; item with the value 77 | refused | |

```scenario
(program log
  (port a (int 0 9))
  (port b (int 0 9))
  (patch (space 1))
  (type source (variant (silent) (sounds (rec (rank (int 0 2)) (order (int 0 9)) (offers (arr 1 offer))))))
  (block seen (cell last (int 0 9) 0) (on a x (set last x)) (on b x (set last x)))
  (result (rec (sources (arr (tag source silent))) (raw (arr (tag raw free))) (levels (build i 8 255)))))
(start log 1)
(wake 1000
  (queue 0 (item 700 b 1) (item 900 b 6))
  (queue 2 (item 600 a 1) (bundle 650 900 (a 2) (b 2)) (item 660 a 3))
  (queue 3 (item 900 a 4) (bundle 950 5000 (a 5)) (bundle 960 6000 (a 6))))
(order (600 a) (700 b) (900 a) (900 b) (900 a) (900 a) (900 b) (1000 frame))
(cell seen last 6)
(count held 1) (count refused-bundle 1)
(wake 5000 (queue 2 (item 4000 a 7) (item 5000 a 8)))
(order (4000 a) (5000 a) (5000 a) (5000 frame))
(cell seen last 5)
(wake 5500 (queue 2 (item 100 a 9) (item 5200 nothing 1) (item 5300 a 77)))
(order (5000 a) (5500 frame))
(cell seen last 9)
(count refused-item 2)
```

### 4. Refused at load

Each `refused-part` line puts its parts into the smallest program, which is accepted alone. The last line is a whole program whose result is an array of bytes. The word after `refused-part` or `refused` must be in the reason.

```scenario
(refused-part before (fn f ((x (int 0 9))) (int 0 9) (call f x)))
(refused-part constant (fn f ((n (int 1 9))) (int 0 9) (for i n (x (int 0 9) 0) x)))
(refused-part type (type t (rec (next t))))
(refused-part expression (fn f () (int 0 9) (clock)))
(refused-part here (block a (cell c (int 0 9) 0)) (fn f () (int 0 9) (cell a c)))
(refused-part divisor (fn f ((x (int 0 9))) (int 0 9) (div 9 x)))
(refused-part fit (fn f ((x (int 0 9))) (int 0 9) (clamp 0 9 (* 170141183460469231731687303715884105727 (+ x 2)))))
(refused-part index (fn f ((a (arr 4 bool)) (i (int 0 4))) bool (at a i)))
(refused-part outside (block b (cell c (int 0 9) 0) (each (set c (+ (cell c) 1)))))
(refused-part cell (block a (cell c (int 0 9) 0)) (block b (each (set c 1))))
(refused-part each (type t (variant (x) (y))) (fn f ((v t)) (int 0 9) (match v (x u 1))))
(refused Mixer (program bytes (patch (space 1)) (block a (cell c (int 0 255) 0)) (result (arr (cell a c)))))
```

### 5. Swaps

Three programs with one block, `desk`. `v1`: the byte is `level`. `v2`: one more cell, `dim`, starts at 128 and is the Master level. `v3`: the cell is a 16-bit word, `level16`.

| Wake | Entries | Program of the frame | State | Byte | Worked |
|---|---|---|---|---|---|
| 1 | `level` 200 | v1 | level 200 | 200 | |
| 2 | swap to v2: `level` keep, `dim` start | v2 | level 200, dim 128 | 100 | 200 × 128 / 255 = 100.39 |
| 3 | swap to v3: `level16` = 257 × level; then `level` 5 | v3 | level16 1285 | 5 | v3 runs the item: 5 × 257. The high byte of 1285 is 5 |
| 4 | swap to v1: level = level16 div 257; swap to v2 | v2 | level 5, dim 128 | 3 | v1 made no frame: replaced before use. 5 × 128 / 255 = 2.51 |
| 5 | a swap that was prepared against v1 | v2 | as before | 3 | refused at the tick (S2) |

```scenario
(program v1
  (port level (int 0 255))
  (patch (space 1) (channel 0 0 0 fades latest (follows 0 1)) (field byte 0))
  (type source (variant (silent) (sounds (rec (rank (int 0 2)) (order (int 0 9)) (offers (arr 1 offer))))))
  (block desk (cell level (int 0 255) 0) (on level x (set level x)))
  (result (rec
    (sources (arr (tag source sounds (rec (rank 2) (order 1) (offers (arr (tag offer word (rec (field 0) (value (* 256 (cell desk level)))))))))))
    (raw (arr (tag raw free))) (levels (build i 8 255)))))
(program v2
  (port level (int 0 255))
  (patch (space 1) (channel 0 0 0 fades latest (follows 0 1)) (field byte 0))
  (type source (variant (silent) (sounds (rec (rank (int 0 2)) (order (int 0 9)) (offers (arr 1 offer))))))
  (block desk (cell level (int 0 255) 0) (cell dim (int 0 255) 128) (on level x (set level x)))
  (result (rec
    (sources (arr (tag source sounds (rec (rank 2) (order 1) (offers (arr (tag offer word (rec (field 0) (value (* 256 (cell desk level)))))))))))
    (raw (arr (tag raw free))) (levels (build i 8 (if (= i 0) (cell desk dim) 255))))))
(program v3
  (port level (int 0 255))
  (patch (space 1) (channel 0 0 0 fades latest (follows 0 1)) (field byte 0))
  (type source (variant (silent) (sounds (rec (rank (int 0 2)) (order (int 0 9)) (offers (arr 1 offer))))))
  (block desk (cell level16 (int 0 65535) 0) (on level x (set level16 (* 257 x))))
  (result (rec
    (sources (arr (tag source sounds (rec (rank 2) (order 1) (offers (arr (tag offer word (rec (field 0) (value (cell desk level16))))))))))
    (raw (arr (tag raw free))) (levels (build i 8 255)))))
(start v1)
(wake 1000 (queue 2 (item 500 level 200)))
(frame (0 200 0))
(wake 2000 (queue 2 (swap 1500 v1 v2 (desk level keep) (desk dim start))))
(cell desk level 200) (cell desk dim 128)
(frame (0 100 0))
(count replaced 0)
(wake 3000 (queue 2 (swap 2100 v2 v3 (desk level16 (convert (* 257 (old desk level))))) (item 2200 level 5)))
(order (2000 swap) (2200 level) (3000 frame))
(cell desk level16 1285)
(frame (0 5 0))
(wake 4000 (queue 2
  (swap 3100 v3 v1 (desk level (convert (div (old desk level16) 257))))
  (swap 3200 v1 v2 (desk level keep) (desk dim start))))
(order (3000 swap) (3000 swap) (4000 frame))
(cell desk level 5) (cell desk dim 128)
(frame (0 3 0))
(count replaced 1)
(wake 5000 (queue 2 (swap 4100 v1 v3 (desk level16 (convert (* 257 (old desk level)))))))
(count refused-swap 1)
(cell desk level 5)
(frame (0 3 0))
(prepare-refused keep v3 (desk level16 keep))
(prepare-refused outside v1 (desk level (convert (+ (old desk level) 1))))
(prepare-refused each v2 (desk level keep))
```

## Not in part 1

| # | Part 2 gives | For |
|---|---|---|
| 1 | The engine of today as a program: the Clock, the plays, the grabs, the raw holds, Blackout and Master, with their ports | stop condition 4 |
| 2 | The state table of each source with `Lingering`, and the obligation of each attached output (K7, Q9 = A, Q10 = A) | L3 |
| 3 | Time inside a source: exact beat time with a left limit; a curve, a pair, a modifier, a look that starts on a beat | stop condition 4 |
| 4 | Each row of `who-wins.md` as a program with its bytes; Identify in the Mixer | stop condition 4 |
| 5 | A compare of whole wakes against `engine_core::update` and `engine_core::frame` | evidence |
| 6 | L2 (b), L3, L5 and L8 on generated inputs | stop condition 3 |
| 7 | `pos` and `change` of an OS2L beat | `contract.md`, N7 |

## Open points

| # | Point |
|---|---|
| O1 | **Closed** (the lead, 3 Dec): at equal times the command goes before the beat, as `docs/design/tempo-feeds.md`, 5c and the owner rule "A press goes first". `contract.md`, N5 has the new order, and step 6 of part F uses the place of the queue. The engine of today has one queue and no beat on the tick, so no byte of Phase 4 depends on this |
| O2 | The count of `keep` is the size of the cell (S5). At 1,024 universes that can be more than a wake has. Phase 2 must give a design in which a kept cell stays in its place |
| O3 | A function has one type for each parameter. A function for two ranges is written twice. If part 2 shows that this is a burden, the answer is a type parameter, not a wider integer |
