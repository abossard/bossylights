# Phase 1 working notes (#519)

Written 3 Dec while round 3 of phase 0 ran. **3 Dec, later:** part 1 of `semantics.md` is written (language, machine, swap). It replaces D1 to D11 and the laws below: where the two differ, `semantics.md` is right (the Mixer is a part of the machine, K7 is in the blocks, the text form is lists). Parts 2, 5, 6 and 8 of these notes are still the material for part 2 of `semantics.md`. Delete this file when part 2 has its content.

## 1. What `semantics.md` must give (contract, stop conditions of Phase 1)

| # | Needs | Planned part |
|---|---|---|
| 1 | one rule each: value and types, program, frame N as a function, what the language cannot express, swap | parts V, P, F, X, S below |
| 2 | the interpreter runs each example of the page | `reference/`, one test per example, bytes from the page |
| 3 | the laws as properties | part L below |
| 4 | the engine of today is a program; each row of `who-wins.md` with bytes; a curve, a pair, a modifier, a start on a beat | `reference/src/today/` |
| 5 | one breaker round with no break | |

## 2. Facts of the engine of today that the semantics must reproduce

Read on `wip/519` (= main at `84244452` for `crates/`).

| Fact | Where |
|---|---|
| State: frame, blackout, blackout_hold {latched, holders}, master, outputs, now, beat, plays[32], rules {brightness, other_end}, order, launches, clock | `engine-core/src/lib.rs:88-135` |
| Beside the state: raw levels, raw hold sets, grabs[992] | `lib.rs:690-700`, `mix.rs:61-64, 132` |
| `update(state, command)` is the only place where the state changes | `lib.rs:690-880` |
| One wake: `Tick{now}`; for each taken command `settle(sent.at)` then apply; `settle(now)`; frame; serve each due output | `engine/src/tick.rs:403-494` |
| `settle`: clock to `max(at, t)`; a new instant keeps 32 start orders for its launches before its commands; launches; then each Once play that reached its end: Manual ends, Show and Autopilot under Stay are kept with the frozen elapsed time | `lib.rs:836-853`, `tick.rs:545-562`, `playback.rs:152-170` |
| A start "now" begins at the frame time of the wake that applies it, not at the stamp. A start on a beat begins at the crossing of that beat | `playback.rs:186-224` |
| After a tempo change, a play that was started at once in this frame begins again at the frame time | `playback.rs:226-237`, `lib.rs:869-874` |
| Mixer: rank; then with `highest` the greater distance from `dark`; then the later start order. A byte offer takes the high byte of the word | `mix.rs:219-287` |
| After the winner: raw hold replaces the byte and the tag; then each follower: Blackout on and follows it: `dark`. Else `dark + (v - dark) x product / 255^n`, rounded half away from `dark`. A jump channel moves only when the product is 0 | `channel.rs:196-232, 366-437` |
| Sampler: exact time as `count/scale + part/divisor` and a flag "left limit". Sequence items are `[start, end)`. The outgoing item is sampled at the left limit of its end. Blend only where the field fades and both sides have a word. Nearest, with written tie rules | `evaluate.rs:160-480` |
| Wave of today: exact phase, `spread x index / count` added to the time | `evaluate.rs:262-284`, `wave.rs:16-45` |
| Effects (designed, crate `effects`): phase floored to Q32 once per play. Sparkle is a hash of (seed, cell, slot): no state. Sine from a table of 257 entries | `docs/design/effects.md` part 3 |
| Clock: Feed, OneTap, Tapped; bounce 200 ms; lapse 2 s; tempo exact as beats in a span of ns; count in Q32 with an exact part; pace Free, Heard, Slowing, Stopped; a heard beat moves the grid by at most half a beat and never back | `clock.rs:1-41`, `tempo-feeds.md` 4a, 5b |
| Designed, not built: virtual dimmers (slots 2 to 7, the level is the value of a control channel, mixed in the same pass), Identify (after Master, before Blackout), flat curves (#258), 1,024 universes (#255) | `who-wins.md`, `channel-model.md` |

Consequence: every number in the engine is an integer with a written rounding. No float reaches a byte. The language needs exact integers, floor division, and a time value with a left limit.

## 3. Proposed decisions for Phase 1 (each one is a target for the breakers)

| # | Decision | Options | Recommended | Why |
|---|---|---|---|---|
| D1 | Computation model | A: synchronous dataflow as in Lustre: one step function for each wake, a loop needs a delay. B: FRP with continuous behaviours and events. C: token dataflow with rates (Lee and Messerschmitt) | **A**, with the one idea of B that the theory already has: a source is a pure function of the frame time | A gives bounded memory and time by construction. B in its general form has no bound (the reason for Real-Time FRP, Wan, Taha, Hudak 2001: to read). C solves many rates inside the graph: we have one rate inside (the wake); the rate of an output is outside the program |
| D2 | What a block is | A: each block is a definition in a small kernel language; the VM may run a native form of a block when differential tests show equal outputs. B: blocks are native Rust only; the language is the wiring | **A** | K2 and M2 need the cost of each block as a count for all inputs. With a kernel the count comes from the structure. A new effect is then data, loaded live |
| D3 | Numbers | A: one numeric type, the integer with a range in its type (`Int[lo..hi]`); a divisor type has no 0; a narrower range needs `clamp`, `wrap` or a checked branch. B: fixed widths with wrapping. C: floats | **A** | no overflow and no panic by type. A program whose ranges do not fit the widest machine integer is refused at load. Floats cannot give equal bytes on two machines |
| D4 | Time inside a source | exact rational beat time as a pair of integers, plus a side: At or Left (the left limit). Order: Left(t) < At(t). A source is right-continuous with left limits | | it is what `evaluate.rs` does with `Moment.left`. It makes the last sample of a Once look and the "from" side of a crossfade one rule |
| D5 | One wake | `wake : (Sched, Program, S, In_N) -> (Sched', Program', S', Frame_N, Report_N)`. `In_N` = frame time, the items taken at the cutoff of each queue, the outcomes of the outputs since N-1, the due outputs. The items are applied one by one, in one written order, each after the clock settles to its effective time; then settle to the frame time; then the frame | | it is `tick.rs:403-494`. The frame is a pure function of the state and the frame time |
| D6 | K7, a tap gives light, in exact form | A: the release waits in a store and applies later (K7 as written). B: the release applies in its frame as a change to a written state `Lingering` of its source; a lingering source still offers; it ends when the stay condition of each attached output holds | **B** | A changes the order of commands. Example: Blackout on, off, on before one cutoff: with A the held "off" applies last and the stage is lit though the last command said dark. With B no command waits (R1 has one exception less) and each row is in a state table |
| D7 | Swap | a swap is an item in the command order. It brings the new program and a map for each state cell: keep (same identity and type), convert (a kernel function, its cost in the bound), or start value. More than one swap before one cutoff: the state is the result of each map in turn, no frame between; the last program makes the frame | | K5 and its two laws. A type change of a kept cell without a convert function: the swap is refused when it is prepared, never at the cutoff |
| D8 | What the language cannot express | recursion (the call graph is a DAG); a loop without a constant bound; a size that is not known at load; a read of a clock, a file, a device; a loop in the graph without a delay; a value outside its range; division by 0; a source that reads the output of the Mixer (theory: "a source reading another source: not possible"), but for the control channels of virtual dimmers, which the Mixer reads in a fixed second step | | the "always ends, no recursion, known size" of #519 |
| D9 | Reference interpreter | Rust package in `docs/design/vm/reference/`, own `[workspace]`, no product crate depends on it. Slow and plain: big integers where needed, maps, no unsafe. Written from the design pages, not from `engine-core` | | Q2, answer A |
| D10 | Evidence in Phase 1 against the old engine | A: none until Phase 4. B: the tests of the reference call `engine_core::update` and `engine_core::frame` (pure, `no_std`) as a dev-dependency and compare bytes for generated command lists | **B**, if the lead agrees | #519: "identical bytes against the old engine" is evidence, agreement of models is not. It finds a wrong reading of the old engine three phases earlier. It does not change product code |
| D11 | Chance (Sparkle) | no random source in the language. A hash of (seed, cell, slot) is a pure function | | law "the same inputs give the same frame" |

## 4. Laws (stop condition 3), with the exact form to test

| # | Law | Exact form | Risk |
|---|---|---|---|
| L1 | Same inputs, same frame | `wake` is a function: two runs of one input list give equal frames, reports and states | none, by construction: no clock, no chance |
| L2 | A frame does not depend on the rate of an output | (a) all outputs served in one wake get parts of one frame. (b) an added wake with no items at time t changes no later frame, when no later item has an effective time before t. Exception: the length of `Lingering` (K7) | (b) is false without the condition: a command with a stamp before a beat crossing that is taken after a wake past that crossing gets a start order after the launch. The old engine does the same (`lib.rs:836-853`) |
| L3 | Each press stays for the stay time of each attached output | for each source that got press and release: there is a served frame of each attached output o that carries it, with handoff h, and no served frame of o without it is due before h + stay(o) | needs the outcomes of the outputs as inputs of the wake |
| L4 | Swap obeys K5 | frame N-1 whole from the old program, frame N whole from the newest program before the cutoff | |
| L5 | A swap keeps each play, hold, Blackout, Master and the Clock | for a swap whose map keeps these cells: their values are equal before and after | an edit that must end a hold (unpatch) does it with ordinary commands in the same whole group |
| L6 | A refused swap leaves the state as it was | refusal happens when the swap is prepared; the tick never sees it | |
| L7 | Replaced before use | swap to B then to C before one cutoff = swap to B, then to C, with no step between | the map of C is written against B: the tick needs the composed map with bounded cost: Phase 2 |
| L8 | Two swaps in two wakes | equal to the interpreter that runs them in turn | |
| L9 | Each program ends within its cost bound | the interpreter counts operations; count <= `cost(program)` for all generated inputs | |
| L10 | Memory after the load is constant | the state value has one fixed shape per program: the type of each cell | |
| L11 | The order of offers does not matter | the Mixer takes the greatest offer under one total order (rank, brightness when `highest`, start order); two sounding sources never have one start order | to show: start orders are unique (`playback.rs:152-170`) |

## 5. Open points

| # | Point | For |
|---|---|---|
| O1 | Items of more than one queue in one wake: the order when two effective times are equal. N5 says "the order of arrival", and that is not defined across two queues. Proposal: effective time, then the rank of the queue (beats, then commands: `tempo-feeds.md` 5c says "on a tie the command first": to match), then the place in the queue | round 3 may touch N5 and N7 |
| O2 | Which commands are a press and its release for K7: play (Start; Stop, EndFlash, ReleaseHold), raw channel (Set; Release), Blackout hold of a connection (on; off), grab (Start; Free: a Keep changes no light). A second press that replaces the first before the cutoff is "a newer value", not a tap | D6 |
| O3 | `pos` and `change` of an OS2L beat for a start on a bar (round 2, B14, moved here) | Clock rules |
| O4 | D10: may the reference use `engine-core` as a dev-dependency in Phase 1 | the lead |
| O5 | D2: blocks defined in a kernel language (A) or native only (B) | the breakers; the owner if they do not settle it |

## 6. Sources still to read in their own text

| Work | For |
|---|---|
| Wan, Taha, Hudak, "Real-Time FRP", ICFP 2001; "Event-Driven FRP", PADL 2002 | D1: what bound FRP needs. **Not read yet:** 3 Dec, the ACM page, two Yale links, the Rice link and CiteSeerX gave 403 or 404. The sentence in D1 about FRP is from memory until one of them is read |
| Elliott and Hudak, "Functional Reactive Animation", ICFP 1997 | D1: behaviours and events |
| Caspi, Pouzet: clocks of synchronous dataflow; Halbwachs 1991 (already in `sources.md`) | D1, D8: the delay rule |
| Erlang `code_change`, scsynth `/d_recv` and node replace (in `sources.md`) | D7 |

## 7. What exists already (3 Dec, not committed)

| File | Is | Result |
|---|---|---|
| `reference/Cargo.toml` | the package, its own workspace, no dependency. Dev-dependency: `engine-core`, by path, as the oracle (D10: the lead must agree before a commit) | builds in 11 s |
| `reference/src/mix.rs` | the Mixer and the pass after the winner, written from `who-wins.md`, `theory.md` and `channel-model.md`. Virtual dimmers are in the formula | |
| `reference/tests/who_wins.rs` | 18 rows of `who-wins.md` with bytes worked by hand, each run in both orders of the sources. One test for "one rounding" with Master and a virtual dimmer (the byte 1 tells one rounding from two) | pass |
| `reference/tests/old_engine_mix.rs` | 20,000 generated cases (patch, up to 6 plays and grabs, raw holds, Master, Blackout) against `engine_core::update` and `engine_core::frame`: byte and source tag of each channel | 0 differences. Three wrong versions of the reference (rounding down, `highest` ignored, raw hold after the modifiers) give 12,248, 20,235 and 7,487 differences |

Run: `cd docs/design/vm/reference && nice -n 15 env CARGO_BUILD_JOBS=4 CARGO_TARGET_DIR=/tmp/519-reference-target cargo test`. `Cargo.lock` is made by the first run.

Not in the compare: virtual dimmers and Identify (the old engine has none), a source that offers a channel that nobody patched (the old engine does not reset such a channel; a plan never names one).

## 8. Next steps of Phase 1, in order

1. `semantics.md`: parts V (values), P (program), F (frame N), X (cannot express), S (swap), L (laws), with D1 to D11 as decisions and their sources.
2. `reference/src/`: `time.rs` (exact beat time with a left limit), `curve.rs` (step, sequence, wave of today, from `looks.md` and `channel-model.md`), `clock.rs` (from `tempo-feeds.md` 4a, 5b), `plays.rs` (the play table with `Lingering`), `wake.rs` (D5), `swap.rs` (D7), then the kernel language (D2, D3) and the blocks above written in it.
3. For each module one compare test against `engine-core` (D10), as for the Mixer.
4. The laws L1 to L11 as tests with generated inputs.

## 9. Part 2B, the tree of a look: the design, not built (3 Dec, session 5)

Read `engine-core/src/evaluate.rs:12-480` and `wave.rs:15-46` for this.

**Built (3 Dec, session 7), step 1.** The file order of the first row. `2-curves.vm` has the `moment` part of the old `2-plays.vm`, and `muldiv` and `interpolate` as the two rows below say. `interpolate` takes the weight as plain numbers (count, part, divisor, left), so it does not need the type `local` yet. `tests/curves.rs`: 20,000 generated fades with spans and divisors up to 2¹¹⁰ are equal to the formula of today (`evaluate.rs:447-459`, written again in the test, in 128 bits with no sign). 3 of 3 wrong versions fail. `muldiv` is exact on 20,000 cases up to `weight-most`. One input is not in the compare: a rising fade from 0 at the left limit of its start with a span of 1. There the formula of today computes 0 − 1 with no sign: an overflow. A compiled plan has no span of 1, so this is no claim against the engine of today. The program gives 0.

**Built (3 Dec, session 8), step 2 of the list: the time of the tree.** `2-curves.vm` has `local`, `before-count`, `at-speed` on a `local`, `offset` (two limbs), `shifted`, the `delay` record with `delay-of` and `before-delay`, and `fade-weight`. `moment-at` and `before` on two moments are gone: an edge is a count. The look of part 2A has a measure of 0 to 2⁶⁰. `tests/curves.rs` has `Moment` of today word for word, and 5 new tests: 6,000 speeds, 20,000 shifts (with a divisor of exactly 2¹¹² and a part equal to the new divisor), 20,000 delays with `before` and `fade_weight`, and 20,000 offsets up to the longest measure, where the product of today is above 128 bits. Each value is equal. 9 of 9 wrong versions fail. `shifted` and `delay-of` take the index and the count as plain numbers, not a binding.

**Built (3 Dec, session 8), steps 2 and 3 of the list: the tree and its compare.** `2-curves.vm` has the types `use`, `node`, `item`, `binding`, `tree`, `target`, `row` and `child`, and the functions `step-row`, `swatch`, `wave-row`, `blend`, `phase`, `item-at`, `step-delay`, `previous`, `enter-items`, `enter`, `visit-1` to `visit-8`, `tree-row` and `tree-finished`. `enter` gives `gaps`, `row`, `child` (one row to show) or `blend` (two children and the fade). The program text has five new sizes (`src/today.rs`, `Tree`). `tests/tree.rs` calls `tree-row` and `tree-finished` with no machine: 6,000 generated trees at 4 times each, against `Program::sample` and `Program::finished`. **0 differences.** The engine of today did not panic: no overflow in these trees. A directed test has the two left limits that the generated trees reach too seldom. 23 of 23 wrong versions fail. The bound of `tree-row` for 6 nodes, 10 items and 3 fields is 700,110; the most that a case used is 157,045. The compare did not need the read by reference.

| Found in step 3 | |
|---|---|
| The rule of today "a left limit at a wrap is the end of the pass" (`evaluate.rs`, `phase`, the last `if`) changes a value only when the pass does not end at the end of its last item | a left limit at the start of an item is before each delay, also a delay of 0, so the item before it shows. On a pass that the compiler makes, the two forms are equal |
| A caller of today that gives a `spare` shorter than 8 rows gets a cut and no fade | the program has no `spare`: it always fades. Not a row of the differences: `tick.rs` gives 8 rows |
| `[profile.dev] opt-level = 2` in the reference | the interpreter is 10 times faster, and the overflow checks stay on |

**Built (3 Dec, session 8), step 4 of the list: the tree is the look of a play.** `3-plays.vm`: a look is the tree, the use of its root and its targets. `look-words` gives one row of offers for each target. `src/today.rs`: `fields` is `tree-targets` × `tree-size`, and `plain_look` makes the look of part 2A as a tree. `tests/old_engine_wake.rs`: two of three looks are generated trees (`tests/trees/mod.rs`, shared with `tests/tree.rs`), with two targets of 3 and 2 fields that read the same words. 300 cases of 40 wakes: **0 differences.** 10 of 11 wrong versions fail there; the last one cannot occur in that test, and `tests/tree.rs` has it.

| Decided in step 4 | Why |
|---|---|
| The words of a tree are plain values (`opt-word`). The target names the field of each of its places (`fields`, written as offers). This replaces "the words of a look carry their field" of the table above | the compiler of today keeps equal rows of words one time, and many lights read them (`looks/src/sequence.rs:272`). A word with a field number is a word of one light: the desk would copy each row for each light. The first run of the wake compare showed it: 4 of 300 cases differed, because a wave of one target read the rows of the other. S6 holds as before: the field number is in the item, and a field that is gone makes the place a gap |
| The reference reads a part of a named value or of a cell with no copy of the whole, a call shares the value of a name, and a name keeps its size (`kernel.rs`, `route`, `part`, `Named`) | the tree compare is 6 times faster. The sum of the counts of 24,000 samples (26,705,425) and the peak (3,426) are the same before and after |

**Not built:** part 2B in `semantics.md`.

| Decision | Why |
|---|---|
| File order: `1-time.vm`, `2-curves.vm` (the `moment` part of `2-plays.vm` moves here, then the tree), `3-plays.vm`, `4-engine.vm` | the tree needs `moment`, and a play needs `look`. A part names only what is written before it |
| One time type for the tree: `local` = `moment` with `count` to `count-max + wtop + 1`, `part` to 2¹¹² − 1, `divisor` to 2¹¹². A `moment` is within it, so the root time and a kept time pass | `shifted` of today refuses a divisor above 2¹¹² (`evaluate.rs:270`). The same cap gives the same gaps |
| An edge is a plain count, not a moment: `before-count(m, edge)` = `count < edge`, or `left` and `count = edge` and `part = 0` | each `before` of today has an edge with divisor 1, but for the delay |
| The delay is its own record: `count`, `part` 0 to 32,766, `divisor` 1 to 32,767. `before-delay` multiplies a part of 2¹¹² by 32,767: under 2¹²⁷ | this is the answer to O3 of the hand-over: no three moment types |
| Limits of the data, as types: a binding count and index 0 to 32,767 (`ordered-most`); a measure and an end 0 to 2⁶⁰; an item 0 to 2⁴⁴ counts; spread and transition 0 to 100; period and swatches 0 to 255 | the compiler of today makes `index % count` (`looks/src/sequence.rs:297`), at most 16,384 targets in a timed plan (`sample_work`, `WORK_LIMIT` 65,536), an item of at most 65,535 sixteenths (`api.rs:81`, `Width`) and at most 65,536 items. So each compiled plan is a value of these types |
| A binding with `index >= count > 0`: `shifted` gives nothing (gaps in `phase`, no delay in a delay). An item longer than 2⁴⁴ counts: gaps | the compiler makes neither. Each is a row for the list of differences |
| The offset `(span / 100) × spread × index / lights` in two limbs of 2⁶⁰: `a = a1 × 2⁶⁰ + a0`; `x1 = a1 × index`; `q1 = x1 div lights`; `x0 = (x1 mod lights) × 2⁶⁰ + a0 × index`; `q = q1 × 2⁶⁰ + x0 div lights`, `r = x0 mod lights`. `q1` has a clamp to `scale-max` that does nothing when `index < lights` | the product is up to 2¹³¹: more than 128 bits |
| `interpolate` without the product `word × span`: `(Q, R) = muldiv(delta, count, span)`, `(F, G) = muldiv(delta, part, divisor)`, `h = span div 2`. Rising: `from + Q + (R + h + F − lf) div span`, `lf` = 1 when `left` and `G = 0`. Falling or equal: `from − Q + (h − R − F − (G != 0)) div span`. Clamp to 0 to 65,535 | equal to `evaluate.rs:447-459` by algebra where today does not overflow |
| `muldiv(d, a, b)` for `d` to 65,535 and `a < b`: 8 digits of base 4 from the top (`(at (arr 16384 4096 1024 256 64 16 4 1) i)`), `x = 4r + digit × a`, `q = 4q + x div b`, `r = x mod b`. Needs `7 × b < 2¹²⁷`: `weight-most` = 2⁴⁴ × `scale-max` × 32,767 × 100 = 5.9 × 10³⁶ fits | the fade span of today is `remaining × divisor of the delay × 100` |
| `fade-weight` in one form: `k` = 1, or the divisor of the delay when it has a part. `times(1)` changes nothing | `evaluate.rs:226-249` |
| The item index is the number of items of the sequence whose end the phase is not before (a `for` over `tree-items`) | equal to `partition_point` when the ends go up, as the compiler makes them. Phase 2 can give a search |
| A target has one optional binding for each node (`(arr tree-nodes binding)`), its `size` (the number of its fields: the step of the words of a wave) and its `fades` | `Sampled`; `binary_search_by_key` on bindings sorted by node |
| `visit-1` to `visit-8`, the deepest first. `enter` does all but the visits of the children: it gives `gaps`, a `row` (step, wave), or `seq` (the incoming child with its time and use, `early`, the fade, the outgoing child or none). `visit-1` gives gaps for `seq` | `depth.checked_sub(1)`, and a sequence needs one more level |
| The words of a look carry their field: see the answer to B01 of round 4 | S6 |

**E2 is not shown, and it is no claim.** The author expected that `fade_weight` and `interpolate` (`evaluate.rs:226-249, 447-459`), which work in `u128` with no check, go past 128 bits for a long item with a spread over many targets. A run on 3 Dec did not show it: a sequence of two steps, the second with a fade of 100% and a spread of 50%, sampled 1% into the second item at the start tempo, for (16 beats, 12 targets), (256, 100), (1,024, 513), (4,096, 2,047) and (4,096, 16,383), up and down, in the test profile and in the release profile. Each value was right (634 up and 64,901 down for the last size) and nothing panicked. So the sizes in the estimate of the author are too high somewhere. The compare of part 2B on generated trees finds a real overflow by itself: the old side panics in the test profile. The limits of the types in the table above do not depend on E2.

**Compare.** A probe program with a port `sample` (look, moment) and a cell for the words, as `tests/old_engine_clock.rs` does (`PROBE`). Generated trees: children at random (a loop in the tree ends at depth 8 on both sides), ends that go up, `index < count`. Then `Look` in `tests/old_engine_wake.rs` becomes the tree.

**Speed of the reference.** `eval` clones a named value at each read (`kernel.rs:646`). A look that is a parameter of each call is copied at each `(get l ...)`. Give `get` and `at` a read by reference when the base is a name, before the compare runs 300 cases. The counts do not change.
