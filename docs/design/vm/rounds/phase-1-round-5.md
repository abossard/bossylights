# Phase 1, round 5: part 2B of `semantics.md` (#519)

Part 2B is the tree of a look: part T of [semantics.md](../semantics.md), "The tree of a look", at `90806866`. The report of the breaker (GPT 6.2 Astra) has 15 breaks: 3 blockers, 7 major, 5 minor.

| Answer | Breaks | Count |
|---|---|---|
| Corrected in the program or in the reference, with a test that runs | B01, B02, B03, B04, B05, B08, B09, B10, B14, B15 | 10 |
| Corrected on the page: the program does as today, and the text was wrong. With a test that runs | B06, B07, B11, B12, B13 | 5 |
| Refuted | none | 0 |
| Accepted and open | none | 0 |

For two breaks the change is not the change that the report proposes: B11 (the program stays as today) and B14, B15 (the ports refuse the look). The rows say why.

To run the tests of this page: `cd docs/design/vm/reference && CARGO_TARGET_DIR=/tmp/519-reference-target cargo test --test round5 --test tree --test old_engine_wake`.

## The changes in one picture

```mermaid
flowchart LR
  IT["Item start or plan<br/>a look for sizes<br/>of some program"] --> PAD["Shorter array<br/>the zero in each<br/>missing place<br/>B05"]
  PAD --> TY["Type<br/>a count of 16 bits<br/>B01, B07"]
  TY --> GU["Guard look-valid<br/>a tree as the compiler<br/>makes it<br/>B09, B10, B14, B15"]
  GU --> PL["Play<br/>no fade bit<br/>B02"]
  PL --> RO["tree-row<br/>(fades o) reads<br/>the patch in force"]
  SW["Swap<br/>the same checks for a<br/>start that waits<br/>B05, B10"] --> PL
  SW --> CV["convert<br/>a variant keeps<br/>its tag<br/>B03"]
```

## New rules of the language and of the machine

Four changes go past the tree. Each one is in `semantics.md`.

| # | Rule | Part | For |
|---|---|---|---|
| N1 | The form `(fades o)`: the policy of the field of an offer, from the patch of the program that runs | E | B02 |
| N2 | The zero of a type. A shorter array of an item is the array of its type with the zero in each missing place | V | B05 |
| N3 | A converted cell: a variant keeps its tag when the new type has it. A place that the old value does not have gets the zero | S, the map table | B03 |
| N4 | A swap checks a held item against the guard of the new port too. Before this round it checked only the type: the author found this when the guard came | S2, S5 | B10 |
| N5 | Less room: a swap is refused with the reason `room` when a part that plays has no place in the new type. The record names the part | S, "Less room" | the lead, after the round |

## The breaks

### Corrected in the program or in the reference

| # | Break | Change | Proof |
|---|---|---|---|
| B01 | A compiled matrix Wave does not fit the binding type: a layout of 32,768 columns | The index and the count of a binding have 16 bits, as `Binding` of today. `shifted` reads a divisor of at most 2¹¹¹: a larger one gives nothing today too. The bound of a step with a delay is its own rule: at most 32,767 places (`look-valid`). A timed plan of today has at most 8,192 lights | `tests/round5.rs`, `b01`: a wave with the binding (1 of 32,768) starts and gives 255, with no spread and with 50%. `tests/tree.rs`: 6,000 generated trees with counts of 32,768 and 65,535 on waves and sequences: 0 differences to `Program::sample` |
| B02 | A tree that plays ignores a change from `fades` to `jumps` | A target has no fade bit. `(fades o)` reads the policy of the field in the patch of the program that runs (N1). The sampler of today reads the field table at each sample (`looks/src/compile.rs:310-316`) | `b02`: the numbers of the report. At 750 ms the byte is 140. With the swap to `jumps` at 750 ms it is 255. A start that waits in the store through the swap gives 255 too |
| B03 | Room for one more word removes a play | N3. The map of the report gives each slot as empty, and the play stays: its tag `some` is in the new type, each old part fits, and the new place of `words` gets the zero, nothing | `b03`: the byte stays 255 with the tag of slot 0, and the swap is not refused. With one word less the play stays too: see "Not checked" |
| B04 | The two look encoders disagree if a field that the look never sets is a dependency | A rule for the desk, in part 2B: a place names its field only when a node that the root reaches can give that place a word. The encoder of the whole-wake test follows it (`tests/trees/mod.rs`, `used`). A look that names a field that is gone is refused, as before | `b04`: the look of the report. With the rule the look starts after the swap that removes field 1: 255. With field 1 named: refused, reason `field`, 0. `tests/old_engine_wake.rs`: 0 differences in 300 cases |
| B05 | A larger size refuses a swap, or loses a press | N2. A start for the old sizes is the same start in the new program. The swap reads a start that waits in the same way | `b05`: both orders of the report. The start that waits does not refuse the swap, and gives 255 at its time. The start that comes after the swap gives 255 |
| B08 | The sizes of the saved looks exclude a group grab | A grab has its own size, `grab-fields`, which the desk gives from the rig. The Mixer reads the larger of the two sizes for each source, with gaps | `b08`: the looks need one target of one field, and one grab holds two dimmers: 255 and 255 |
| B09 | A step that plays once stays on | `look-valid`: the root of a look that plays once is no step. The same rule as `front.rs:671` | `b09`: refused, reason `guard`, and the byte is 0 after 2 s. A sequence of steps that plays once is taken |
| B10 | A replacement that has a loop extinguishes a play | `look-valid`: each child of a sequence is a node before it, so no node is under itself. The compiler of today puts a node after its children. The guard is on `start` and on `plan`, and a swap checks it for a start that waits (N4). A refused `plan` leaves the play with its look | `b10_b14_b15`: a sequence that is its own child, as a `plan` for a step that gives the byte 0x50. Refused, reason `guard`, and the byte stays 0x50. `b10_a_swap_checks_a_held_item`: a swap is refused when the new guard refuses a held item |
| B14 | T6 describes neither the offset nor the result for a step with a spread | The ports refuse a look with an index that is not below its count (`look-valid`). So T6 is one rule for a sequence, a wave and a step: refused. The report proposes two rules in the text. A refusal is less to state, and AGENTS.md says: refuse the command. T6 now also says what `tree-row` gives for such a place: nothing for a sequence and a wave, no delay for a step | `b10_b14_b15`: the place 3 of 3 at 50% is refused. The place 2 of 3 is taken |
| B15 | An item that is too long gives the value that goes out | The ports refuse a look with an item longer than 2⁴⁴ (`look-valid`). T7 now says what `tree-row` does with such an item: nothing while it is the item of the phase, and it shows as the item before the next one, as today | `b10_b14_b15`: an item of 2⁴⁴ is taken, an item of 2⁴⁴ + 1 is refused. Ends that go down are refused too (T8) |

`look-valid` has 9 rules: part 2B, "What the ports take", has them with the line of the compiler or of the front of today that gives each one. The differences T6, T7, T8 and T12 name each tree that the sampler of today takes and the ports refuse. No compiled look is one of them.

### Corrected on the page

For each of these the program gives the number of today. The text of the page was wrong, or it did not have the case.

| # | Break | Change | Proof |
|---|---|---|---|
| B06 | A compiled fade goes past 128 bits in the sampler of today | T11 is new, and the row "No overflow of today" of part 2B is corrected. The case of the report needs a measured tempo: 1,000 beats in 3,999,999,999,999 ns. No command of today gives the Clock that tempo: `Tempo::new` is used only in tests (`engine-core/src/clock.rs:94-97`: "the tick takes measured tempos in ticket D, #242"). With a tapped tempo and with 124 beats a minute the same look needs at most 124 bits. So it is a difference for the list of Phase 4, and a trap for #242: see E2 | `b06`: with the numbers of the report, the numerator of today does not fit 128 bits (checked arithmetic). The program gives 65,535 |
| B07 | T9 says "the first word outside the tree" for a place that a compiled look has | T9: a binding can start at the place behind the last word. The binding of a sequence reads no word, and the compiler gives it that place. The type had this range before: 0 to `tree-words` | `b07`: a sequence of one step with one word, with its binding at 1 of 1 word: 255, no refusal |
| B11 | A wave that plays once holds the wrong swatch at its end | The text of the rule "A wave": a left limit selects the same two swatches as the time itself. So a wave that plays once holds its first swatch after its end. The program stays as today. The report proposes the swatch before. Not done: on a field that fades, the value at the end is the first swatch too, so today each field of the light ends on one swatch. With the proposed change a wheel ends on the last swatch and the colour on the first | `tests/tree.rs`, `a_wave_that_played_once_holds_its_first_swatch`: 8 rows, a field that jumps and a field that fades, on both sides of the end. The program and `Program::sample` give the same word in each row |
| B12 | Half speed loses the odd count | The text of the rule "Speed": the part is rounded down, as today. Less than 1 / divisor of one count is lost. One count is 1 / (2³² × 25,600) of a beat or less | `b12`: three values worked by hand. A count of 1 with no part gives 0. `tests/curves.rs` compares `at-speed` with today on generated values |
| B13 | The rule "rounded to the nearest" is false for an odd span | The text of the rule "A value between two" has the number of today as a formula, and how far it is from the nearest: 1 less when the exact value is less than 3 / (2 × span) above a half, and 5 / (2 × span) at a left limit. A compiled fade has a span of 4,194,304 or more (the report, Notes) | `b13`: the case of the report gives 0 for 7/12. 20,000 generated values against the exact fraction: each one is the nearest or 1 less within that distance, and some are 1 less |

## Found in the engine of today

| # | Where | In one line | Scenario |
|---|---|---|---|
| E2 | `crates/engine-core/src/evaluate.rs:452-462` (`interpolate`) | The numerator is in 128 bits with no check. It does not fit when the tempo has a long span | Not reached today. When ticket D (#242) gives the tick a measured tempo: 1,000 beats in 3,999,999,999,999 ns, a sequence of one step two times, the second item 65,535 sixteenths long with 1% spread and 100% transition, 101 lights. Light 1, 8 s after the start: the numerator needs 130 bits. The report says that the word is then 9,421 and not 65,535. The author did not run the sampler of today on it |

A Wave that plays once ends on its first swatch (B11). That is no defect. The owner can decide if it is wanted.

## Wrong versions

| Test | Wrong versions | Fail |
|---|---|---|
| `tests/round5.rs` | 14: the count of 15 bits, a fade that does not read the policy, each of 6 rules of `look-valid`, a step that plays once, the words of a grab read as the words of a look, no pad of an item, no pad of a held item, a variant that takes the value of the `convert`, no guard at a swap | 14 |
| `tests/tree.rs` | the 24 of part 2B, run again | 24 |
| `tests/old_engine_wake.rs` | 8 of part 2B, 100 cases each | 6. The two others need a tree 8 nodes deep and a word in a place with no field. A tree that the ports take has neither in this test. `tests/tree.rs` has both |

## After the round: less room

The author asked the lead: a swap to a type with fewer places removed the parts that have no place (round 4, B11), so a play lost a word when `tree-words` got smaller. The lead decided: refuse such a swap (AGENTS.md: "refuse the command").

| Thing | Now |
|---|---|
| The rule | N5: `semantics.md`, part S, "Less room", R1 to R6. A part with no place must be the zero of its type |
| A play in a slot that the new type does not have | The swap is refused: `room`, part `sources slots 1` |
| A word of a play in a place that the new type does not have | The swap is refused: `room`, part `sources slots 1 some look tree words 1`. After the release of the play the same swap runs |
| A part of a record that the new type does not have | The swap is refused when the part is not the zero of its type. The `each` statements of the check change no cell |
| `b03` | Does not change: its play has one word in place 0, and each place that goes has no word. The test now also states that no swap is refused |
| Tests | `tests/round5.rs`: three tests `less_room_...`. 8 of 8 wrong versions of the check fail |
| Not a matter of room | A tag that the new type does not have and a number outside its new range (the `convert` gives the value). A cell that the new program does not have. A held item with more parts than its new port (`held`) |

## Not checked

| Thing | State |
|---|---|
| The scenarios of the report as text | Not run. Each test is a scenario of the author with the numbers of the report: B02, B03, B05, B08, B09, B10 give the bytes that the report names |
| B01 through a fixture file and the patch of today | Not run. The test gives the binding (1 of 32,768) by hand. The author did not compile a mode with a layout of 32,768 columns |
| B06 on the sampler of today | Not run: no public function makes a time with that tempo. The 124 bits for a tapped tempo are a computation for 1,927 and 8,191 places and three gaps, not a proof |
| The translation of a compiled plan of today into a look | Not written. It must follow the rule of B04, and each of its looks must pass `look-valid`. The whole-wake test makes its looks by a generator |
| The bound of `look-valid` with the sizes of a real show | Not computed. It is nodes × items. O5 has the same question for `tree-row` |
| `npm test` | Not run: no product file changed |
