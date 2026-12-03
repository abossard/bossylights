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
