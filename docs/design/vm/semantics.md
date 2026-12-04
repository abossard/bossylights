# The semantics of the engine core (#519, Phase 1)

Status: Phase 1, part 1 of 2, after breaker round 2 ([rounds/phase-1-round-1.md](rounds/phase-1-round-1.md): 34 breaks; [rounds/phase-1-round-2.md](rounds/phase-1-round-2.md): 26 breaks, each corrected here). Round 3 ([rounds/phase-1-round-3.md](rounds/phase-1-round-3.md)): 24 breaks. A field number is the identity of a field ([rounds/phase-1-round-3.md](rounds/phase-1-round-3.md), "B10 of round 2"). Part 1 gives the language, the machine and the swap. Part 2 gives the engine of today as a program. Parts 2A and 2B are here (part T): the plays, the grabs, the holds, Blackout, Master, Identify, the Clock and the tree of a look, with 0 differences against the engine of today on 300 generated cases of whole wakes and on 6,000 generated trees. Part 2C is part K: a tap gives light, with law L3 on generated inputs. Part 2D is in part T. Part 2E is at the end: the decisions of round 3 in the machine. Round 4 ([rounds/phase-1-round-4.md](rounds/phase-1-round-4.md)): 26 breaks of part 2A, 25 corrected, 1 refuted, 0 open. Round 5 ([rounds/phase-1-round-5.md](rounds/phase-1-round-5.md)): 15 breaks of part 2B, each corrected.

[Round 7](rounds/phase-1-round-7.md) answers all 22 breaks. R7-17 remains an open limit. The reference is ready for the next breaker, not for replacement of the engine.

The executable form of this page is [reference/](reference/). Each block below that starts with `scenario` is run from this page by `reference/tests/page.rs`. To run them, or a scenario of your own:

`cd docs/design/vm/reference && CARGO_TARGET_DIR=/tmp/519-reference-target cargo run --example run -- ../semantics.md`

## The whole semantics in one picture

```mermaid
flowchart LR
  IN["Entries of wake N<br/>commands, beats,<br/>bundles, swaps"] --> ORD["Order<br/>by effective time,<br/>queue, place"]
  ORD --> INST["One instant for each item<br/>each block, in the written order"]
  ST[("Cells<br/>the state,<br/>fixed shape")] <--> INST
  ST -- "a copy" --> FR["Frame instant<br/>on the copy, then the result:<br/>a pure expression"]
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
| D1 | Synchronous dataflow in its scheduled form. An instant runs each block once, in the order of the program text. A block reads the shared cells of a block before it as they are in this instant, and the shared cells of a block after it as they were at the end of the instant before | that second read is the delay of Lustre (`pre`). So a loop without a delay cannot be written, and no check for it is needed. Memory and time have a bound by construction | Halbwachs and others 1991; Benveniste and others 2003: "block diagrams contain no zero-delay loops" |
| D2 | A block is a definition in the kernel, not native code. The engine may run a native form of a block when differential tests show equal results (Phase 3) | the cost bound of K2 comes from the text. A new effect is data, loaded live | Wilhelm and others 2008; the eBPF verifier |
| D3 | One kind of number: the integer with a range in its type. Each range fits a signed integer of 128 bits | the check refuses each overflow, each division by 0 and each index outside an array. Floats cannot give equal bytes on two machines. Each number of the engine of today is an integer with a written rounding (`engine-core/src/evaluate.rs:160-480`) | |
| D4 | The logical instant is one item, not one wake. A wake is a list of instants and then one frame instant. The frame instant runs on a copy of the cells: a frame changes no state | a wake of the engine of today applies each command after the clock settles to its time (`engine/src/tick.rs:403-494`). `theory.md:69`: "A frame is computed for a moment in time, so nothing in it knows a rate" | |
| D5 | The Mixer is a part of the machine. The result of a program is what the Mixer reads: offers, raw holds, Master, Blackout and Identify. No expression makes a frame byte | `AGENTS.md`: who wins "is decided only in the Mixer table" | `docs/design/who-wins.md` |
| D6 | The state is in cells. Only the block that owns a cell sets it. Only that block reads it, but for a cell that it marks `shared`. A function reads no cell | a swap needs the identity and the type of each part of the state (K5). `theory.md:378`: a source does not read another source | |
| D7 | A swap is an item in the order of the wake. It has a map with one entry for each cell of the new program: `keep`, `start` or `convert`. A swap instant first takes the old program to the time of the swap, then reads its cells | K5 and its laws | Erlang `code_change`; scsynth node replace |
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
| Field | no text: only the type `offer` of the patch has it (part P) | a field number of the patch. Only a number that is known at load is within it: an integer of a cell or of a port is not. No form reads it as an integer. A number is the same field in each patch of a machine: a swap changes no number (S6). An offer that comes on a port has a field number from outside: the machine checks it when the item arrives (part F) | 1 |

Type `A` is **within** type `B` when each value of `A` is a value of `B`: an integer range inside the other, the same names, tags and lengths, and each part within its part. The **join** of two types is the smallest type that both are within. Two types of different shape have no join.

The **zero** of a type: 0 for an integer type that has 0, else the bound that is nearest to 0. `false`. The zero of each part of a record and of an array. The first tag of a variant, with the zero of its part. The field type has no zero, and a type has none when it needs the zero of such a part.

**A shorter array.** A value of an item can have an array with fewer parts than its type. The machine reads it as the array of the type, with the zero in each place that the value does not have. It does this when the item arrives, before each check, and for each item that a swap checks (S2). An array of a type with no zero is not read so. So an item that was made for a program with less room is the same item in a program with more room (round 5, B05).

There is no other type that a text can name: no function as a value, no text, no float, no pointer, no type that names itself. The size of a type is the number of integers that the machine keeps for one value.

## E. Expressions

An expression has no effect. The check gives each expression a type and a **bound** with no input. The run gives it a value and a **count**. `n`, `lo` and `hi` are numbers or constants, known at load. Each sum of bounds is checked: a program with a bound that does not fit 128 bits is refused.

| Form | Type. Refused when | Value | Count (the parts are added) |
|---|---|---|---|
| a number, `true`, `false`, a name | `(int n n)`, `bool`, the type of the name | | 0 |
| `(let x a body)` | of `body`, with `x` as `a` | | 1 |
| `(+ a b)` `(- a b)` `(* a b)` `(min a b)` `(max a b)` `(neg a)` `(abs a)` | the range of the results when each operand takes each value of its type, one operand independent of the other. So `(- x x)` has the range of `(- x y)`: a narrower range needs `clamp`. Refused when that range does not fit 128 bits | | 1 |
| `(div a b)` `(mod a b)` | `div`: the least and the greatest of the four corners. `mod`: 0 to `hi(b)` − 1 for a positive `b`, `lo(b)` + 1 to 0 for a negative `b`. Refused when the range of `b` has 0, or when the range of `div` does not fit 128 bits | `div` rounds toward minus infinity. `mod` is the one number of its range that has the same remainder as `a`: `a − b × (div a b)` as an exact integer. No step of either can be outside 128 bits | 1 |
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
| `(build i n body)` | `(arr n T)`. `i` is `(int 0 n-1)`. `n` is 1 to 4,294,967,295, here and in `for` and `arr` | `body` for `i` = 0 to `n` − 1 | for each `i`: 1 + the size of the part + `body` |
| `(at v i)` | the type of a part. Refused when the type of `i` is not within `(int 0 n-1)` | | 1 |
| `(put v i a)` | `(arr n J)`, `J` the join of the part type and `a`. The same rule for `i` | a copy with the new part | 1 + the size of the value |
| `(for i n (x T start) body)` | `T`. Refused when `start` or `body` is not within `T` | `x` starts as `start`. For `i` = 0 to `n` − 1, `x` becomes `body` | for each `i`: 1 + `body` |
| `(call f a ...)` | the result type of `f`. Refused when a value is not within the type of its parameter, or when `f` is not defined before this text | the body of `f`, which sees only its parameters | 1 + 1 for each parameter + the body (round 3, B03) |
| `(cell c)` `(cell b c)` | the type of the cell. Only in a block and in the result. In a block: a cell of this block, or a `shared` cell of another block | the cell as it is now. `(cell c)` is a cell of this block | 1 |
| `(old b c)` | the type of that cell of the old program. Only in the map of a swap | | 1 |
| `(fades o)` | `bool`. Refused when `o` is not within the type `offer` of the patch | `true` when `o` is a word for a field that fades in the patch of this program. `false` for a field that jumps, and for a gap (round 5, B02) | 1 |

The **bound** of a form is its count with two changes: a branch counts as its most expensive arm, and a made value counts as the size of its type. The size of a value is never more than the size of its type: a variant value has the size 1 + its part. So the count is never more than the bound.

Parts run from left to right. An expression that the check accepts has a value for each input: `tests/sound.rs` runs 19,178 accepted expressions from a generator, each on 4 inputs, and finds no error, no value outside its type and no count above its bound. The check refused 10,822 others.

## B. Blocks

| Part | Written | Rule |
|---|---|---|
| Cell | `(cell name T start)` | `start` is an expression with no name and no cell. Refused when it is not within `T`. Only this block reads it |
| Shared cell | `(shared name T start)` | as a cell. Each other block can read it. Only this block sets it |
| Each | `(each statement ...)` | runs in each instant, before the statements of the port. It also runs in a frame instant and before a swap |
| On | `(on port x statement ...)` | runs in an instant of that port, with `x` as the value of the item. At most one for each port |

A block is checked with the constants, types and functions that are written before it.

A block and the result can read four times and the number of the wake. Each time is `(int 0 9223372036854775807)`, a number of nanoseconds on the one clock of the engine. No other time can be read. The number of the wake has the same type.

| Name | Is | Depends on the wake times |
|---|---|---|
| `sent` | the time that the sender gave to the entry (part F, step 5): the stamp of a command as it came, the time at which a beat was heard, the tag of a scheduled bundle. It can be before `sent` of the instant before it | no |
| `at` | the time of the instant: the time of its turn (part F), but not before the instant before it. Time never goes back. `sent` is never after `at` | no |
| `wake` | the frame time T of the wake that runs this instant | yes: which wake takes an entry is a fact of the output rates. Only the engine program reads it, for the owner rule in O4 |
| `shown` | the frame time of the last frame that the machine made, 0 before the first one | yes. Only the engine program reads it: an end that a frame showed is settled before a late entry can change it, as the engine of today does before each frame (`engine/src/tick.rs`, `settle`; round 2, B08). The machine keeps it. No cell holds it, and a frame still changes no cell |
| `first-rows` | Optional. `(observe-rows (arr P (arr W offer)))` asks for the first nonempty row of each of the first P sources since the last committed instant. The machine observes the first W offers of the actual result, **before** the Mixer. A zero-valued word is not a gap. P and W fit the result at load; W is positive. | A frame can supply a row, but changes no program cell. Later empty wakes cannot replace the row. Each item consumes the input after its blocks run. A refused bundle restores it. S3 consumes it in the old program only if the swap succeeds. The next program starts with gaps. |
| `wake-number` | the number N of the wake that runs this instant: 1 for the first wake of the machine. It is the frame number (`contract.md`, "The frame number is the wake number") | yes: a wake with no entry has a number too. Only the engine program reads it, for K7: an output names the frame of an outcome by this number, because two wakes can have one frame time (part K; round 6, B06). The machine keeps it. No cell counts frames, and a frame still changes no cell |

| Statement | Rule | Count |
|---|---|---|
| `(let x a)` | names `a` to the end of its list | 1 |
| `(set c a)` `(set (c selector ...) a)` | `c` is a cell of this block. A selector is the name of a part, or `(at i)`. Refused when `a` is not within the type of the place. The indexes run first, from left to right, then `a`, then the write | 1 + the size of the value |
| `(if c (statement ...) (statement ...))` | | 1 + the list that runs |
| `(in x a lo hi (statement ...) (statement ...))` | as the expression | 1 + the list that runs |
| `(match v (tag x statement ...) ...)` | each tag once | 1 + the list that runs |
| `(for i n statement ...)` | `i` = 0 to `n` − 1 | for each `i`: 1 + the list |
| `(count name n)` `(count (name i) n)` | adds `n` to a **count of the machine**: the place `name`, or the place `i` of `name`. `n` is a whole number from 0 to 2⁶⁴ − 1, and `i` is a whole number from 0: else the program is refused at load. `name` is not a count of the machine itself (part F, "The counts"). First `i` runs, then `n`. No cell changes ("A count of the program" below; round 6, B17) | 1 |
| `(refuse word)` | only in an `on` part. `word` is a reason of the program: it is not one of the reasons of the machine (part F, "The reason"). The entry of this instant is refused with that reason. No statement of the entry runs after it, and each cell is put back as it was before the entry (part F, "A refusal by the program"; round 4, B13) | 1 |

Statements run in the written order. A read of a cell after a `set` gives the new value.

**A count of the program.** A count is not state of the program: it is a number that the machine keeps for the people who read the reports (`contract.md`, "Counts").

| | Rule |
|---|---|
| Who reads it | No form reads a count. So no count changes a frame, and a swap has nothing to convert |
| When it is kept | Exactly when the cell changes of its instant are kept. Kept: an instant of an entry that is not refused, and the step of a swap that runs (S3). Dropped: the frame instant, an entry that a `refuse` statement refuses, and the step of a swap that is refused |
| A swap | It keeps each count, also a count that the new program does not name, and a place of an index that the new program does not have. A new program with the same name adds to the same count |
| Blocks | A count is of the machine and not of a block: two blocks that name `lingers` add to one count |
| Its end | A count stops at 2⁶⁴ − 1 |

## P. A program

`(program name part ...)`. Each part can name only a constant, a type or a function that is written before it. So no function calls itself, and no type names itself. Two programs are one program only when their texts are equal: a name is not an identity. A word in double quotes can have each character, also `(`, `)`, `;` and a space: `"/desk/(solo)"`. In it `\"` is a quote and `\\` is a backslash. A quoted word and a plain word with equal characters are one word, and a pattern is matched against the characters (round 4, B18).

| Part | Written | Rule |
|---|---|---|
| Constant | `(const name a)` | an integer expression with no name and no cell |
| Type | `(type name T)` | |
| Function | `(fn name ((x T) ...) T body)` | refused when `body` is not within the result type |
| Port | `(port name T)` `(port name T (when x a))` | where an item can go. `(when x a)` is a **guard**: a truth value from the value `x` of the item alone, with no cell and no time. The machine checks it when the item arrives, as it checks the type: an item with a false guard is refused with the reason `guard`, and its bundle with it (round 4, B16). The count of the guard is in the count of the instant. No port is for the frame: no item starts a frame instant. No port has the name of a time, of the number of the wake or of a trace word: `at`, `sent`, `wake`, `shown`, `wake-number`, `frame`, `swap`, `held`, `late`, `refused-item`, `refused-bundle`, `refused-swap` |
| Patch | `(patch (space n) part ...)` | once, `(space n)` first. What the fixture files say (`who-wins.md`). `n` channels, 1 to 524,288 (1,024 universes). A second `(space ...)` is refused (round 3, B20) |
| Block | `(block name part ...)` | cells first, then `each`, then the `on` parts |
| Result | `(result a)` | last. An expression over the cells, the four times and the number of the wake. Its type must be what the Mixer reads. It can read `shown` too |

**The patch**

| Part | Written | Rule |
|---|---|---|
| Channel | `(channel at rest dark)` | the byte when nobody offers, and the byte where a modifier at 0 takes it. Refused when `at` is patched twice |
| Control channel | `(channel n+k rest dark)`, `k` = 2 to 7 | the level of the virtual dimmer `k`. It is mixed as each channel, and it is never in a frame (`channel-model.md`, "control channels"). Not patched: the level is 255. `n` and `n` + 1 are no channels: Master and Blackout are not channels |
| Field | `(field k byte at policy)` `(field k word coarse fine policy)` | `k` is the number of the field, written: 0 to 9,223,372,036,854,775,806, each one time, in any order of the text. The number is the identity of the field, not a place: a patch can have only the numbers 0 and 7. The same number is the same field in each patch of a machine, on these channels or on others, and no number names two fields (S6). Where the Mixer needs an order of fields (part M, step 5), the lower number is first. Each channel of a field must be patched |
| Next | `(next h)` | at most once. `h` is 0 to 9,223,372,036,854,775,807, and it is more than each field number of this patch. Not written: the greatest field number + 1, or 0 with no field. A field that a later patch brings gets `h` or more (S6) |
| Policy | `fades\|jumps latest\|highest (follows slot ...) [identify]` | of the field: a pair has one policy for both halves. `follows`: the modifier slots, 0 Master, 1 Blackout, 2 to 7 the virtual dimmers. A field of a control channel follows nothing: refused. `identify`: Identify can write this field. The fixture files give it to brightness and colour only |

A channel can be in two fields. That is a shared address, which the owner allows and the desk shows as a clash (`docs/agents/owner-rules.md:20`). Part M says who wins there.

The patch defines two types. `offer` is `(variant (gap) (word (rec (field F) (value (int 0 65535)))))`, where `F` is the field type of this patch (part V). With no field, `F` has no value, so each offer is a `gap`. `raw` is `(variant (free) (held (rec (channel (int 0 n-1)) (byte (int 0 255)))) (dimmed (rec (slot (int 2 7)) (byte (int 0 255)))))`: a hold names a channel of the space, or the slot of a virtual dimmer. A slot is a place only inside one patch, so a kept hold names the same dimmer in a patch with another space (round 2, B11).

**What the Mixer reads:** `(rec (sources (arr S source)) (raw (arr R raw)) (master (int 0 255)) (blackout bool) (identify (arr I offer)))`, where `source` is `(variant (silent) (sounds (rec (rank (int 0 2)) (order (int 0 9223372036854775807)) (offers (arr K offer)))))`. `S`, `R`, `I` and `K` are the choice of the program. `S` is at most 65,533: the tag of a channel has two bytes, for rest, raw, identify and the places (`theory.md`, "two bytes for the source"; round 3, B24). Each part can be a type within the part that is written here. Rank 0 is Autopilot, 1 is Show, 2 is Manual. Blackout is on or off: no other value can be written.

## M. The Mixer

The Mixer is `who-wins.md`, rules 1 to 3 and "After the winner", and the table of `channel-model.md`, "Who wins per channel". Its executable form is `reference/src/mix.rs`: 18 rows of `who-wins.md` with bytes worked by hand (`tests/who_wins.rs`), and 0 differences against `engine_core::frame` on 20,000 generated cases (`tests/old_engine_mix.rs`).

| Step | Rule | Source |
|---|---|---|
| 1 | Each patched channel starts at its rest | `who-wins.md`, rule 5 |
| 2 | Each channel goes to the greatest offer among the offers for a field that has this channel, in three stages. (a) The greatest rank. (b) In one field: for a `highest` field, the distance of the offered value from dark, 16 bits for a pair; then the start order; then the lower place of the source in `sources`; then the lower place of the offer in `offers`. (c) Between the winners of two fields that share the channel, with one policy for the byte: that of the field with the lowest number that has the channel (round 3, B23). When that field is `highest`: the distance of the byte of this channel from the dark of this channel; then the start order and the two places. A byte field takes the high byte of the word. A channel of a pair takes its half of the word | rules 1 to 3. "First in breaks an equal instant". Round 2, B17 |
| 3 | A raw hold replaces its byte, also with 0, also one byte of a pair, also a channel that is not patched. A `dimmed` hold replaces the byte of the control channel of its slot; when the patch does not have that control channel, it does nothing. Two holds of one channel: the lower place in `raw` stays | "After the winner". Round 2, B18 |
| 4 | The level of the virtual dimmer `k` is now the byte of the control channel `n` + `k`, or 255. The level of Master is `master` | `channel-model.md` |
| 5 | Each field moves toward dark by the product of the levels that it follows, with one rounding, half away from dark. A `jumps` field moves only when a level is 0. Each field is computed from the bytes as they are after step 4. A channel takes the result of the first field that has it, in the order of the field numbers, also when that field follows nothing. A channel that two fields with different `follows` have is written by no modifier, in step 5 and in step 7: it keeps its byte (round 3, B01) | `theory.md`, idea 2. `channel-model.md`: "on the assembled 16-bit value". Round 2, B16 |
| 6 | Identify, when `blackout` is false: each word of `identify` is written to its field when the patch marks the field with `identify`. The lower place stays: a word with a channel that an earlier word of `identify` wrote is not written, also not its other half (round 4, B15). A word for a field without the mark does nothing. A field with a channel that is also in a field without the mark is not written, as a whole word (round 3, B02): a haze channel moves only when a look or a hand sets it. Under Blackout, Identify writes nothing | `channel-model.md`: after Master and the virtual dimmers, "and Blackout always does" hide it. `AGENTS.md`. Round 2, B14, B15 |
| 7 | When `blackout` is true, each field that follows slot 1 goes to dark | |

So the rules are total for each result that a program can give, and no rule reads the order in which the offers come: each stage of step 2 takes the greatest of a set by a total order.

| Case | Rule |
|---|---|
| One source has two offers for one field | step 2: on a `highest` field the greater distance from dark; else the first offer stays. The engine of today does the same: an equal order does not take (`engine-core/src/mix.rs`, `wins`) |
| A channel in two fields (a clash) | step 2, stage (c): each field has its winner, and the channel of the clash goes to the greater of the two by the byte of that channel. Each other channel goes to its own. Step 5: the first field. Step 6: only when both fields have the mark |
| A channel that is not patched | 0, tag rest. A raw hold can set it. It follows nothing |

Frame N has one byte and one tag (rest, raw, identify, or the place of the source) for each channel of the space. A place is a whole number: it does not wrap.

## F. Wake N

`wake : (machine, time T, the taken entries of each queue) -> (machine', frame N, reports)`

The machine is: the program, the value of each cell, `now` (the time of the last instant of an entry, 0 at start), `shown` (the time of the last frame), N (the number of the last wake, 0 at start), the store of held bundles with its number of places, the owed releases (256 places), one serial counter and the last arrival for each queue, the counts of the machine and the counts of the programs (part B, "A count of the program"), and for the program: the receipt and the token of its swap, whether it made a frame, and whether it ran an instant. An owed release is kept two times: as its hold stated it, and as the patch in force has it (S6).

| Entry | Is | Its stamp |
|---|---|---|
| Item | `(stamp, port, value)`, and for a hold the release that the engine owes: `(owes port value)` | a command: the clock value that the adapter read before the queue (`contract.md`, N5). A beat: the time at which it was heard (`tempo-feeds.md`, 5c: "beats by their heard time"); the time at which it was published is a part of its value. A report of an output: the time of its event, as the adapter read it: when the device came or went, when the adapter first observed `silent` in this interval, and `t4` for an outcome. In an instant of the port `output`, `sent` is that time (part K; round 6, B08) |
| Bundle | `(stamp, tag, items)`. The tag is a time, or "immediately". An item of a bundle is `(port, value)`, and for a hold the release that the engine owes, as for an item (round 3, B08) | as a command |
| Swap | `(stamp, the swap)` | the clock value when it was published |

**What the adapter tells.** Each entry can have two more values from its adapter: `t1`, the time when the adapter got the message, and for a bundle its time tag as it was written, in units of 2⁻³² s. Each bundle of one packet has the `t1` of the packet and its own tag. The machine copies both to each record of the entry and reads neither: two tags that are the same nanosecond for the machine are two tags in the trace (`contract.md`, N3 and P4; round 3, B16). Each resolved call keeps the original address and value beside the port it called. Each message in a bundle keeps its zero-based index, also after a swap. An unmapped message or a refused item keeps its identity. A refusal of a decoded bundle keeps its messages in packet order.

**A packet.** An OSC bundle is one entry with its messages as items, in packet order. A bundle inside it is an entry of its own, after it in the queue, with the same stamp and its own tag (N5). A packet in which a bundle has a tag before the tag of the bundle around it is refused whole (OSC 1.0): the adapter compares the two tags as they are written, before a rounding (round 2, B05). An OSC tag is a number of units of 2⁻³² s. The adapter changes it to the least nanosecond that is not before it. So no bundle is applied before its tag (Q5).

| Queue | Number | Place at equal times |
|---|---|---|
| The program queue: swaps only, in the order in which they were prepared (K5). It has 2 places. A sender puts a swap into it with a **publish call**, off the tick: the call gives the receipt, which is the serial of the swap in this queue. When both places are taken the call is refused at once: no receipt, no serial, no record, and the count `refused-publish`. A wake takes each swap of the queue, so the 2 places are free after its cutoff (round 3, B21) | 2 | first |
| The command queue of input `i` | 3 + `i` | then, by their number |
| The report queue of the outputs: `attached`, `removed`, `silent` and each outcome of a frame (part K) | 2³² − 1; a scenario writes `(queue reports ...)` | then |
| The beat queue | 0 | then |
| The reading queue of the Clock | 1 | last |

So at equal times a command goes before a report of an output and before a beat (O1: `contract.md`, N5; `tempo-feeds.md`, 5c), and the program is the newest that was published before the cutoff (K5).

One wake takes at most 256 places of commands, 64 reports of the outputs, 8 beats, 2 readings and 2 swaps (K4; the 2 swaps are new here). A frame result can enter the report queue only when the result is available to its producer. Each cutoff takes only published reports. The queues are apart: a report takes no place of a command, and it needs none. So a full command queue and the kept places of the owed releases refuse no report (round 6, B09). Bind the producer key before publication, using the installed or prepared routes. Readiness and turn order use that same key, even across a refused swap. A drained end releases its floor. The program checks the report value at its turn. The cutoff reads up to 64 ready reports. It keeps each output’s order. A report awaiting completion or publication cannot delay a different output. See [output report admission](#output-report-admission). It takes at most 256 packets that an adapter refused: the refusal queue has 256 places for each wake. A packet that finds it full is dropped: it is counted as `dropped-packet`, and it gets no serial, no turn and no record (round 4, B06). Each owed release holds one of the 256 places of commands until it comes. An item or a bundle that finds no free place is refused with the reason `full` (round 4, B20). A bundle takes one place for each of its items, and one place when it has no item: an empty bundle is valid, and the places bound the number of bundles (round 2, B04). More is not an input of a wake: the cutoff leaves it in its queue.

<a id="output-report-admission"></a>

**Output report admission.** The publication queue has 64 places. If it is full, each adapter keeps its pending reports in the places it reserved. A scenario that supplies reports directly can use only the free places in the queue before the cutoff. If the reports do not fit, the reference refuses the input as a whole.

| Place per output | Admission and release |
|---|---|
| Four frame boxes | Reserve a box before `take`. Free it only when its result enters the queue. If the box or a required silence place is unavailable, skip the frame and increment that output’s count in the delay report. P4 records `NotCalled` with the reason. The skip uses no frame box. |
| One start and one end | Reserve both before opening a run. Publish results and controls in the order in which the output generated them. The next run can start after the previous end enters the queue. |
| Five silence places | Reserve one at the start of a run. Freeze the preceding observation at each `take`, including a failed frame. Four frame boxes separate at most five observations. If no successor can fit, skip before `take`. |

A silence report keeps the run and the stamp of the first silent observation. It carries the latest observation and the latest eligible press time, which is the greater of the first stamp and the latest observation minus 11 periods. When new evidence covers a later press, the VM takes its turn at the observation time so that it can account for presses and play ends up to that time. The trace keeps the first stamp. The first observation decides for the presses that it covers. For a later press, the end of its own 11 periods determines whether its obligation was open at its natural end. A pending write proves neither silence nor recovery. Keep subsequent observations behind it. After success, discard overlapping silence and count eleven periods from the write. After failure, use the remaining evidence. Only consecutive observations can extend one record. `(skipped-frames output count)` checks the cumulative delay report for that producer. Reports at equal stamps keep their order within the output.

| Step | Rule |
|---|---|
| 1 | Each entry gets the next serial of its queue, in queue order. Its **arrival** is its stamp, but not less than the arrival of the entry before it in its queue, in this wake or in a wake before it: the machine keeps the last arrival of each queue (round 2, B06). For the shared report queue, the machine keeps the last arrival of each output separately |
| 2 | Each thing that happens has a time: an entry arrives at its arrival, and a held bundle is due at its tag, when the tag is T or less. All of them have one order: the time, then the place of the queue, then the serial. The machine does each one at its turn. The order in which the queues are listed has no effect (round 2, B01) |
| 2a | Refused and counted when it arrives: a swap that is not in the program queue (it has no receipt: its report has the receipt 0, and a receipt is 1 or more: round 3, B22); an item or a bundle in the program queue; a bundle in the report queue, and an item there other than the literal `output` port with no hold; a bundle of more than 256 items, whole |
| 2b | A bundle is checked when it arrives: when the program in force refuses one of its items, the bundle is refused whole and counted, and it takes no place (round 2, B24). A **scheduled bundle** has a tag time after its arrival. It needs its places of the store from its arrival to its tag. A place is for a message, not for a port that it matches (round 3, B13). When the places of the bundles that are in the store at this turn, plus its places, are more than the store has (a bundle leaves at its own turn, so no moment has more bundles than places: round 3, B15): it is refused whole and counted (N8). Else it is held, and it is due at its tag. It raises no other entry |
| 2c | Each other entry runs at its arrival: that is its effective time |
| 3 | A held bundle leaves the store at its own turn, not before. So a swap with an earlier turn sees it, also in the wake in which the bundle is due (round 2, B02). It keeps the place of its queue and its serial. Its effective time is its tag |
| 4 | So the instants of a wake have one order: effective time, then the place of the queue, then serial |
| 5 | For each turn: `sent` is the stamp of the entry as it came, or the tag of a scheduled bundle. `at` is the greater of the time of the turn and `now`. So an earlier entry of a queue raises the turn of an entry, and not its `sent`: the Clock gets the time at which a beat was heard (round 4, B08). An item is one instant. A bundle is one instant for each of its items, in packet order, all with the same times. A swap is part S. Then `now` is `at`. An entry is **late** when its turn (the time, then the place of the queue) is before the last turn that the machine did, in this wake or in a wake before: a cutoff took it after a later turn. So an entry with `at` after the time of its turn is late. An entry of an equal time from a queue with an earlier place is late too, and so is a bundle that comes to the store after a later one (round 3, B05, B06). It is not held back. It is counted, and the trace has it |
| 6 | The frame instant: `at` and `sent` are the greater of T and `now`. It runs on a **copy** of the cells: the `each` statements of each block, then the result. The copy is dropped. No cell changes, no count of the program changes, and `now` stays |
| 7 | The Mixer makes frame N from the result and from the patch |

**An instant** of port `p` with value `v`: for each block in the written order, its `each` statements run, then its `on p` statements. An item is **refused** and counted, and nothing runs and `now` stays, when the program has no port `p`, or when `v` is not a value of the type of `p`. When the program refuses an item of a bundle, the machine counts one refusal and rolls back the whole bundle. At the tag of a held bundle, owed releases then run separately (D150).

**A refusal by the program.** A statement `(refuse word)` in an `on` part refuses the entry of its instant: the item, the message with a pattern, or the bundle. The entry is whole.

| | Rule |
|---|---|
| What runs | No statement runs after the `refuse`: not in this block, not in a later block, and no later item of the bundle |
| The state | Each cell has the value that it had before the first instant of the entry. `now` is as before. Each count of the program is as before: what the `count` statements of the entry added is dropped |
| The trace | No instant of the entry. One record, `refused-item` or `refused-bundle`, with the word as its reason. Its count is the count of the instants of the entry that ran, plus 1 + the size of the old value for each `set` that is put back, plus 1 for each `count` statement that ran |
| What it reads | The state at the turn of the item, after the items before it in its bundle. A guard cannot do that: it reads the value alone (part P) |
| A held bundle | It is refused at its time. Its trace has `held`, then `refused-bundle` at the tag, then the port instants of its owed releases at that same turn |
| An owed release | A port **can refuse** when one of its `on` parts has a `refuse` statement. No hold can state such a port as its release: that item is refused with the reason `release`. A swap to a program in which the port of an owed release can refuse is refused too (S2). So a release that the engine owes is never refused (`contract.md`, K4) |

So a refusal can depend on the state, and it is still no half entry. Example of the engine program (part T): under Blackout a request for Identify is refused with the reason `blackout`. A bundle with "Blackout off" and then the request is taken: the items run in packet order. A bundle with "Blackout on" and then the request is refused whole, and Blackout does not go on (round 4, B13).

**A pattern.** No part of a pattern goes over a `/`, also not `[...]` (OSC 1.0; round 3, B11). `//` matches each number of whole parts, also none (OSC 1.1; B12). A refused bundle records its original inputs once in the refusal. It adds no `unmapped` record or count at that turn. For a future bundle, commit unmatched messages when the store accepts it, not again at its tag (R9-09). In an accepted bundle, a message that no port matches calls nothing: the trace has it with the word `unmapped`, which no port can have as its name, and the other messages run (OSC 1.0, "Temporal Semantics"; B14). The name of an item can be an OSC address pattern (`?`, `*`, `[a-z]`, `[!a]`, `{one,two}`; `?` and `*` do not go over a `/`). The machine matches it against the names of the ports of the program in force, when the item arrives. Each port that it matches gets the value, as one instant each, in the byte order of the port names: OSC 1.0 calls each matched method and gives no order, so this is the order of the desk. The message is whole: when no port matches, or one matched port refuses the value, it is refused and counted (round 2, B23).

**An owed release.** An item can state the release that the adapter sends when its hold ends (`contract.md`, K4: "A release that the engine owes is never refused"). The release is matched as an item is: its name can be a pattern, each port that it matches must take the value, and all of them are one obligation (round 4, B19). The item is taken only when the program takes the release too, and when a place is free for it: an owed release holds one of the 256 places of the command queues until it comes (B20). The machine keeps the release, with its queue, until an equal item of that queue comes. A swap cannot refuse it (S2; round 2, B03). "Equal" is equal to the release as the hold stated it: the adapter sends what it promised. When a swap removed a field that the release names, the release is not refused: it runs with a gap for that offer (S6), and its place is free again.

**A hold and a release in a bundle** (round 3, B08; the lead, 3 Dec: option A). A message of a bundle can state a release, as an item does. The bundle is taken with each release, or not at all.

| Message of a bundle | When the bundle arrives | When the bundle runs |
|---|---|---|
| It states a release | The release is checked as the release of an item: else the bundle is refused with `release`. One more place must be free: else `owed`. The place is kept from this turn, also while the bundle is in the store | The engine owes the release from this turn |
| It is equal to a release that the engine owes to its queue | It needs no free place: it has the kept place. It is not checked again: it runs as the patch in force has it (S6) | It is that release: the kept place is free again. Each owed release is one message at most |
| Each other message | One free place, as before | as before |

Admission to the store does not consume a release. A decoded command bundle that refuses on arrival still settles its recognized releases. An undecodable packet identifies none.

**D150: settlement after refusal.** After rollback, read the decoded messages in packet order. A refusal before the tag records the earliest due tag and message index on each matching obligation. No store place is needed. An earlier release can settle it first. Without a future tag, settle at this turn. At the cutoff, include the due-work bound for each already scheduled release. Match each original name and value to one release still owed to that queue at this turn. Run its saved calls as the current patch has them (S6), and free its place. Skip unmatched messages. Install no holds from the refused bundle.

A hold in a scheduled bundle runs at the tag. A release that comes before the tag is no owed release: it runs as an item, and the hold comes after it. So there is a rule for each adapter: **the release of a hold in a scheduled bundle is sent not before the tag of that bundle.** When the hold ends before the tag, the adapter sends the release as a bundle with the same tag: it runs after the hold, in the order of the queue. A press and its release in one bundle are a hold and its release: after the bundle no release is owed.

**A field number from outside.** The value of an item can have an offer, and so a field number that an adapter or a caller wrote. The machine reads the number against the patch in force at the turn of the item. No entry says for which patch it was made, and none needs to say it.

| The patch in force | The item |
|---|---|
| has the number | the offer is for that field, also when a swap gave the field other channels |
| does not have the number | refused with the reason `field`, and counted. A bundle or a pattern message that has such an item is refused whole |

The offer never goes to another field: a number names one field for the life of a machine (S6). So an item that was made for the patch before a swap, and that arrives after it, reaches its own field or nothing (round 2, B10, "Not checked"; the lead, 3 Dec, from `AGENTS.md`: refuse the command). The same holds for an item that was made for a patch that is prepared and not yet in force. An owed release is the one exception to the refusal, see above.

**The reason.** Each refusal has one reason: a word in its trace record. The first row that is true gives it.

| Refused | Reason |
|---|---|
| An item | `queue`: it is in the program queue, or it is in the report queue and names a port other than `output` or states a hold. `full`: no place of the command queues is free. `port`: no port has its name or matches its pattern. `field`: the value names a field number that the patch in force does not have, and but for that it is a value of the type of the port. `value`: each other value that is not of the type. `guard`: the guard of the port is false. `release`: the program does not take the release that the item states, or the port of that release can refuse. `owed`: none of the 256 places is free. Last, a word of the program: a `refuse` statement ran in an instant of the item |
| A bundle | `queue`. `size`: more than 256 items. `full`. `port`, `field`, `value`, `guard`: the reason of its first item, in packet order, that the program refuses. `release`, then `owed`: as for an item, for a message that states a hold. `slot`: a start conflicts with a source reservation. `store`: the store does not have its places. After the store check, `slot` also applies if a future start cannot occupy its target. Last, a word of the program: the word of the `refuse` statement that ran, now or at the time of a held bundle |
| A swap | `queue`: it is not in the program queue. `from`: the text of the program of the machine is not `from`. `held`: the new program refuses an item of a held bundle. `release`: it refuses an owed release, or the port of an owed release can refuse in it; the release of a hold that waits in a held bundle is an owed release for this check. `claimed`: the compaction would invalidate a published start. `room`: a part that is not the zero of its type has no place in the new type (part S, "Less room") |

The machine reserves `slot` for a conflict at a start. An item can receive it after the check of its release. The engine handler uses the distinct internal reason `occupied-play-slot`; the public result for an occupied target is `slot`. An undecodable packet has reason `packet`.

**The trace** of a wake has one record for each instant, each refused entry, each held bundle and each late entry, in the order of the turns. Each record has the queue, the serial, the stamp as it came, the tag, `t1` and the tag as it was written when the adapter told them, `sent`, `at`, the word (a port, `swap`, `frame`, `held`, `late`, `refused-item`, `refused-bundle`, `refused-swap`), the reason of a refusal, and the count. The record of an instant of a port, and of a refused item, has the value of the item as it came (round 4, B21). The record of a swap that is refused with `room` has the part that has no place. A packet that the adapter refused is an entry too: it takes a serial and a place of the refusal queue, and its record has the reason `packet` (round 3, B17). The count of a refusal is 1 + the integers that the check read (B18). So two runs that refuse the bundles of two inputs have two traces (round 2, B21).

**The counts** of the machine itself: `refused-item`, `refused-bundle`, `refused-swap`, `held`, `replaced`, `late`, `unmapped`, `dropped-packet`, `trace-lost`, and `refused-publish`. A `count` statement can name none of them: such a program is refused at load. The counts of the programs are apart from them (part B, "A count of the program").

So frame N is a function of the program, the cells, T, and the entries. Which outputs are due does not enter it: each output that is served in wake N gets parts of this one frame. A scheduled bundle gives the same instants when its tag is before the cutoff and when it is after it: the store is not a second rule. The program gets two more kinds of item on its ports: the outcomes of the outputs with w(o), and the attached outputs with stay(o) (D9, part 2).

| Limit, stated | |
|---|---|
| An entry is known only when a cutoff takes it | an entry of a later wake with an earlier time runs later: it is late (step 5), and a full store can refuse another bundle than with one cutoff. That is `contract.md`, N7: each queue has its own cutoff, and no press waits for another producer. Each case is counted and in the trace, and L2 states it |
| `shown` | see part B |
| `wake` | see part B and O4 |

## S. A swap

A swap is prepared off the tick, against the text of the program that it replaces: `from`. It brings the new program, a token that its sender chose, and a map with exactly one entry for each cell of the new program. A cell is **the same cell** in both programs when the name of its block and its own name are equal (K5: "the same identity").

| Entry | The new cell gets | Permitted when |
|---|---|---|
| `(block cell keep)` | the value of the same cell of `from` | `from` has the same cell, and its type is within the new type |
| `(block cell start)` | its start value | `from` does not have the same cell. So no swap sets a state of the desk again: a kept Master stays (K5) |
| `(block cell (convert a))` | the value of `a`, which reads cells of `from` with `(old b c)`. `a` must be within the new type. When `from` has the same cell and its value fits the new type, that value stays and `a` is not used (round 2, B09). Each part of a record or of an array whose old value fits the type of its new part stays too (round 3, B09). A part is the same part by its name, and an array part by its index, also when the record or the array has more parts or fewer than before (round 4, B11). A variant keeps its tag when the new type has that tag. When `a` has the same tag there, the rule goes on inside the tag. When `a` has another tag, the old value stays when each of its parts fits its new part: a place that the old value does not have gets the zero of its type (part V). Else the value of `a` is used. So a map that gives each slot as empty does not remove a play that the new type can hold (round 5, B03). A part that has no place in the new type must be the zero of its type: see "Less room" below | `from` does not have the same cell; or it has it with a type that is not within the new type. A cell that can be kept must be kept |

| # | Rule at the tick |
|---|---|
| S1 | A swap is an entry of the program queue in the order of the wake (step 4). Each instant before it runs the old program. Each instant after it runs the new one |
| S2 | The swap is refused, counted and reported, and nothing changes, when: the text of the program of the machine is not `from`; or the new program refuses an item of a held bundle, by its type or by its guard, after the rule for a shorter array and its inverse for a longer array (part V; round 5, B05, B10; round 6, B19); or it refuses an owed release; or the port of an owed release can refuse in it (part F, "A refusal by the program"); or a cell that the map converts has no room for a part that plays ("Less room" below). Each of the two values is read as the new patch has it (S6): a field that is gone makes a gap, not a refusal. The store is the store at the turn of the swap. So what the machine accepted stays whole |
| S3 | Else, at the time of the swap as for each entry (step 5): the `each` statements of each block of the **old** program run. So the old state is the state at this time: a play that ended before the swap has ended. Not so for an old program that a swap brought, and that ran no instant of an entry and made no frame since: it takes no step, and two swaps with nothing between them are the two maps in turn (`contract.md`, stop condition 3 of Phase 1; round 2, B12). A program that made a frame is in use (K5): it takes its step, so an end that its frame showed stays an end (round 4, B05). This replaces round 3, B04, which said that a frame does not count. Then each entry of the map reads the cells of the old program. Then the machine has the new program and the new cells |
| S4 | Each swap has a **receipt**: its serial in the program queue, which the publish call returns to its sender. Reports, each with the receipt and the token of a swap: `refused` (S2); `runs`, in the wake in which the new program makes its first frame; `replaced`, when a later swap replaces a program that made no frame (K5: replaced before use). "No use" means no frame. An instant between the two swaps runs in the middle program, and the second map reads what it did |
| S5 | The count of a swap is 1, plus the count of the `each` statements, plus 1 for each held bundle and 1 + the size of the value for each port that one of its messages calls, plus the same for each port that an owed release calls, plus, for each cell, 1 + the size of the value, plus the count of each `convert`. The count of a held item and of an owed release has the count of the guard of its new port too. The check for room adds the size of the old value of each cell that the map converts and that `from` has. The count of a swap that is refused with `room` is 1, plus the count of the `each` statements, plus the sizes that the check read. Its bound uses the sizes of the types of both programs, the largest bound of a guard of the new program, the places of the store and the 256 owed releases. A message with a pattern, and a release with one, can call each port that the program has. So the bound counts the number of ports of the program for each place and for each release (round 4, B03). The preparation gives the bound and the work memory of the swap (part C), off the tick, before the swap is published (round 2, B20). Phase 2 can give `keep` a smaller count |
| S6 | A change of the patch is a swap. **The same number is the same field** in both texts. A swap has no field map and changes no field number. The new patch can give a field other channels, another kind and another policy: each play and each hold follows its field, as today (`rig/src/table.rs`: "every playing look and grab follows its fixture"). **No number names two fields.** The preparation refuses a new patch when its `next` is less than `next` of `from`, and when it has a field number that is less than `next` of `from` and that `from` does not have. So a number that a patch of this machine removed does not come back: a field that comes back gets a new number. The preparation gives the numbers, off the tick: it keeps the number of each field that stays, and it takes the number of each new field from `next`. A show file needs no field number. The numbers do not end: with 524,288 new fields in each of 1,000 swaps a second they last more than 500 years. A field that the new patch does not have is **gone**. Each offer of the state for a field that is gone becomes a gap: in each kept cell, in each `(old b c)`, in each held item and in each owed release. For the map rule, the field type of `from` counts as the field type of the new patch. No integer of the state is a field number: the field type takes only a number that is known at load (round 2, B10; round 3, "B10 of round 2") |

So frame N−1 is whole from one program, and frame N is whole from the newest program before the cutoff: the frame instant is the last instant of a wake.

**Less room.** No swap removes something that plays (decision of the lead after round 5).

| The old value of the cell | The new type | The swap |
|---|---|---|
| A play in slot 1 | 1 slot | is refused: `room`, part `sources slots 1` |
| A play in slot 0 | 1 slot | runs: slot 1 is empty, and the play stays |
| A play in slot 1 with a word in place 1 of its tree | 1 word in a tree | is refused: `room`, part `sources slots 1 some look tree words 1` |
| The same play after its release | 1 word in a tree | runs |
| A play with one word, in place 0 | 1 word in a tree | runs: each place that goes has no word |

| # | Rule |
|---|---|
| R1 | The check is for each cell that the map converts and that `from` has. It reads the old value of the cell at the time of the swap: the `each` statements of the old program run first, on a copy of the cells, as in a frame instant (S3). So a play that ended before the swap does not refuse it |
| R2 | The check follows the old value and the two types: each name of a record, each index of an array, and the tag of a variant when the new type has that tag |
| R3 | A part has **no place** when it is a part of a record with a name that the new record does not have, or a part of an array at an index that the new array does not have |
| R4 | A part with no place must be the zero of its old type (part V). A type with no zero has no such value. Else the swap is refused with the reason `room`, and the copy of the cells is dropped: no cell changes, and `now` stays |
| R5 | The record of the refusal names the first such part: the block, the cell, then each name, index and tag on the way to the part |
| R6 | An offer for a field that is gone is a gap before the check (S6). So a word for a field that the new patch does not have refuses no swap |
| R7 | A number inside a variant that is not in the range of its new type has no place too: the swap is refused with `room`, and the record names the number. Without this rule the `convert` gives the whole value of the variant, and a play that has a target of 2 places goes when the new targets have 1 place (round 6, B13). A number outside a variant is for the `convert` to decide, as before |
| R8 | A patch edit makes no size smaller. The desk requests less room in a separate swap against the confirmed program. A new patch edit waits for confirmation. Match both receipt and token. After `runs` use the smaller program. After `refused` use the unchanged program. If press growth makes the frame, use the confirmed program from that newer receipt. See part K for the press. |

Retained room costs **work as well as memory**. At `fa0a8a23` the breaker measured 2,513 and 2,723 operations for the same receipt with room for one and 16 words. The bounds were 2,563,427 and 2,564,747. Round 7 changes the program. [The new measurements](rounds/phase-1-round-7.md#r8-results) include memory and both work numbers. These are counts of the interpreter, not time on a device.

Not a matter of room: a tag that the new type does not have, and a number outside its new range. There the `convert` gives the value, as before. A cell that the new program does not have is not checked: the map names the cells of the new program only, and the writer of the program removed that state. A held item with more parts than its new port follows R4: the machine cuts each last place of an array that is the zero of its type, which is the inverse of the rule for a shorter array (part V). So a swap to a wider port and back keeps a held item (round 6, B19). A last place that is not the zero refuses the swap with `held` (S2). A writer who wants less room and another place for each part gives the cell a new name: a `convert` for a cell that `from` does not have reads the old cells as it wants.

## X. What the language cannot express

| Not expressible | What stops it |
|---|---|
| A function that calls itself, also through another function | a part names only what is written before it. A block too |
| A loop with no constant bound | `for` and `build` take a number that is known at load. There is no other loop |
| A value of a size that is not known at load | each type has one size. No type names itself |
| A read of a clock, a file, a device, or chance | no such form. The times are `at`, `sent`, `wake` and `shown`, the same for each block of an instant. The number of the wake, `wake-number`, is an input of the wake as its frame time is |
| A read of a count | no form reads a count of the machine or of a program. A program that needs the number keeps it in a cell, with a type and a place in each swap map |
| A count of the frames that a program keeps | a frame instant changes no cell, so a program cannot count frames. It can read the number of the wake that runs an instant (`wake-number`, part B): the machine counts the wakes, not the program |
| A loop in the graph without a delay | D1: the read of a later block is the value of the instant before |
| An integer outside its range, a division by 0, an index outside an array | the type rules of part E |
| A write to the cell of another block | `set` takes a cell of its own block |
| A read of the state of another block that the block did not share | `(cell b c)` takes a `shared` cell. The engine program keeps the state of each source in cells that are not shared (part 2). The result reads each cell: it is not a source |
| An entry that is applied in part | an item and a bundle are checked whole when they arrive, and a `refuse` statement puts each cell back (part F) |
| A frame byte that the Mixer did not make | the result has the type that the Mixer reads, and no form makes a frame |
| A source that reads the output of the Mixer | the frame is not a value of the language |
| A level of a virtual dimmer that the Mixer did not mix | the level is the byte of a control channel after steps 1 to 3. The result has no part for it |
| Identify on a channel that is not brightness or colour | step 6 of part M writes only a field with the mark of the patch, and no channel that a field without the mark has |
| A number of the state that names a field | the field type (part V) |
| A field number that names another field after a swap | S6: a swap changes no number, and `next` does not go down |
| A Blackout that is not on or off | `blackout` is `bool` |
| Memory that grows | the cells have fixed types. A name lives to the end of its list |

## C. The cost bound and the memory

For `observe-rows`, let A be the size of its declared array. The frame bound includes 3A for two scans, the selected words and the bit per row. The machine reserves A for the rows. Commit can consume the rows by resetting their validity; rollback retains the old input. A frame box and its queued result each need P bits in addition to the bytes of the frame. The output thread never waits for a box. These are interpreter units, not measured tick times.

For the P4 output details, reserve staging and ring places before the adapters run. If a prepared route has at most B changed bytes and S send attempts per frame, each place holds a fixed header, B offset and byte pairs, and S send records. An output trace lane uses the largest B and S of its prepared routes. The wake adds at most 2 × staging places × (1 + B + S) units, for copying and draining the records. The reference charges the actual record sizes within that bound. Only the tick writes those details to the ring. A record lost in staging or at the ring increments `trace-lost` and leaves the K7 report intact. Input admission checks at most 256 messages, 65,535 bytes of addresses and member names, 8,192 value nodes, and 64 levels before any trace copy. Each cutoff can stage 73,984 units of original data and copy 147,968 units across both trace views. A held entry keeps its verified packet until the last turn that needs it. A packet that does not fit has no trace backing. A unit is a message header, name byte or value node. A bundle adds one header. The wake charges the actual units even if the command later rolls back. Add the reserved units once to the pre-execution bound.

A missing detail keeps the entry identity and original index, never a shortened address. Count the loss once per original entry, even across its held turn or owed release. The memory bound includes each input place, store place, scheduled-release place and the copy budget. This bound is for input trace storage. It is not a byte bound for caller-owned decoded inputs or for the exact command keys used to match an owed release. A full trace cannot change a call, release, frame result or delay report.

| | Rule |
|---|---|
| Bound of a port | 1, plus the size of the type of the port, plus the bound of its guard, plus the sum, over the blocks, of the bound of `each` and of the `on` part of that port. So an item with no `on` part has a bound too |
| Bound of the frame instant | 1, plus the bound of `each` of each block, plus the bound of the result |
| Bound of a wake | The count of a wake is 1 and its count for each record of the trace, plus the check of each entry that was taken, plus the old values that an instant kept. Compute the bound before running the first turn. For the queue, store and frame terms separately, use the largest unit cost among the installed program and every program that a swap could install at this cutoff. Include both prepared growth alternatives. Add the bound of each swap once, using the larger alternative for growth. Include the trace allowance only once (round 9, R9-07). Its bound has four terms and the swaps (round 3, B18). **(1) One place of a queue:** 2, for the record of the entry and the record of a late entry; plus two times the check of a message, for the message and for the release that it can state; plus the instants. The check of a message is, for each port, 1, the size of its type and the bound of its guard: a message with a pattern is checked against each port that it matches (round 4, B03). It is 1 when the program has no port. A refused entry costs 1 + the integers that the check read, which is not more than that. The instants are the sum of the bounds of the ports, two times for a program with a `refuse` statement: to put the cells back is 1 + the size of the value for each `set` that ran, and 1 for each `count` statement that ran, and that is not more than the count of the instant (round 4, B13). The largest wake has each place of each queue: 256 commands, 64 reports, 8 beats, 2 readings: 330 places. **(2) One place of the store** whose bundle is due: 2 and the instants. **D150:** if the program can refuse, add `1 + 2 × port bound` for each port that cannot refuse, per store place and per queue place. One release pattern can call all of those ports after rollback. This covers each port record, instant and saved value. A bundle admitted in this wake can also be due in this wake. **(3) 3 for each of the 256 packets** that an adapter refused: its record, the count 1 of its refusal, and the record of a late entry. **(4) The frame instant** and its record. For each swap of the wake: its bound and 2. The count of the Mixer is a formula of the offers and the channels (Phase 2), and it is not in this number. The reference stops with `LAW` when the count of a wake is more than this bound |
| Refusal | the engine refuses a program whose bounds, at the largest wake of K4, are more than the unit budget (K2). The unit budget is a number of Phase 2 |
| Memory | `cells`: the sum of the sizes of the cell types. The frame instant has a copy, so the machine keeps two times that. `work`: at most B × (1 + Z), where B is the largest bound of an instant and Z is the largest size of a value: of a cell, of a port, or B. Each form that makes, reads or names a value counts 1 or more (`let` counts 1: round 2, B19), and a value that a form made is not larger than B. A swap has its own `work` by the same formula, with the bound of the swap (S5). Both numbers are known at load. The runner prints them for each program, and `(memory cells work)` states them. Phase 2 gives a smaller number for `work`. `undo`: a program with a `refuse` statement keeps the old value of each place that the entry in turn wrote, until the entry ends. That is at most the sum of the bounds of the instants of the largest entry, and never more than `cells` when the machine keeps only the first old value of a place. Phase 2 gives the form: a list of old values, or a third copy of the cells. `counts`: one number of 64 bits for each count place of the text: 1 for a name, and for a name with an index each number that the type of the index can have. It is known at load. The reference sums the counts of each program in one table. In the engine the table is of the program, and the swap gives the sums of the old table to the reader of the counts, off the tick |

## L. The laws

| # | Law | Checked by |
|---|---|---|
| L1 | The same inputs give the same frame | `tests/page.rs` runs each scenario twice. No form reads a clock or chance |
| L2 | A frame does not depend on the rate of an output, when no entry is late and the program reads none of `wake`, `shown`, `wake-number` and `first-rows` | (a) by part F: the due outputs are not an input. (b) an added wake with no entry changes no cell and not `now` (step 6), so each later instant and each later frame is equal: round 1, B02. One limit, from K5: a wake between two swaps makes the middle program a program in use, and the second swap takes its step (S3; round 4, B05). A second limit, from K7: the added wake has a number, so each later wake has a higher one. The engine program keeps the number of the wake of a press (`from` of a duty), and only an outcome of an output reads it. So the cells are equal when the wakes are numbered again, and the test compares them so (round 6, B06). (c) a scheduled bundle gives the same instants on each side of a cutoff, and a queue keeps its arrival from wake to wake: round 1, B11; round 2, B02, B06. `tests/round2.rs` runs 300 generated lists of entries with one cutoff and with many: the same frame, the same cells. `tests/old_engine_wake.rs`, `l2_an_added_wake_changes_no_cell_and_no_later_frame`: 100 generated runs of 40 wakes of the engine program, with 1,749 added wakes. No added wake changes a cell or `now`, and a twin machine with no added wake gives the same frames and the same cells. The condition of the test: an added wake is after the last wake, and not after the stamp of an entry of the next wake, else that entry is late. Exception 1: a late entry (part F, step 5; `contract.md`, N7), counted and in the trace: round 2, B07. Exception 2, by an owner rule (O4): a play that starts "now", and a press that is late for its beat, start at the frame time of the wake that takes the press: `wake`. Exception 3: an end that a frame showed stays an end, as in the engine of today: `shown` (round 2, B08). Only the engine program reads these two names |
| L3 | Each press stays for the stay time of each attached output that is not excused. A release never waits: no frame shows a source with no open obligation after its release, and each later command sees a lingering source as released | part K. `tests/linger_law.rs`: 300 generated runs against a model outside the program, 18,000 frames, 28 of 28 wrong versions fail. `tests/linger.rs` and example 6: the rows by hand |
| L4 | A swap obeys K5 | scenario 5: S1, S3. Round 1: B03, B04, B07 |
| L5 | A swap keeps each play, hold, Blackout, Master and the Clock | by the map rule: the same cell is kept, or converted from its own old value. Scenario 5; round 1, B05. `tests/round5.rs`, `b03`: a play stays when a size of the tree grows, also with a map that gives each slot as empty. `less_room_refuses_a_swap_that_removes_a_word_that_plays` and `..._a_slot_that_plays`: a swap that has no room for a part that plays is refused, so the play stays whole. `tests/old_engine_wake.rs`, `l5_a_swap_keeps_each_play_each_hold_and_the_clock`: 100 generated runs with 598 swaps to a program with more room. Each frame is the frame of the engine of today, which has no swap. The test found one defect: `swatch` read the room of the program to decide if a row is whole, so a swap to more room changed a frame. The tree has `count` now (part 2B) |
| L6 | A refused swap leaves the state as it was | scenario 5: at preparation and at the tick (S2). `tests/round5.rs`, `less_room_refuses_a_swap_that_removes_a_part_of_a_record`: the `each` statements of the check for room change no cell |
| L7 | Replaced before use: the state is the result of each map in turn, and of each instant between them in the middle program. With no instant between them the middle program takes no step (S3). The middle program makes no frame | scenario 5: two swaps and an item between them in one wake (S4). Round 2, B12 |
| L8 | Two swaps in two wakes give the state of the interpreter that runs them in turn | by S1 to S3: there is no other rule. `tests/old_engine_wake.rs`, `l8_swaps_in_adjacent_wakes_run_in_turn`: 100 generated runs with 595 swaps to more room and 2,788 swaps of the rules. 2,157 wakes have a swap directly after a wake with a swap. Each frame is the frame of the engine of today, which takes each change in turn |
| L9 | Each program ends within its cost bound | the machine of the reference stops with `LAW` when the count of an instant, of a swap or of a wake is more than its bound. `tests/sound.rs`; `tests/part_2e.rs`, `b18` |
| L10 | Memory after the load is constant | the machine of the reference stops with `LAW` when a cell has a value outside its type, after each instant, and when the named values of an instant or of a swap hold more integers than `work`. Part C gives the number |
| L11 | The order of offers does not matter | step 2 of part M is one total order. `tests/who_wins.rs` runs each row in both orders. Round 1: B24, B25. `tests/who_wins_engine.rs` runs each row of `who-wins.md` on the engine program (part 2D) |
| L12 | A field number names one field for the life of a machine. An item reaches the field of its number, or it is refused | S6 and part F, "A field number from outside". `tests/round3.rs`: 300 generated chains of patch swaps, some with a wrong patch. After each swap an item comes for each number that a patch had: its byte is on the channel of its own fixture, or the item is refused with the reason `field` |
| L13 | An entry that the program refuses leaves each cell, each count of the program and `now` as they were before the attempt. D150 release instants follow rollback | part F, "A refusal by the program". `tests/round6.rs`, `b17_a_count_is_kept_when_the_cells_of_its_instant_are_kept`, for the counts. `tests/round4.rs`, `b13_a_refuse_statement_puts_the_entry_back`: an item, a bundle with a `set` of an earlier item, and a held bundle at its time. The count of one refusal is worked by hand: 9 |

## Examples

Each expected byte and count below is worked by hand from the rules of this page.

### 1. A fader and Master

`(frame (channel byte who) ...)` states bytes of the last frame; `who` is `rest`, `raw`, `identify` or the place of a source. `(order (time what) ...)` states the instants of the last wake with `at`; `(sent ...)` states them with `sent`; `(trace (queue serial what) ...)` states each record of the trace. `(input-trace (queue serial what index address value) ...)` checks the original messages of the last wake. Use `none` for the index of a message outside a bundle. Example 6 has the words for the engine of today and for the items of an output. A record of a refusal can have its reason after the word, and a record of `room` has the part after the reason: `(2 1 refused-swap room k pair extra)`. The value of an item is written whole: a number, `true`, `false`, `(rec (name value) ...)`, `(arr value ...)`, `(tag name)` or `(tag name value)`. Part 2E added these words. In a bundle, `(port value (owes port value))` is a hold. `(from t1 entry)` gives `t1` to an entry, and a tag `(osc units)` is a tag as it was written. `(origin (queue serial t1 tag) ...)` states both for each record but the frame, with `none` for a value that the adapter did not tell. `(spent n)` states the count of the last wake, `(wake-bound n)` the bound of a wake with no swap, and `(refusals (queue serial count) ...)` the count of each record of a refusal. `(publish stamp token from to map ...)` is a publish call that gives a receipt, and `(publish-refused ...)` is one that finds no place.

| Wake | Item | Byte of channel 0 | Worked |
|---|---|---|---|
| 1 | none | 0 | the source offers the word 0 |
| 2 | `level` 200 | 200 | the word is 200 × 256; a byte field takes the high byte |
| 3 | `master` 128 | 100 | 0 + 200 × 128 / 255 = 100.39 |
| 4 | `level` 3 | 2 | 3 × 128 / 255 = 1.506: rounded half away from dark |

Counts. An instant of `level`: 1, plus the size 1 of the value, plus `(set level x)` with 1 + 1: 4. `offer` has the size 3, the source type 6, `raw` 3, the result type 14. The sources have the bound and the count 33. `(arr (tag raw free))` has the bound 1 + 3 + (1 + 3) = 8 and the count 1 + 1 + (1 + 1) = 4; the same for `identify`. The result has the bound 1 + 14 + 33 + 8 + 1 + 0 + 8 = 65 and the count 1 + 10 + 33 + 4 + 1 + 0 + 4 = 53. The frame instant adds 1. Memory: 2 cells; `work` is 66 × (1 + 66).

```scenario
(program fader
  (port level (int 0 255))
  (port master (int 0 255))
  (patch (space 2)
    (channel 0 0 0)
    (field 0 byte 0 fades latest (follows 0 1)))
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
    (master (cell desk master))
    (blackout false)
    (identify (arr (tag offer gap))))))
(start fader)
(memory 2 4422)
(wake 1000)
(frame (0 0 0) (1 0 rest))
(wake 2000 (queue 3 (item 1500 level 200)))
(frame (0 200 0))
(order (1500 level) (2000 frame))
(bound level 4) (counted level 4)
(bound frame 66) (counted frame 54)
(wake 3000 (queue 3 (item 2500 master 128)))
(frame (0 100 0))
(wake 4000 (queue 3 (item 3500 level 3)))
(frame (0 2 0))
```

### 2. The delay

Two programs with the same two blocks in two orders. `a` adds 1 to `y` of `b`. `b` copies `x` of `a`. Both cells are `shared`.

| After instant | `a` first: x, y | `b` first: x, y | Why |
|---|---|---|---|
| 1 | 1, 1 | 1, 0 | `b` first reads `x` of the instant before: 0 |
| 2 | 2, 2 | 2, 1 | |

```scenario
(program a-first
  (port tick (rec))
  (patch (space 1))
  (type source (variant (silent) (sounds (rec (rank (int 0 2)) (order (int 0 9)) (offers (arr 1 offer))))))
  (block a (shared x (int 0 100) 0) (on tick v (set x (clamp 0 100 (+ (cell b y) 1)))))
  (block b (shared y (int 0 100) 0) (on tick v (set y (cell a x))))
  (result (rec (sources (arr (tag source silent))) (raw (arr (tag raw free))) (master 255) (blackout false) (identify (arr (tag offer gap))))))
(program b-first
  (port tick (rec))
  (patch (space 1))
  (type source (variant (silent) (sounds (rec (rank (int 0 2)) (order (int 0 9)) (offers (arr 1 offer))))))
  (block b (shared y (int 0 100) 0) (on tick v (set y (cell a x))))
  (block a (shared x (int 0 100) 0) (on tick v (set x (clamp 0 100 (+ (cell b y) 1)))))
  (result (rec (sources (arr (tag source silent))) (raw (arr (tag raw free))) (master 255) (blackout false) (identify (arr (tag offer gap))))))
(start a-first)
(wake 100 (queue 3 (item 10 tick (rec))))
(cell a x 1) (cell b y 1)
(wake 200 (queue 3 (item 110 tick (rec))))
(cell a x 2) (cell b y 2)
(start b-first)
(wake 100 (queue 3 (item 10 tick (rec))))
(cell a x 1) (cell b y 0)
(wake 200 (queue 3 (item 110 tick (rec))))
(cell a x 2) (cell b y 1)
```

### 3. The order of a wake

The store has 2 places. The cell `last` keeps the last value that a port got. The cell `late` keeps `at` − `sent` of the last item of `a`. The queues are listed in another order than their places: that has no effect.

| Wake, T | Entry | Effective time | Why |
|---|---|---|---|
| 1, 1000 | queue 3: item, stamp 600 | 600 | |
| | queue 3: bundle of 2 items, stamp 650, tag 900 | 900 | scheduled: 2 places from 650 to 900. It leaves the store in this wake |
| | queue 3: item, stamp 660 | 660 | a scheduled bundle raises nothing |
| | queue 0: beat, stamp 700 | 700 | |
| | queue 4: item, stamp 900 | 900 | after the bundle of queue 3: the queue number |
| | queue 0: beat, stamp 900 | 900 | after each command of the same time (O1) |
| | queue 4: bundle of 1 item, stamp 950, tag 5000 | held | 0 places are in use at 950 |
| | queue 4: bundle of 2 items, stamp 960, tag 6000 | refused | 1 place is in use at 960, and 1 + 2 is more than 2 |
| 2, 5000 | queue 3: items, stamps 4000 and 5000 | 4000, 5000 | |
| | the held bundle | 5000 | after the item of queue 3 at 5000: queue 4 |
| 3, 5500 | queue 5: item, stamp 100 | 100, runs at 5000 | `sent` is 100, `at` is 5000: `now` is 5000. The entry is **late**: counted and in the trace |
| | item to a port that is not there; item with the value 77 | refused | |

```scenario
(program log
  (port a (int 0 9))
  (port b (int 0 9))
  (patch (space 1))
  (type source (variant (silent) (sounds (rec (rank (int 0 2)) (order (int 0 9)) (offers (arr 1 offer))))))
  (block seen
    (cell last (int 0 9) 0)
    (cell late (int 0 9223372036854775807) 0)
    (on a x (set last x) (set late (max 0 (- at sent))))
    (on b x (set last x)))
  (result (rec (sources (arr (tag source silent))) (raw (arr (tag raw free))) (master 255) (blackout false) (identify (arr (tag offer gap))))))
(start log 2)
(wake 1000
  (queue 4 (item 900 a 4) (bundle 950 5000 (a 5)) (bundle 960 6000 (a 6) (a 7)))
  (queue 0 (item 700 b 1) (item 900 b 6))
  (queue 3 (item 600 a 1) (bundle 650 900 (a 2) (b 2)) (item 660 a 3)))
(order (600 a) (660 a) (700 b) (900 a) (900 b) (900 a) (900 b) (1000 frame))
(cell seen last 6)
(count held 2) (count refused-bundle 1)
(wake 5000 (queue 3 (item 4000 a 7) (item 5000 a 8)))
(order (4000 a) (5000 a) (5000 a) (5000 frame))
(cell seen last 5)
(wake 5500 (queue 5 (item 100 a 9)) (queue 3 (item 5200 nothing 1) (item 5300 a 77)))
(order (5000 a) (5500 frame))
(sent (100 a) (5500 frame))
(count late 1)
(trace (5 1 late) (5 1 a) (3 6 refused-item) (3 7 refused-item) (frame))
(cell seen last 9) (cell seen late 4900)
(count refused-item 2)
```

### 4. Refused at load

Each `refused-part` line puts its parts into the smallest program, which is accepted alone. A `refused` line is a whole program. The word after `refused-part` or `refused` must be in the reason.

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
(refused-part cell (block a (shared c (int 0 9) 0)) (block b (each (set c 1))))
(refused-part cell (block a (cell c (int 0 9) 0)) (block b (cell d (int 0 9) 0) (each (set d (cell a c)))))
(refused-part before (block a (cell c (int 0 9) 0) (each (set c (call f)))) (fn f () (int 0 9) 1))
(refused-part port (block a (cell c (int 0 9) 0) (on frame x (set c 1))))
(refused-part each (type t (variant (x) (y))) (fn f ((v t)) (int 0 9) (match v (x u 1))))
(refused Mixer (program bytes (patch (space 1)) (block a (cell c (int 0 255) 0)) (result (arr (cell a c)))))
(refused next (program p (patch (space 2) (next 2) (channel 0 0 0) (channel 1 0 0) (field 1 byte 0 fades latest (follows)) (field 2 byte 1 fades latest (follows)))))
(refused control (program p (patch (space 2) (channel 4 255 0) (field 0 byte 4 fades latest (follows 0)))))
(refused Master (program p (patch (space 2) (channel 2 255 0))))
(refused policy (program p (patch (space 2) (channel 0 0 0) (field 0 byte 0))))
```

### 5. Swaps

Four programs with one block, `desk`. `v1`: the byte is `level`. `v2`: one more cell, `dim`, starts at 128 and is the Master level. `v3`: the cell is a 16-bit word, `level16`. `v4`: `level` goes to 100 only. Swaps go in queue 2, with a token after the stamp.

| Wake | Entries | Program of the frame | State | Byte | Reports | Worked |
|---|---|---|---|---|---|---|
| 1 | `level` 200 | v1 | level 200 | 200 | | |
| 2 | swap 1 to v2: `level` keep, `dim` start | v2 | level 200, dim 128 | 100 | 1 runs | 200 × 128 / 255 = 100.39 |
| 3 | swap 2 to v3: `level16` = 257 × level; then `level` 5 | v3 | level16 1285 | 5 | 2 runs | v3 runs the item: 5 × 257. The high byte of 1285 is 5 |
| 4 | swap 3 to v1 at 3100; `level` 7 at 3150; swap 4 to v2 at 3200 | v2 | level 7, dim 128 | 4 | 3 replaced, 4 runs | v1 runs the item and makes no frame. 7 × 128 / 255 = 3.51 |
| 5 | swap 5, prepared against v1 | v2 | as before | 4 | 5 refused | refused at the tick (S2) |

The last 6 lines are maps that the preparation refuses, against v2: a `keep` of a cell that v2 does not have; a `convert` that can be outside its type; a map that does not name each cell; a `start` and a `convert` for a cell that can be kept; The last wake goes to v4, where `level` has a narrower type: the value 7 fits, so it stays, and the `convert` is not used.

```scenario
(program v1
  (port level (int 0 255))
  (patch (space 1) (channel 0 0 0) (field 0 byte 0 fades latest (follows 0 1)))
  (type source (variant (silent) (sounds (rec (rank (int 0 2)) (order (int 0 9)) (offers (arr 1 offer))))))
  (block desk (cell level (int 0 255) 0) (on level x (set level x)))
  (result (rec (sources (arr (tag source sounds (rec (rank 2) (order 1) (offers (arr (tag offer word (rec (field 0) (value (* 256 (cell desk level))))))))))) (raw (arr (tag raw free))) (master 255) (blackout false) (identify (arr (tag offer gap))))))
(program v2
  (port level (int 0 255))
  (patch (space 1) (channel 0 0 0) (field 0 byte 0 fades latest (follows 0 1)))
  (type source (variant (silent) (sounds (rec (rank (int 0 2)) (order (int 0 9)) (offers (arr 1 offer))))))
  (block desk (cell level (int 0 255) 0) (cell dim (int 0 255) 128) (on level x (set level x)))
  (result (rec (sources (arr (tag source sounds (rec (rank 2) (order 1) (offers (arr (tag offer word (rec (field 0) (value (* 256 (cell desk level))))))))))) (raw (arr (tag raw free))) (master (cell desk dim)) (blackout false) (identify (arr (tag offer gap))))))
(program v3
  (port level (int 0 255))
  (patch (space 1) (channel 0 0 0) (field 0 byte 0 fades latest (follows 0 1)))
  (type source (variant (silent) (sounds (rec (rank (int 0 2)) (order (int 0 9)) (offers (arr 1 offer))))))
  (block desk (cell level16 (int 0 65535) 0) (on level x (set level16 (* 257 x))))
  (result (rec (sources (arr (tag source sounds (rec (rank 2) (order 1) (offers (arr (tag offer word (rec (field 0) (value (cell desk level16)))))))))) (raw (arr (tag raw free))) (master 255) (blackout false) (identify (arr (tag offer gap))))))
(program v4
  (port level (int 0 255))
  (patch (space 1) (channel 0 0 0) (field 0 byte 0 fades latest (follows 0 1)))
  (type source (variant (silent) (sounds (rec (rank (int 0 2)) (order (int 0 9)) (offers (arr 1 offer))))))
  (block desk (cell level (int 0 100) 0) (on level x (set level (min x 100))))
  (result (rec (sources (arr (tag source sounds (rec (rank 2) (order 1) (offers (arr (tag offer word (rec (field 0) (value (* 256 (cell desk level))))))))))) (raw (arr (tag raw free))) (master 255) (blackout false) (identify (arr (tag offer gap))))))
(start v1)
(wake 1000 (queue 3 (item 500 level 200)))
(frame (0 200 0))
(wake 2000 (queue 2 (swap 1500 1 v1 v2 (desk level keep) (desk dim start))))
(cell desk level 200) (cell desk dim 128)
(frame (0 100 0))
(reports (1 runs))
(count replaced 0)
(wake 3000
  (queue 2 (swap 2100 2 v2 v3 (desk level16 (convert (* 257 (old desk level))))))
  (queue 3 (item 2200 level 5)))
(order (2100 swap) (2200 level) (3000 frame))
(cell desk level16 1285)
(frame (0 5 0))
(wake 4000
  (queue 2
    (swap 3100 3 v3 v1 (desk level (convert (div (old desk level16) 257))))
    (swap 3200 4 v1 v2 (desk level keep) (desk dim start)))
  (queue 3 (item 3150 level 7)))
(order (3100 swap) (3150 level) (3200 swap) (4000 frame))
(cell desk level 7) (cell desk dim 128)
(frame (0 4 0))
(reports (3 replaced) (4 runs))
(count replaced 1)
(wake 5000 (queue 2 (swap 4100 5 v1 v3 (desk level16 (convert (* 257 (old desk level)))))))
(reports (5 refused))
(count refused-swap 1)
(cell desk level 7)
(frame (0 4 0))
(prepare-refused keep v3 (desk level16 keep))
(prepare-refused outside v3 (desk level16 (convert (* 300 (old desk level)))))
(prepare-refused each v2 (desk level keep))
(prepare-refused start v1 (desk level start))
(prepare-refused keep v1 (desk level (convert 0)))
(wake 6000 (queue 2 (swap 5100 6 v2 v4 (desk level (convert 100)))))
(reports (6 runs))
(cell desk level 7)
(frame (0 7 0))
```

### 6. A tap gives light (K7)

The engine program of today with one output. Channel 1 has a raw hold. Channel 0 has a grab at full, under Blackout.

| Wake, ms | Entries | Channel | Byte | K7 |
|---|---|---|---|---|
| 50 | press 9, release | 1 | 0 | no output: the release applies at once |
| 100 | output 0 is attached, stay 50 ms | | | |
| 200 | press 200, release | 1 | 200 | a tap in one wake: `Owed`, the hold lingers |
| 225 | the frame of 200 was dropped | 1 | 200 | it stays `Owed` |
| 250 | the frame of 225 was accepted, w = 226 | 1 | 200 | `Carried` until 226 + 50 |
| 275 | | 1 | 200 | 275 is before 276 |
| 300 | | 1 | 0 | `Met` |
| 400, 425 | a tap. The frame of 400 failed | 1 | 7, then 0 | `Excused`: count 1 |
| 500, 525 | a tap. The output is removed | 1 | 8, then 0 | `Excused`: count 2 |
| 550 | attached again | | | |
| 600, 625 | a tap. The frame of 550 was accepted | 1 | 6, 6 | a frame from before the press does not carry it |
| 650 | the output is silent | 1 | 0 | `Excused`: count 3 |
| 700 | press 10, release, press 20 | 1 | 20 | a new press ends the linger at once |
| 725 | release. The frame of 700 was accepted, w = 701 | 1 | 20 | `Carried` until 751 |
| 750, 751 | | 1 | 20, then 0 | `Met` at 751 |
| 760 | another device, stay 0. A grab at full | 0 | 255 | |
| 800 | Blackout on, off, on | 0 | 0 | the wake ends dark |
| 825 | Blackout off | 0 | 0 | the Blackout hold lingers: `Owed` |
| 850 | the frame of 825 was accepted, w = 826 | 0 | 255 | stay 0: `Met` in this wake |

The counts at the end: 8 lingers, which are 6 of raw holds and 2 of Blackout holds, and 3 excused obligations of output 0. `(count lingers n)` is the count `lingers`, and `(count excused o n)` is the count `excused` of output `o`.

`(engine name (sizes ...) (tree ...) (space n) patch ...)` is the engine program of today with these sizes and this patch (part T). The port `output` takes `(attached stamp output stay run)`, `(removed stamp output)`, `(silent stamp output run [eligible through])` and `(outcome stamp output run number frame t4 accepted w (capture name))`. An outcome can use `not-called`, `dropped`, `failed` or `nobody-listens` in place of `accepted w`.

`run` identifies the output run. `number` identifies the wake that made the frame, and `frame` is its time. For silence, `eligible` is the latest press time covered by the report, and `through` is the latest observation. Both default to the event stamp. After a wake, `(capture name)` saves the frame number, time and offered bits. An outcome that uses the capture must match its frame number and time. An outcome can also give the bits directly with `(offered true false ...)`. Use `(offered)` when the frame provides no play evidence. A number with `ms` gives a time in milliseconds.

`(reported produced published item)` supplies the times when the final evidence became available and entered the queue. The item keeps its event stamp. Without timing metadata, the scenario uses the event stamp for a link change, the latest observation for silence, and the latest of the event stamp, t4 and the write time for a frame. For a simulated asynchronous failure, give its completion in `reported`. A K7 report from the adapter's trace details uses any known write completion to determine when the result became available. This applies to successful and failed writes. Publication may be `NotKnown`. `(output-delays (event produced published cutoff producer-wait queue-wait) ...)` checks the last cutoff. The two waits are `NotKnown` when publication has no stamp.

```scenario
(engine today
  (sizes (plays 1) (grabs 1) (grab 1) (connections 1) (ids 1) (outputs 2))
  (tree (nodes 2) (items 1) (words 1) (targets 1) (size 1))
  (space 2)
  (channel 0 0 0) (field 0 byte 0 fades latest (follows 0 1)))
(start today 8)
(wake 50ms (queue 3 (item 50ms set-channel (rec (channel 1) (byte 9))) (item 50ms release-channel 1)))
(frame (1 0 rest))
(wake 100ms (queue reports (attached 100ms 0 50ms 1)))
(wake 200ms (queue 3 (item 200ms set-channel (rec (channel 1) (byte 200))) (item 200ms release-channel 1)))
(frame (1 200 raw))
(count lingers 1)
(wake 225ms (queue reports (outcome 201ms 0 1 3 200ms 201ms dropped (offered))))
(frame (1 200 raw))
(wake 250ms (queue reports (outcome 226ms 0 1 4 225ms 226ms accepted 226ms (offered))))
(frame (1 200 raw))
(wake 275ms)
(frame (1 200 raw))
(wake 300ms)
(frame (1 0 rest))
(wake 400ms (queue 3 (item 400ms set-channel (rec (channel 1) (byte 7))) (item 400ms release-channel 1)))
(frame (1 7 raw))
(wake 425ms (queue reports (outcome 401ms 0 1 8 400ms 401ms failed (offered))))
(frame (1 0 rest))
(count excused 0 1)
(wake 500ms (queue 3 (item 500ms set-channel (rec (channel 1) (byte 8))) (item 500ms release-channel 1)))
(frame (1 8 raw))
(wake 525ms (queue reports (removed 525ms 0)))
(frame (1 0 rest))
(wake 550ms (queue reports (attached 550ms 0 50ms 2)))
(wake 600ms (queue 3 (item 600ms set-channel (rec (channel 1) (byte 6))) (item 600ms release-channel 1)))
(frame (1 6 raw))
(wake 625ms (queue reports (outcome 551ms 0 2 12 550ms 551ms accepted 551ms (offered))))
(frame (1 6 raw))
(wake 650ms (queue reports (silent 650ms 0 2)))
(frame (1 0 rest))
(count excused 0 3)
(wake 700ms (queue 3
  (item 700ms set-channel (rec (channel 1) (byte 10)))
  (item 700ms release-channel 1)
  (item 700ms set-channel (rec (channel 1) (byte 20)))))
(frame (1 20 raw))
(wake 725ms (queue 3 (item 725ms release-channel 1)) (queue reports (outcome 701ms 0 2 16 700ms 701ms accepted 701ms (offered))))
(frame (1 20 raw))
(wake 750ms)
(frame (1 20 raw))
(wake 751ms)
(frame (1 0 rest))
(wake 760ms (queue reports (attached 759ms 0 0 3)) (queue 3
  (item 760ms grab (rec (entry 0) (change (tag start (arr (tag word (rec (field 0) (value 65535))))))))))
(frame (0 255 1))
(wake 800ms (queue 3
  (item 800ms blackout (rec (connection 0) (on true)))
  (item 800ms blackout (rec (connection 0) (on false)))
  (item 800ms blackout (rec (connection 0) (on true)))))
(frame (0 0 1))
(wake 825ms (queue 3 (item 825ms blackout (rec (connection 0) (on false)))))
(frame (0 0 1))
(wake 850ms (queue reports (outcome 826ms 0 3 22 825ms 826ms accepted 826ms (offered))))
(frame (0 255 1))
(count lingers 8)
(count excused 0 3) (count excused 1 0)
(count refused-item 0)
```

## T. The engine of today as a program (part 2A)

Part 2 comes in parts that a breaker can check one by one. This is part 2A: the plays, the grabs, the raw holds, Blackout, Master, Identify and the Clock. Part 2B, the tree of a look, has its own heading below. Part 2C is part K. Part 2D is below, and part 2E is at the end.

```mermaid
flowchart LR
  IT["Item<br/>a command of today"] --> CL["block clock<br/>settled, c"]
  CL --> SO["block sources<br/>plays, grabs,<br/>start order"]
  IT --> RW["block raw<br/>holds"]
  IT --> DK["block desk<br/>Master, Blackout,<br/>Identify"]
  SO --> RS["result<br/>one offer for each<br/>word of a look"]
  RW --> RS
  DK --> RS
  RS --> MX(["The Mixer<br/>part M"])
```

| Text | Is | Written from |
|---|---|---|
| [engine/1-time.vm](engine/1-time.vm) | the Clock: 52 functions | `engine-core/src/clock.rs`, `tempo-feeds.md` |
| [engine/2-curves.vm](engine/2-curves.vm) | the time inside a source, the arithmetic of a fade, and the tree of a look (part 2B) | `engine-core/src/evaluate.rs`, `wave.rs` |
| [engine/3-plays.vm](engine/3-plays.vm) | a look, a play, the launch, the end, Keep, a grab, K7 | `engine-core/src/playback.rs`, `evaluate.rs` (`Elapsed`, `Moment`), `engine/src/tick.rs` (`settle`, `stop`) |
| [engine/4-engine.vm](engine/4-engine.vm) | the four blocks | `engine-core/src/lib.rs` (`update`), `mix.rs` (`Grabs`), `tick.rs` (`run`, `swap`) |
| `reference/src/today.rs` | the text that the desk makes from the show: the sizes, the ports, the patch, the result | `rig/src/table.rs`: the table of the fields of each light |

The program of a show is these texts in this order: sizes, `1-time.vm`, patch, `2-curves.vm`, `3-plays.vm`, ports, `4-engine.vm`, result. The sizes of today: 32 plays, 992 grabs. Five more sizes are for the tree of a look (part 2B): its nodes, items, words and targets, and the most fields of one target. One look has targets × fields words. One grab has `grab-fields` words, a size of its own: the desk gives it from the rig, so a grab of a group does not depend on the saved looks (round 5, B08). Each number is 1 or more, also for a patch with no field (round 4, B07). The Mixer reads the larger number of offers for each source, with a gap in each place that a source does not have. A change of a size or of the patch is a swap (part S).

**The ports.** One port for each command of today (`engine-core/src/lib.rs`, `EngineCommand`).

| Port | Value | Command of today |
|---|---|---|
| `start` | slot, generation, the number of the saved look, rank, when (0 at once, 1 next beat, 2 next bar), the look | `Start` with the plan that it brings (`front.rs:1182-1196`). One item: a play is never without its look. The port has the guard `look-valid` (part 2B, "What the ports take") |
| `plan` | slot, generation, the look | `Plan`: a new look for a play that waits or plays, after an edit (`tick.rs:635-643`; round 4, B02). The same guard: a refused `plan` leaves the play with its look (round 5, B10) |
| `keep`, `release` | slot, generation | `Keep` (`tick.rs`, `stop`), `Release` |
| `release-all` | | `ReleaseAll` |
| no port: a swap | the constants `stay` and `rules` of the program text | `Rules`. `stay` is the part `other_end`. `rules` is the count of the rule changes of the desk. The part `brightness` is the policy of each field in the patch. So a change of the rules is one swap, and no frame has one half of it (round 4, B09) |
| `grab` | entry, and `start` words, `offers` words, `keep` or `free` | `Grab` with `GrabChange`, and the words that come with it |
| `grabs` | a list of `batch` places, each with nothing or with one entry and its change. `batch` is the number of the grabs plus 1: the desk of today frees each grab of one target and starts the grab of their group in one command (round 6, B12) | `Grabs` with some changes, as a release of a group: one command, applied in the order of the list (`tick.rs:699-715`; round 4, B10). `batch` is the number of grabs: one command can change each grab one time |
| `set-channel`, `release-channel`, `release-channels` | channel, byte | `SetChannel`, `ReleaseChannel`, `ReleaseChannels` |
| `set-dimmer`, `release-dimmer` | the slot of a virtual dimmer, 2 to 7, and the byte. Slot 0 is Master and slot 1 is Blackout: they have their own ports | designed, not built (`who-wins.md`, step 4). A hold of a hand on a virtual dimmer, as `set-channel` is for a channel |
| `master` | 0 to 255 | `Master` |
| `blackout-latch` | on or off | `Blackout`, the part `latched` |
| `blackout` | connection, on or off | `Blackout`, the part `holders`: the program keeps who holds, not a count |
| `tap`, `release-tempo`, `feed` | | `Tap`, `ReleaseTempo`, `Feed` |
| `feeds`, `lock`, `beat` | `beat`: the feed, the time at which it was published, the tempo, and `change`, `pos` and `strength` of OS2L ("The parts of an OS2L beat", below). The time at which it was heard is `sent` (round 4, B17) | designed, not built (`tempo-feeds.md`, 4a, 4d, 5b). `oracle/` has the Clock of today with these parts. Each of the three has a guard (part P): a feed list that has one feed two times, and a tempo outside 15 to 600 beats a minute, are refused when they arrive, and the bundle with them (round 4, B16) |
| `identify` | `on` and `off`: one offer for each place, the two sides of the blink. `half`: the half period. `lasts`: it stays until an item ends it, or it ends after a time | designed, not built (`channel-model.md`). Step 6 of part M decides what it can write. The block `desk` keeps the item and the time of its instant. The result gives the Mixer the side of the frame time: `on` in the first half period and in each second one after it, `off` in the others, and nothing at or after the end (round 4, B12). A gap in `off` shows what is under Identify, a word in `off` shows over it, and an item with `off` equal to `on` does not blink. The engine program has no number of Identify. The desk gives them: a half period of 250 ms, and for a probe an end after 30 s (`docs/history/screens-slice-1.md`: "about twice a second", "a probe also ends by itself after 30 seconds"). Under Blackout a request with a word is refused with the reason `blackout`, and its bundle with it (B13; part F, "A refusal by the program"). An item with no word ends Identify, also under Blackout. A probe of an address with no fixture is a field with the mark `identify` that one swap adds, with a number from `next`, and that a second swap removes (B14) |
| `settle` | | none. An item with no statement: the state goes to its time |

**The blocks.**

| Block | Cells | Rule |
|---|---|---|
| `clock` | `settled`, `c`, `bar`: each one shared | `each`: the Clock goes to `shown`, then to `sent` (`settle` two times). So an end that a frame showed is settled before an entry can change it (part B, `shown`). `settled` is the Clock before the command of the instant, `c` after it. `bar` gives the first beat of a bar |
| `sources` | `slots` (the plays), `grabs`, `order`, `launches`, `seen`, `ruled` | see the next table. Plays and grabs are in one block: they take their start order from one counter |
| `raw` | `held`: a byte or nothing for each channel. `dimmed`: a byte or nothing for each of the 6 virtual dimmers | a hold stays until its release, `release-channels` or `release-all`. The two free a `dimmed` hold too: a choice for the lead |
| `desk` | `master`, `latch`, `holders`, `identify` | Blackout is on when the latch is on or one connection holds it. `identify` has the item, the time of its instant and its end time. `each` makes it idle at its end. A frame reads the blink from its own time, so no cell changes for a blink |

| When | The block `sources` does | Engine of today |
|---|---|---|
| Each instant, with `settled` | 1. When the time of the Clock is later than `seen`: it keeps one start order for each play slot (`launches`), and `order` goes past them. 2. Launch: while a waiting play has a beat that the Clock reached, the play with the lowest beat, then the lowest order, then the lowest slot starts. Its start is the beat time at the crossing of its beat, and it takes the next kept order. 3. End: a play that plays once and is not before its end goes. A Show or Autopilot play stays as `kept`, with the time of this instant, when `stay` is on and the look gives a word | `update`, `Settle`; `Plays::launch`; `tick.rs`, `settle` |
| `start` | The beat is `next(when)` of the Clock. No beat, or a beat that is reached: `playing`. Else `waiting`. The play takes `order`, and `order` goes up by 1. Its start is the beat time at `wake` (O4). Then a launch | `Plays::start` |
| `plan` | Its own generation only, and not a kept play (`Plays::takes_plan`). The look changes. The start, the start order and the number stay | `tick.rs`, `swap`, `Brings::Plan` |
| `keep` | Its own generation only. `waiting`: the play goes. `playing`: `kept` with the time of now, or gone when the look gives no word | `tick.rs`, `stop` |
| `release` | Its own generation only: the slot is free | `Plays::release` |
| `release-all` | Each Manual play and each grab goes. The block `raw` frees each hold | `ReleaseAll` |
| The first instant of a program with a new count `rules` | A kept play goes when it is Manual, or when `stay` is off. Then the cell `ruled` has the count. The old program went to the time of the swap with its own rule (S3) | `unkept` |
| `tap` | A launch with `c`. Then each play whose start is after the settled time starts at `wake` | `launch`, `retempo` |
| `release-tempo`, `feed` | Only the second step of `tap` | `retempo` |
| `feeds`, `lock`, `beat` | As `tap`: they can move the grid. A `beat` that was heard before the last frame (`sent` is before `shown`) starts its plays at `wake`, not at the crossing (`tempo-feeds.md`, 5b, row 7). `tests/round4.rs`, `b04`: the scenario of the breaker gives 255 in the frame that takes the beat, and 0 with no such rule (round 4, B04) | designed |
| `grab`, `grabs` | `start`: the entry takes `order` and the words, and `order` goes up by 1. `offers`: new words for an entry that is in use. `keep`: a mark, no light changes. `free`: the entry is free | `Grabs::change`; `tick.rs`, `swap` |

**The time inside a source** is a `moment`: `count` / `scale` beats in Q32, plus `part` / `divisor` of one count, and `left`, the limit from the left (`evaluate.rs`, `Moment`). `between` gives the time from the start of a play to now, as an exact number, also when the tempo changed between the two. `before` compares two moments: a left limit at an edge is before the edge. A look ends when its time at its speed is not before its `measure`. A look is a tree: part 2B.

**The result.** `sources` has one place for each play slot, then one for each grab entry: the tag of a channel is the place, as today. A play that waits is silent. A play that plays offers the words of its look at the time since its start. A kept play offers them at its kept time. Each word is an offer: it carries the number of its field, from the item that brought it. For a look, the target names the field of each place of its row (part 2B). So a swap of the patch sends no word to another field, and a word for a field that is gone is a gap (S6; round 4, B01). The program text does not depend on the fields of the patch.

**Not in the program, with the reason**

| Thing of today | Where it is | Why |
|---|---|---|
| `Rules`, the part `brightness` (Latest or Highest for each dimmer) | the policy of each field in the patch. A change is a swap | D5: who wins is decided only in the Mixer, from the patch |
| `Tick`, `Attach`, `RemoveOutput`, `Handed`, `Sent` | the machine and its outputs | part F: which outputs are due does not enter a frame. Part 2C gives their outcomes to the program for K7 |
| `Fields`, `Grabs`, `Plan` | the item that brings the data | no command of the program brings a thing that comes later |

**Differences to the engine of today.** Each one is for the list of Phase 4.

| # | Difference | Kind |
|---|---|---|
| T1 | A `release` with another generation changes nothing. Today `tick.rs`, `swap`, drops the plan of the slot for each `Release`: the newer play stays `playing` and gives no light | a possible defect of today, reported to the lead. The test has both forms (`STALE=1`) |
| T2 | A frame changes no cell (D4). The end of a play that a frame showed becomes state in the next instant, which settles to `shown` first. So the kept time of a play is the time of that instant, not of the frame. The bytes are equal: a look that ended gives its last values at each later time | none in a frame |
| T3 | The start order stops at 2⁶³ − 1, not at 2⁶⁴ − 1 | the Mixer reads an order of that range (part P). Not reached: one new order each nanosecond lasts 292 years |
| T4 | Removed (round 4, B25). Today a `Start` brings its plan in one queue entry, and the tick has the plan before the frame. The item `start` is the same | no difference |
| T5 | Two changes of the rules in one wake with no command between them. The program of the first change is replaced before use (K5), and it takes no step. So a kept play that only the first rule lets go stays. Today each `Rules` command applies | a difference in a frame. `tests/old_engine_wake.rs` found it with two rule changes in a wake (seed 115, wake 32) and now makes at most one |
| T6 | A place with an index that is not below its count. The ports refuse the look (`look-valid`, part 2B). Today, on a node with a spread, the offset is then more than one pass, and a step waits for a delay that is longer than its part of the item | not in a compiled look: the compiler makes `index % count` (`looks/src/sequence.rs:297`). `tests/round5.rs`, `b10_b14_b15`. The function `tree-row` has a value for such a place too: nothing for a sequence and a wave, no delay for a step. `tests/tree.rs` has both sides as a table (round 5, B14) |
| T7 | An item that is longer than 2⁴⁴ counts (4,096 beats). The ports refuse the look. Today it shows | not in a compiled look: an item has at most 65,535 sixteenths (`api.rs`, `Width`). `b10_b14_b15`. `tree-row` gives nothing while such an item is the item of the phase, and it shows the item as the item before the next one, as today (round 5, B15). The same table |
| T8 | A sequence whose ends do not go up: an item that is not longer than 0. The ports refuse the look. Today the search is a binary search, which has no written result there | not in a compiled look: `Width` is 1 or more. `b10_b14_b15` |
| T9 | A child or a root outside the tree, and a binding that starts after the place behind the last word, are no values of the type: the item is refused with the reason `value`. Today each one shows nothing. A binding can start at the place behind the last word: the binding of a sequence reads no word, and the compiler gives it that place (round 5, B07) | AGENTS.md: refuse the command. `tests/round5.rs`, `b07` |
| T10 | A rising fade from 0, at the left limit of its start, with a span of 1: today 0 − 1 with no sign, an overflow. The program gives 0 | a compiled look has no span of 1 |
| T11 | A fade at a measured tempo. Today the numerator of `interpolate` is `from × (span − count) + to × count + span / 2` in 128 bits with no sign and no check. With 1,000 beats in 3,999,999,999,999 ns, an item of 65,535 sixteenths, place 1 of 101 at 1% and a transition of 100%, it needs 130 bits (round 5, B06). The program gives the exact word | not reached today: no command gives the Clock a measured tempo. `Tempo::new` is used only in tests (`engine-core/src/clock.rs:94-97`: ticket D, #242). With a tapped tempo and with 124 beats a minute the same look needs at most 124 bits (computed for 1,927 and 8,191 places). `tests/round5.rs`, `b06` |
| T12 | A tree that the compiler of today does not make, in each other way: a child that is not before its sequence (so each loop), more than 8 nodes deep, a sequence with no item, a measure that is not the last end, a wave with no period or no swatch, a step with more than 32,767 places, a step as the root of a look that plays once. The ports refuse the look with the reason `guard`. The sampler of today takes each one: a loop ends 8 nodes deep with nothing, and a step that plays once never ends | today the layer above the sampler refuses them: the compiler (`LookCycle`, `WorkLimit`, `InvalidTiming`: `looks/src/sequence.rs:52-64,144-147`) and the front (`engine/src/front.rs:671`). `b09`, `b10_b14_b15` (round 5, B09, B10) |
| T13 | K7, a tap gives light (part K). With an attached output a source can stay after its release, after the end of a play that plays once, and after a `keep` for a play with no word: it lingers until each output had its stay time. Today each one goes at once. With no attached output the program does as today | a change that the lead approved before the run (`contract.md`, Phase 4, stop condition 3; the end of a play: 3 Dec). `tests/linger_law.rs` |

**Evidence.** `tests/old_engine_wake.rs` runs generated wakes on the program and on the engine of today (`engine_core::update`, `engine_core::frame`, `Program::finished`, `Program::sample`, with the steps of `tick.rs` between them): 300 cases of 40 wakes, each with 0 to 4 commands from two input queues, late commands, exact beat times, a patch with bytes and pairs. Two of three looks are generated trees with two targets (part 2B): trees that the ports take, and a field is named only where a row can have a word (round 5, B04, B10). After each wake: the byte and the source tag of 10 channels, and for each play slot its state, the number of its look and the place of its start order among the plays. The commands have `plan` too (round 4). A `Rules` command is a swap to the program with the new rule (B09). **0 differences.** 13 wrong versions of the program: 11 fail. Not found: the borrow in `between` (a difference of one part of a count at a tempo change), and the launch in `tap` (the next instant does the same launch with the same order).

### The rows of `who-wins.md` on the engine program (part 2D)

| Evidence | Number |
|---|---|
| `tests/who_wins_engine.rs`: one test for each row of `who-wins.md`, on the engine program, with each byte written by hand | 15 tests |
| Wrong versions of the Mixer, of the engine program and of the plays that these tests refuse | 22 of 22 |
| The rig | 8 channels, 8 fields: a dimmer with Identify, a shutter, pan in 16 bits, a reverse dimmer, a colour wheel that jumps, two dimmers that follow virtual dimmers, a control channel |

| Row | What the engine program gives |
|---|---|
| "First in breaks an equal instant" | Two plays never have one order: the block `sources` gives each start its own number. The test has one play with two offers for one field: the first stays |
| "One writer per channel" | A program that writes one channel two times is refused at its load. Two fields can read one channel (a shared address, `owner-rules.md`): the rank decides first |

### The parts of an OS2L beat (part 2D)

| Part of the message | In the item | What reads it |
|---|---|---|
| `bpm` | `t`, the tempo. The adapter gives the span of 1 beat: 60 s / `bpm`, as the nearest whole nanosecond | the Clock: the tempo of each heard beat (`tempo-feeds.md`, 5b) |
| `pos` | `pos`: a number of 64 bits with a sign, or nothing | the block `clock`: the first beat of a bar |
| `change` | `change`: true or false | no rule. The Clock finds each change from the tempo and the heard time of a beat. So a sender with a wrong flag gets the same grid |
| `strength` | `strength`: thousandths of one percent, or nothing | no rule. A sound value moves a channel only when a look or a hand sets it (`AGENTS.md`) |

The trace has each part: it has the value of each item as it came.

**The bar.** OS2L: "pos modulo 4 is 0 on 4:4 measure boundaries" (os2l.org, "Messages format").

| Rule | |
|---|---|
| The cell | `clock` has `bar`, 0 to 3. It starts at 0. Beat `b` of the grid is the first of a bar when `b + bar` is a multiple of 4 |
| A beat sets it | The beat has a `pos` `p`, and it puts the grid on its heard time as beat `b` (`align` gives a Clock). Then `bar` is (`p` − `b`) mod 4 |
| A beat keeps it | The beat has no `pos`. Or its feed does not drive the Clock. Or it is behind a beat that the grid reached |
| A start reads it | `when` 2 waits for the first beat that starts a bar, at or after the next beat: `next-at` |
| A look that waits | It keeps its beat ("pressed is pressed"). A new `bar` is for a later start |
| With `bar` 0 | Each number is the number of today: the first beat of a bar is a multiple of 4 |
| The last beat | 2³² is the last beat of the type. A bar that starts after it waits for 2³² |

| Evidence | Number |
|---|---|
| `tests/os2l_beat.rs`: each frame time by hand from 120 beats a minute | 7 tests |
| Wrong versions of `bar-of`, `next-at`, `beat-heard` and of the two handlers | 9 of 9 fail |
| The engine of today | It has no beat of a feed (`tempo-feeds.md` is designed, not built). So these rules have no compare |

One fact that the tests showed. After a heard beat the grid goes one beat at the tempo. Then it goes slower until the next beat comes: with one beat at 850 ms, the grid reached beat 3 at 1,350 ms and did not reach beat 4 before 2,475 ms. So each test sends one beat for each beat of the grid.

### The tree of a look (part 2B)

A look is a tree, at most 8 nodes deep. `tree-row` gives the words of one target at one time, as `Program::sample` of today.

```mermaid
flowchart TB
  L["look<br/>tree, use of the root,<br/>targets"] --> V["visit-8 to visit-1<br/>one function for each depth"]
  V --> E["enter<br/>one node, no child"]
  E -- "a step" --> R1["row<br/>the words of its binding"]
  E -- "a wave" --> R2["row<br/>between two swatches"]
  E -- "a sequence" --> S["the item<br/>of the phase"]
  S -- "before its delay" --> C1["child<br/>the item before it, at the<br/>left limit of its end"]
  S -- "no fade" --> C2["child<br/>the item, at its age"]
  S -- "in its fade" --> B["blend<br/>both children,<br/>then the fade"]
  C1 --> V
  C2 --> V
  B --> V
  R1 --> O["row-offers<br/>each place gets the<br/>field of the target"]
  R2 --> O
```

**The data.**

| Type | Parts | Today |
|---|---|---|
| `tree` | `nodes`, `items`, `root`, `words`: a value or nothing for each place, and `count`: the number of its words | `Program` |
| `node` | `step`. `wave`: the period in beats, the number of swatches. `seq`: the first item, the count of items, the measure in Q32 beats | `Node` |
| `item` | the child, the end in the pass, the use, the transition in percent | `Item` |
| `use` | the speed (Half, Normal, Double), once or a loop, the spread in percent | `Use` |
| `target` | for each node a binding or nothing (index, count, where its words start). `size`: the number of its fields. `fields`: the field of each place, written as an offer | `Sampled`, `Binding`, and the field table of the light |
| `look` | the tree, the use of the root, the targets | a compiled plan |

The words name no field. So many targets can read the same words, as the compiler of today lets them: it keeps equal rows one time (`looks/src/sequence.rs:272`). The target names the field of each place of its row. S6 holds as for a grab: the field number comes with the item, the machine checks it when the item arrives, and a field that is gone makes its place a gap. A place with no field gives no offer.

**The fade bit.** No look has one. `(fades o)` gives the policy of the field of a place, from the patch of the program that runs. So a play, a kept play and a start that waits follow a swap that changes the policy, as today: the sampler of today reads the field table at each sample (`looks/src/compile.rs:310-316`; round 5, B02). A place with no field does not fade.

**The field of a place.** The desk names the field of a place only when a node that the root reaches can give that place a word. Each other place is a gap. So a look does not depend on a field that it never sets: a swap can remove that field, and the look still starts. A look that names a field that is gone is refused with the reason `field` (part F; round 5, B04). `tests/trees/mod.rs`, `used`, is this rule for the tests. The translation of a compiled plan of today into a look is not written: it must have this rule.

**The rules.** Each one is the rule of today, with its function in `2-curves.vm`.

| Step | Rule | Function |
|---|---|---|
| The time | A `local`: a `moment` with a divisor up to 2¹¹². A `moment` is within it. An edge is a count with no part, and a left limit at an edge is before the edge | `local`, `before-count` |
| Speed | Half: half the count. An odd count adds half a divisor to the part, and the part is rounded down, as today: less than 1 / divisor of one count is lost, and a count of 1 with no part gives 0 (round 5, B12). Double: two times the count and the part, with a carry | `at-speed` |
| Spread | The offset of a place: (span / 100) × spread × index / count, exact. Its remainder becomes a part, and the divisor is multiplied by the count. A divisor above 2¹¹² gives nothing | `offset`, `shifted` |
| Phase | The time at the speed, with the spread. Before the measure: that time. Else, once: the left limit of the measure. Else: the remainder after whole passes, and `wrapped`. A left limit after exactly a whole number of passes is the left limit of the measure | `phase` |
| A step | The words from the start of its binding, one for each field of the target | `step-row` |
| A wave | The phase times the number of swatches: the whole spans select two swatches, the rest is the weight. A field that fades, with a word in both: the value between them. Else the first of the two that has a word. A swatch that is not whole inside the words has no word. A left limit selects the same two swatches as the time itself. So a wave that plays once holds its first swatch after its end, on a field that jumps and on a field that fades, as today (round 5, B11) | `wave-row`, `swatch` |
| The item | Its index is the number of items whose end the phase is not before. Its age is the phase after its start | `enter-items`, `item-at` |
| The delay | Only a step with a spread has one: the offset of its place in the width of its item | `step-delay`, `delay-of` |
| Before the delay | The item before it shows, at the left limit of its end. After a wrap that is the last item of the pass. No item before it: nothing | `before-delay`, `previous` |
| The fade | Its span is the part of the item after the delay, times the transition in percent. In the span, a field goes from the value of the item before to the value of the item, when it fades and has a word on both sides. Only the incoming item can claim a field | `fade-weight`, `blend` |
| A value between two | From `from` to `to` at count / span, plus a part of one count. The number of today, with each division rounded down: (from × (span − count) + to × count + span / 2 + f) / span, where f is the way that the part of a count gives. That is the nearest value, a half up, or 1 less when the exact value is less than 3 / (2 × span) above a half, and 5 / (2 × span) at a left limit. A compiled fade has a span of 4,194,304 or more. At a rising tie a left limit rounds down (round 5, B13) | `interpolate`, `muldiv` |
| Depth | 8 nodes, with the step or the wave at the end. No function calls itself (part X), so each depth has its function, and `visit-1` shows no sequence | `visit-1` to `visit-8` |
| The end | A tree that plays once ends when its time is not before the measure of the root. That time is at the speed of the root, with no spread. A step never ends | `tree-finished` |

**What the ports take.** `start` and `plan` have the guard `look-valid`. The machine checks it when the item arrives, and a swap checks it for each start that waits in the store (S2). A refused item changes nothing: the play of a refused `plan` keeps its look. The compiler of today makes no tree that the guard refuses.

**The count of the words.** A row of a wave is whole when it ends at or before `count`. The guard wants a `count` that is not above the room for words, and no word at or after `count`. The room of the program is not in the rule. So a swap to a program with more room changes no frame (L5 found a defect here, part 2D).

| Rule of `look-valid` | Why | The compiler and the front of today |
|---|---|---|
| Each child of a sequence is a node before it | no node is under itself, so no loop | a node is put after its children. `LookCycle` |
| At most 8 nodes deep | `visit-8` | `MAX_DEPTH`, `WorkLimit` |
| A sequence has 1 or more items, all inside `items` | | `InvalidTiming` |
| Each item is longer than 0 and not longer than 2⁴⁴ | the ends go up. The ranges of the arithmetic | `Width`: 1 to 65,535 sixteenths |
| The measure is the last end | a pass ends with its last item | `measure: end` |
| A wave has a period and a swatch | a wave with none shows nothing | a period of 1 to 32 beats, and 1 to 4 swatches: `EmptyPalette` (`looks/src/pattern.rs:37`) |
| The index of a binding is below its count | T6 | `index % count` |
| A step has at most 32,767 places | the compare of a delay stays in 128 bits | at most 8,192 lights in a timed plan |
| The root of a look that plays once is no step | a step never ends | `front.rs:671`: `InvalidTiming` |

`tree-row` has a value for each other tree too: the tests of the function use them (T6, T7).

**128 bits.** Today the sampler works in 128 bits with no sign and with no check. The program has a range for each step, and the check of part E accepts each one. Three forms differ from the text of today, and each gives the same number.

| Where | Today | The program |
|---|---|---|
| The offset of a spread | one product, up to 2¹³¹ for the longest measure | two limbs of 2⁶⁰, exact (`offset`) |
| A value between two | `from × (span − count) + to × count`, one division | `muldiv`: 8 digits of base 4, no product of a word and a span |
| `before` on two times | two products of a part and a divisor | an edge is a count, and a delay is its own record with a divisor up to 32,767 |

A clamp in these functions changes no value for a tree within the limits below: each one has its reason in the text.

**The limits of the data, as types.** Each compiled look of today is a value of these types.

| Thing | Range | The compiler of today |
|---|---|---|
| The count and the index of a binding | 0 to 65,535: 16 bits, as today. A wave has the columns of its layout (`rig/src/patch.rs:915`), and a layout of 32,768 columns is a value (round 5, B01). A step has at most 32,767 places (`look-valid`) | at most 8,192 lights in a timed plan: two samples of 4 or more visits for each light are within 65,536 (`sample_work`, `WORK_LIMIT`) |
| A measure, an end | 0 to 2⁶⁰ Q32 beats | at most 65,536 items of at most 4,096 beats |
| The width of an item | more than 0, and not more than 2⁴⁴ Q32 beats (`look-valid`, T7) | 1 to 65,535 sixteenths (`api.rs`, `Width`) |
| Spread, transition | 0 to 100 | `Percent` |
| Period, swatches | 0 to 255 | one byte each |

**Found in the compare.**

| Finding | |
|---|---|
| No overflow of today on a generated tree | The sampler of today did not panic on a generated tree, with the checks for an overflow on. The breaker gave a case that goes past 128 bits, with a measured tempo: T11. No command of today gives that tempo |
| The rule "a left limit after a whole pass is the end of the pass" changes a value only when the pass does not end at the end of its last item | a left limit at the start of an item is before each delay, also a delay of 0. So the item before it shows, and that is the last item at its end. `tests/tree.rs` has two trees where the two differ |
| Two targets read the same words | the first form of the tree had a field number in each word. The compare of whole wakes found it: 4 of 300 cases differed |

**The cost.** The bound of `tree-row` does not depend on the look. For 6 nodes, 10 items and 3 fields: one node (`enter`) 1,923, `visit-1` 1,947, `visit-2` 7,374, `tree-row` 691,191. The most that one of 24,000 samples used is 159,755. The guard `look-valid` has the bound 2,688 for one target. Open point O5 has what Phase 2 must do with this.

**Evidence.**

| Test | What | Result |
|---|---|---|
| `tests/curves.rs` | `interpolate`, `muldiv`, `at-speed`, `offset`, `shifted`, `delay-of`, `before-delay`, `fade-weight`, each against `Moment` of today, written again in the test. 106,000 generated values, up to the longest measure and the longest item | each value is equal. 12 of 12 wrong versions fail (3 of them at `fa5acd2f`, not run again) |
| `tests/tree.rs` | `tree-row` and `tree-finished` against `Program::sample` and `Program::finished`: 6,000 generated trees at 4 times each. Loops in the tree, spreads, fades, waves of up to 255 swatches, counts of 32,768 and 65,535 on waves and sequences, words after the end, times on each edge and beside it, times from the Clock of today with a change of the tempo. A directed test for two left limits, and one for a wave that plays once (round 5, B11). Two tables: the fields of a target, and T6 and T7 | **0 differences.** 24 of 24 wrong versions fail |
| `tests/round5.rs` | 13 tests, one or more for each corrected break of round 5: the machine with the engine program, and `interpolate` against the exact fraction | each one passes. 14 of 14 wrong versions fail |
| `tests/old_engine_wake.rs` | whole wakes, with generated trees as the looks of the plays: trees that the ports take, with two targets of 3 and 2 fields that read the same words | **0 differences** in 300 cases. 6 of 8 wrong versions of part 2B fail (100 cases each). The two others need a tree 8 nodes deep, and a word in a place with no field. This test has neither: `tests/tree.rs` has both |

**Not in the compare.** A caller of `Program::sample` gives it a `spare` buffer, and with less than 8 rows today cuts where it ends and does not fade. The program has no such buffer: it always fades. Each test gives today 8 rows.

## K. A tap gives light: `Lingering` (part 2C)

K7 of `contract.md` with Q9 = A: no command waits. A release applies in its instant, and the source that was released stays in the one Mixer until each attached output had its stay time, or is excused.

```mermaid
stateDiagram-v2
  [*] --> Owed: press, for each attached output
  Owed --> Owed: a dropped frame
  Owed --> Carried: an accepted frame with the press,<br/>with w(o)
  Carried --> Met: the cutoff took the acceptance<br/>and the frame reached w(o) + stay(o)
  Owed --> Excused: failed frame, nobody listens,<br/>removed, another device, silent
  Carried --> Excused: removed, another device
```

| Thing | Rule | In the text |
|---|---|---|
| The items of the outputs | One port, `output`, with four kinds of value: `attached` (output, stay(o), and the number of the run that starts), `removed`, `silent` (output, run and latest eligible press time after 11 periods without an accepted frame), `outcome`. The adapters send them in the report queue (part F; round 6, B09) | `out-event` |
| An outcome | What the adapter knows of one frame, with nothing left out: the output, the run, the number of the frame, its frame time, `t4`, the `offered` bits and the result as the adapter has it: `accepted` with w(o), `not-called`, `dropped`, `failed` or `nobody-listens`. The number of the frame is the number of the wake that made it: two wakes can have one frame time, and then only the number says which frame it is (round 6, B06). `t4` is the return time for a frame that `take` got, and the decision time for a frame that `take` did not get. For a USB write, the frame box keeps the result until completion and publication. An acceptance can enter the queue at or after max(t4, w(o)). A failure can enter after `take` has returned and the port thread knows the write failed. So two frames of one output with one write time are two different items (round 6, B20). The trace has the item as it came | `report`, `native` |
| A run | From one `attached` of an output to the next. The adapter gives the number. An outcome of another run than the run that the output has now is of another device: it changes no obligation | `current` |
| Art-Net limit (open) | When at least one universe has a listener, the result describes the output, not each universe. It cannot prove that a listener got a tap on another universe. [R7-17](rounds/phase-1-round-7.md#open) retains three options: one result per output, one K7 output per universe, or receipts that identify the universes a source wrote. | No option removes a universe from scope. |
| What K7 reads of an outcome | `accepted` with w(o), `dropped`, `failed`. `nobody-listens` reads as `failed`: no node lists the universe (Art-Net), nothing was sent, and no device got the frame with the press. So the obligation is `Excused` at once and counted, and no source lingers for an output that nobody hears. The item keeps the word `nobody-listens`: for the device it is no failure (`contract.md`, the row of Art-Net) | `heard` |
| A press | The sources with a release: a play that starts to play, a grab `start`, `set-channel`, `set-dimmer`, `blackout` on. The source gets a `duty`: `from`, which is `wake-number`, the number of the wake that takes the press; `pressed`, which is the command instant (or the beat crossing for a scheduled play); and one obligation for each output that is attached at this time | `duty-new` |
| A frame with the press | Its number is `from` or more, and its frame time is `pressed` or more. For a press of a command the first part says it all. For a play that starts on a beat see the table of round 6 | `carries` |
| The evidence for a play | The frame box keeps one bit per play slot. It is true exactly when the slot offered a word in that frame, whether or not that word won. The adapter returns the bits with the result. K7 also checks the run, wake number and press time. No later look or Clock can change the bits. At delivery, growth pads missing bits with false. Compaction cuts bits for slots that no longer exist. The trace retains the original item. | `observe-rows`, `offered`, `play-hears` |
| An outcome and an obligation | For an `Owed` obligation and a frame with the press: `accepted` makes it `Carried` with the time w(o) + stay(o). `failed` makes it `Excused`. `dropped` changes nothing. A frame from before the press does not carry it, also when it has the frame time of the press | `duty-event` |
| Done | For a frame: each obligation is none, or `Carried` with a time at or before the frame time. An obligation that is `Excused` is none: the event that excuses it counts it (round 6, B18) | `duty-done` |
| Closed | Each obligation is none: no report of an output can change the duty or count a tap for it. A `Carried` obligation becomes none when its output **proves the time**: an outcome of the run that the output has now, for a frame at or after the time of the obligation, with a result of a frame that `take` got (`accepted`, `dropped`, `failed`, `nobody-listens`). Nothing is counted then: the output had the tap for its stay time. `not-called` proves nothing. `silent` closes a duty only for the current run and a press at or before the report’s eligible press time. The event stamp stays the time of the first observation. For a press that already existed then, the count checks whether the obligation was open at that stamp. Commands precede reports with the same stamp. | `duty-closed`, `duty-met` |
| A release | `release`, `release-all`, `rules` for a play; `free` and `release-all` for a grab; the three releases of a raw hold; `blackout` off. From this instant the source is released for each command (`keep`, `release`, `offers` do nothing to it). A frame shows it while its duty is not done at the frame time: it **lingers**, and a play offers its fixed tap row. With a duty that is done at the frame time of the wake that takes the release, no frame shows it, as today. The source stays in its cell until its duty is closed, also when no frame shows it: a report with an earlier time can come in a later wake | `let-go`, `hold-go`, `holder`, `shows` |
| The end of a linger | A frame stops showing a released source once its cutoff has taken the evidence and its frame time has reached the device deadline for each carried obligation. A silence report can excuse an obligation at the cutoff that takes it. The 11 periods set the adapter threshold. The delay until the cutoff takes the report has no proven upper bound. The source leaves its cell in the first instant after its duty is closed | `slot-shown`, `grab-shown`, `hold-shown`, `dark`; `sweep`, and the `each` of each block |
| The time of a report | `removed` and `attached` excuse an obligation that is open at the time of the event, which is `sent` of the instant: the stamp of the report. They do not read the frame time of the wake that takes the report. A device that left at 130 ms did not have a tap with the time 151 ms for its stay time, also when the wake of 160 ms takes the report (round 6, B08). A failed frame reads its own frame time, as before | `duty-lost` |
| The end of a play | A play that plays once and goes at its end: its end is as a release. It is released in the first instant in which the Clock is at or after its end. A frame after its end shows it while its duty is not done at the frame time: it lingers, with its tap row (decision of the lead, 3 Dec: a tap of a short look gives light). A play that the rule keeps at its end does not go, so it does not linger | `finish` |
| `keep` for a play with no word | Such a play goes, as today. With an obligation that is not done it lingers | `keep` |
| A new press of the same source | It takes the place: the linger ends at once, and the new press shows | `start`, `grab` `start`, `set-channel`, `set-dimmer`, `blackout` on |
| A play that waits for its beat | It has no duty before it plays. A release before its beat: it goes, and no frame showed it | `let-go` |
| The first edit of an empty play (R8-02) | A word is eligible only if its binding can reach a mapped field from the root. Zero is a word. If the start has no eligible word, its first edit with an eligible word begins its duty. A duty that closes before the first offered row counts no loss. The duty uses the outputs attached at the edit, the number of the edit's wake and the time when the edit took effect. The play keeps its start and order. Its first offered row becomes its tap row. If the play offers no word, the edit adds no linger or missed tap. Later edits keep the duty and tap row. | `edit-play`, `remember` |
| No output is attached | No obligation: each release is at once. So the compare of part T against the engine of today holds with this text | `tests/old_engine_wake.rs` |

| The counts | Two counts of the machine, which each block that has a source with a release adds to (part B, "A count of the program"). `lingers`: one for each source that starts to linger. For a release of a command: the duty is not done at the frame time of the wake that takes the command, so that frame shows the source. For a play that ends, a known deadline after its end counts once. An unanswered output is not proof. Keep the end stamp until an ordered report settles that question. An earlier write whose stay ended by that stamp adds nothing. A report that leaves the obligation owed at or after the end proves a linger. That rule reads no frame time: a frame changes no cell (D4), so no cell knows which frame was the first after the end. So the count has a play that ends before its tap had its stay time, also when no frame is between its end and that time (round 6, B10). `excused`, for each output: one for each obligation that becomes `Excused` while the press needs it, which is `Owed`, or `Carried` and not `Met`. That is a tap that the output did not get. A new press that takes the place of a linger is not counted. No cell has a count, so no swap loses one and no count refuses a swap (round 6, B17) | `duty-lost`, `plays-began`, `plays-ended`, `lingers-at-end`, the statements `(count lingers ...)` and `(count (excused o) ...)` |

**Evidence.**

| Test | Shows |
|---|---|
| `tests/linger.rs` | 25 wakes in one table, each with the frame bytes worked by hand: no output, a tap, a dropped frame, `Carried`, 1 ms before the time, `Met`, a failed frame, a removed output, a frame from before the press, `silent`, a new press, Blackout on, off, on in one wake, a Blackout hold that lingers, a play that ends and lingers. The counts at the end are worked by hand: 9 lingers, 3 excused obligations |
| `tests/linger_law.rs` | L3 on generated inputs: 300 runs of 60 wakes. A model outside the program reads the items and no cell. It keeps the obligations of each press as K7 writes them, until a new press of the same source: it has no rule for when a press can be forgotten. It states each frame. In one wake of two each item has its own stamp, between the frame time of the wake before and the frame time of its wake. 18,000 frames are equal byte by byte and tag by tag, with 6,573 sources in a frame after their release. The two counts are equal: 3,115 lingers, 6,135 excused obligations. 62 of these obligations are lost by the stamp of the report only: the frame time of the wake is at or after the time of the obligation. 502 of the lingers are plays that reached their end |
| Wrong versions of the rules | The rules of B08 and B10: 13 of 13 fail in `tests/linger.rs`, `tests/linger_law.rs` or `tests/round6.rs`: 9 in `3-plays.vm`, 4 in `4-engine.vm`. The 28 wrong versions from before round 6 did not run again: most of them change a line that is different now |
| Example 6 | the table of `tests/linger.rs` as a scenario of this page, to the wake at 850 ms |

| Limit | |
|---|---|
| A new press of a source that was released | It takes the place of the source, and of each obligation that is not closed: a report that comes later counts no tap for the old press |
| A source that waits for the proof of the time | It is in its cell, and no frame shows it. A swap that makes its place go is refused for room until the output gives the result of a frame at or after the time, or reports silence or removal. After 11 periods without an acceptance, the adapter reports silence. The cell is free after the report runs and the next sweep |
| The order of the results | The proof of the time reads this: an output gives the results of the frames that `take` got in the order of the frames. That is a rule for each adapter, new in round 6 (confirmed by the lead, 3 Dec: each adapter test must prove the order). Each run ends after its taken frames have reported. A new run starts only after the end report enters the queue. A frame result keeps its stamp and t4. A cutoff can only take it after final production and publication |
| The generated inputs | Each time is a whole millisecond. The stamps of one wake are in the order of the queue: no item is late. A play starts at once: no play waits for a beat. The tempo is the default tempo. No swap is in a run |

### What round 6 changed in part K

| Rule | | Break |
|---|---|---|
| A Blackout hold that lingers is released | The handler of `identify` reads `held-dark`: the latch, or a connection that did not release its hold. The Mixer reads `dark`: that, or a hold that lingers | B04 |
| The press of a play that starts on a beat | `pressed` is the time of the crossing, and not the frame time of the next instant. A frame with no entry shows the play and changes no cell: its outcome counts. So for a play that the `each` of an instant starts, `from` is the number of the wake that took its `start`: each frame from that wake, with a frame time at or after the crossing, showed the play. A play that a command of this instant starts is new in this wake, and `from` is `wake-number`: a `start` whose beat is reached, and a `tap`, `feeds`, `lock` or `beat` that moves the grid. No frame before this wake showed it, also when the crossing is before this wake (`tests/os2l_beat.rs`). A play that starts late for its beat has `wake`, as before | B05, B06 |
| A frame with the press that fails | It excuses an obligation that is `Carried` and not met at the time of that frame, and the count has it. A frame that fails after the obligation is met changes nothing | B07 |
| A group of grab changes | Each change of the group counts its own linger, as the same changes do as items | B11 |
| An obligation that is `Excused` | Its place in the duty is none after its event, and the event counts it. No rule reads it after that. So a removed output keeps no part of a duty, and a swap to fewer outputs has room for a hold that is live. A `Carried` obligation of an attached output stays: a later frame that fails can excuse it | B18 |
| What a linger of a play shows | Use the row of the press if it has a word. Otherwise keep the first row of a frame that offered a word. Release or natural end without either row owes nothing. Once released, the play offers that row without sampling its look again. A patch translates its field numbers as in S6. When no word remains the play goes. | Round 7 replaces B01 and B02 for this case. |
| A press of a saved look | The look number and rank identify the source. A generation identifies one start for release or edit. A press replaces the active or lingering generation of the same source in any slot. Turn order decides, not generation number. The VM refuses a `start` into a slot belonging to a different source with `slot`, including while that source is active. | R7-15, R8-03 |
| The desk publishes starts | It claims each slot before publication. Press growth adds only the play slots that the admitted starts need. The desk prepares `keep` for other cells and empty new slots. No user conversion runs as press growth. It prefers an available slot for the same source and then a free slot. A pending start owns its claim until its turn succeeds or is refused. On admission to the store, a future bundle keeps all its claims until its tag. If any claim fails, the bundle keeps none. Starts of the same source share a slot, not a ticket. The desk retargets each paired control after resolving its pattern. Compaction cannot remove a claimed place or invalidate its payload. An ordinary patch can still remove a field. At the show’s play limit, the desk gives `show-play-limit` to the delay report. | R7-16, R8-04/05 |
| A press needs more room | The desk prepares one growth request for the cutoff that takes the presses or admits their future bundles. The desk publishes the growth and those entries together. Growth runs before those entries. If one ordinary swap has an earlier or equal turn, the desk prepares both growth alternatives. If growth must run before that edit, it uses the installed base. A stale edit then refuses with `from`. Execution order does not change either publication receipt. The shrink and the growth each use one queue place. The shrink’s receipt, token, decision at its turn and installed text select one map. The execution bound uses the larger bound, and the desk keeps space for both prepared maps. This exception is for press growth. | R8-06 |
| The reports of the outputs | The shared queue has 64 places. Each adapter reserves space before opening a run or taking a frame. Each cutoff takes at most 64 reports. See [output report admission](#output-report-admission) | B09, R8-07/08 |
| The times of example 6 | An adapter gives `silent` after 11 periods of its output. The example does not count periods: its `silent` item is an input | B21 |
| The frame of an outcome | An outcome names its frame by the run of the output and the number of the wake. Before, it had the frame time only: with two wakes of one frame time, the outcome of the first, dark frame ended the linger of a tap in the second. New name of the instant: `wake-number` (part B). The duty keeps `from` | B06 |
| What an outcome keeps | The run, the number, the frame time, `t4` and the result of the adapter, with `nobody-listens`. K7 reads a smaller event (`heard`) | B20 |
| The counts of K7 | They are counts of the machine. Before, each of the three blocks had the cells `lingers` and `excused`, and a count for an output that was gone refused a swap to fewer outputs. New statement: `count` (part B). The engine has one count `lingers` and one count `excused` for each output, and no more a number for each block | B17 |
| A released source and its cell | A source that is released stays in its cell until its duty is closed, and the result hides it when its duty is done at the frame time. Before, the `each` statements and the release ended a source at the frame time of the wake: a `removed` report with an earlier stamp came after that, and the tap was not counted. An output that goes is settled at the stamp of its report | B08 |
| The linger of a play that ends | The count reads the end time of the play and the times of its obligations, not the frame times. Before, a play that ended between two instants, and whose duty was done at the second one, was in a frame after its end and was not counted | B10 |
| A swap that removes a field and makes a size smaller | The machine refuses it when a play has a word in a place that goes. The desk does not send such a swap: R8 of part S | B15 |

No break of the round is open. The lead confirmed each decision of the round on 3 Dec. The page of the round: [rounds/phase-1-round-6.md](rounds/phase-1-round-6.md).

## Part 2E: the decisions of round 3 in the machine

The lead chose option A for each one (3 Dec). Each row is built in the reference, with scenarios in `tests/part_2e.rs`.

| Break of round 3 | Rule | Where | Test |
|---|---|---|---|
| B08 | A message of a bundle can state its release. A message that is equal to an owed release is that release. A refusal on arrival changes no owed release. At the tag, D150 applies | part F, "A hold and a release in a bundle" | 9 tests `b08_...` |
| B16 | Each entry has `t1` and the tag as it was written. The machine copies both to each record and reads neither | part F, "What the adapter tells" | `b16_...`: the tags 43 and 44 are both 11 ns, and the trace has 43 and 44 |
| B18 | The count of a wake has each refusal and each record, and the bound of a wake has a term for each place, also when its entry is refused | part C, "Bound of a wake" | `b18_...`: an empty wake counts 54, and a wake of 256 items that no port takes counts 822. With D150 the bound is 15,498. Each number is worked by hand in the test |
| B21 | The program queue has 2 places. A publish call that finds both taken is refused at the call, with no receipt | part F, the table of the queues | `b21_...`: 3 swaps before one cutoff; the third call is refused; the frame is whole from the second program |

13 of 13 wrong versions of the machine fail in `tests/part_2e.rs`.

| Changed from the sentence of round 3 | Why |
|---|---|
| A release in a scheduled bundle is taken when the bundle runs, and not when the bundle is accepted | Only at the tag is it known which releases the engine still owes. Under D150 those releases run even on refusal |
| New rule for each adapter: the release of a hold in a scheduled bundle is sent not before the tag of that bundle | The hold runs at the tag. A release that comes before it is no owed release, and the hold would stay with no release |

| Not checked | |
|---|---|
| B08 | A release with a pattern in a bundle. A hold in a bundle inside a bundle. Two equal holds in one bundle: each has its own release |
| B16 | No adapter is built: no test has a `t1` from a real clock. A swap has no `t1` in the scenarios |
| B18 | The largest wake was not run: no test has 330 places with the largest message for each. The count of the Mixer is not in the bound (Phase 2). |
| B21 | One sender. No test has two senders that call at the same time: the call is off the tick, and its order is the order in which the swaps were prepared (K5) |

## Open points

| # | Point |
|---|---|
| O1 | **Closed** (the lead, 3 Dec): at equal times the command goes before the beat, as `docs/design/tempo-feeds.md`, 5c and the owner rule "A press goes first". `contract.md`, N5 has the new order, and step 4 of part F uses the place of the queue. The engine of today has one queue and no beat on the tick, so no byte of Phase 4 depends on this |
| O2 | The count of `keep` is the size of the cell (S5). At 1,024 universes that can be more than a wake has. Phase 2 must give a design in which a kept cell stays in its place |
| O3 | A function has one type for each parameter. A function for two ranges is written twice. If part 2 shows that this is a burden, the answer is a type parameter, not a wider integer |
| O4 | **Closed** (the lead, 3 Dec): `wake`. Owner rule of 22 Nov: a late beat press starts when the engine sees it. So a play that starts "now" starts at the frame time of the wake that takes its command, as the engine of today (`engine-core/src/lib.rs`, `Start`; `playback.rs`, `start`). A press picks its beat from its own time, `sent` (`1-time.vm`, `next`; `clock.rs:575-582`). The settled Clock says if that beat is reached, and a play whose beat is reached starts at `wake` (round 4, B23: the sentence before said `at`, and that was wrong). L2 has this as its one exception. `sent` stays a name of the language: the trace needs it, and a program that must not depend on the wake times reads it |
| O5 | The bound of a tree is 2⁷ times the bound of one node, for each target, and one node has a loop over each item of the tree. The bound is a fact of the sizes, not of the look. Today the compiler counts the visits of the plan itself, lights times visits for each light, and refuses a plan whose two samples of one wake are above 65,536 (`looks/src/compile.rs`, `sample_work`, `WORK_LIMIT`). With the sizes of a real show (16,384 targets, 65,536 items) the unit budget of K2 can refuse a program whose looks are all small. Phase 2 must give: a depth as a size (the desk writes `tree-row` with `visit-k` for the deepest saved look), a search for the item in place of the loop, and a bound for each look that the desk checks when it compiles (as `WORK_LIMIT` today) |

**Round 7, machine rules.** The index of a count must fit in an unsigned 64-bit number over its whole type range. For a held item or an owed release, the machine checks each discarded array element against the zero of its old type, then pads new places with the zero of their new type. Each port record keeps the original message value, before padding, field translation or a swap. This also applies to each match of a pattern. The encoder omits unused items of a look.
