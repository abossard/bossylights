# Phase 1, round 4: part 2A of `semantics.md` (#519)

Part 2A is part T of [semantics.md](../semantics.md) at `3697aea8`. This page starts with what the author found in the engine of today while part 2A was built. The answers to the 26 breaks of the report come after it.

## Found in the engine of today

| # | Where | Defect, in one line | Failing scenario |
|---|---|---|---|
| E1 | `crates/engine/src/tick.rs:608-612` (`swap`) | A `Release` drops the plan of its slot also when its generation is not the generation of the play in that slot, so the newer play stays `Playing` and gives no light | 1. `Start { play: slot 2, generation 1 }` with a plan of one step that has a word. 2. `Release { play: slot 2, generation 0 }`. 3. The next frame: `Plays::release` kept the play (`engine-core/src/playback.rs`, "a play ends only by its own generation"), and `swap` ran `replan(2, None)`. `play_at(2)` is `Playing`, and each channel of the look is at its rest. Expected: the look of generation 1 stays in the frame |

To see it in the reference: `cd docs/design/vm/reference && STALE=1 CASES=60 CARGO_TARGET_DIR=/tmp/519-reference-target cargo test --test old_engine_wake`. With `STALE=1` the old side of the test drops the plan as `tick.rs` does: 29 of 60 cases differ, the first at seed 0, wake 5. Without it the old side keeps the plan, and 300 cases have 0 differences.

Not checked: the test has the steps of `tick.rs` written again (`run`, `settle`, `stop`, `ended`, `swap` for a release), not the crate `engine` itself. The author did not check if a layer above the tick can send a `Release` with an old generation. The engine program does not have this defect (T1 on the page).

## The breaks

The report of the breaker (GPT 6.2 Astra, on `3697aea8`) has 26 breaks: 7 blockers, 16 major, 3 minor.

| Answer | Breaks | Count |
|---|---|---|
| Corrected, with a test that runs | B01 to B03, B05 to B11, B14 to B23, B25, B26 | 22 |
| Refuted, with a source | B24 | 1 |
| Accepted and open | B04, B12, and one part of B13 | 3 |

B15 was corrected after the first answer (`b858b2d5`). The second session corrected 13 more. Each test is a scenario of the author that shows the rule: the author did not run the text of each scenario of the breaker. For each open break the author takes the runner result of the breaker as true.

To run the tests of this page: `cd docs/design/vm/reference && CARGO_TARGET_DIR=/tmp/519-reference-target cargo test --test round4 --test old_engine_wake`.

### Corrected

| # | Break | Change | Proof |
|---|---|---|---|
| B01 | A patch swap sends a look that plays to another field | A word of a look and of a grab is an `offer`: it carries the number of its field. No place in an array names a field. The patch is before `2-plays.vm` in the program text | `tests/round4.rs`, `b01`: field 0 plays 255, the swap removes field 0 and adds field 1: the frame is `0 0`, both at rest. A `start` that waits in the store goes through a swap that adds a field, and then gives `255 0` |
| B02 | No command gives a play a new look | Port `plan` (slot, generation, look): its own generation, and not a kept play, as `Plays::takes_plan`. The start, the start order and the number stay | `b02`: A at 50, B at 90, `plan` A 200: the frame stays 90 from B. Release B: 200 from A. A plan for another generation and a plan for a kept play change nothing. The 300 cases of `tests/old_engine_wake.rs` now have `plan` with 2 of 26 commands: 0 differences |
| B07 | The program does not load with no field | The number of words of a look is a size of the program, 1 or more. It is not the number of fields of the patch | `b07`: a space of 512 channels and no field loads. `set-channel` 300 to 73 gives 73 with the tag `raw`. A `start` with a word for field 0 is refused, reason `field` |
| B15 | Two Identify offers tear a word | Step 6 of part M: an Identify offer is written only when no field without the mark has one of its channels, and no earlier Identify offer wrote one of them | `tests/round4.rs`, `b15`: the byte field has `56` on the fine channel, then the pair offers `AB CD`: the frame is `00 56`. In the other order: `AB CD` |
| B22 | The play loses the number of the saved look | `start` has `number`, 0 to 65,535, and the play keeps it | `tests/old_engine_wake.rs` compares it for each slot after each wake: 0 differences |
| B23 | O4 names the wrong time | The text of O4: a press picks its beat from `sent`. The program was right (`1-time.vm`, `next`) | `semantics.md`, O4 |
| B25 | T4 is no difference | T4 is removed. `plan` is the port for an edit (B02) | `semantics.md`, part T |
| B26 | 60 functions | 52: `grep -c '^(fn ' engine/1-time.vm` | `semantics.md`, part T |
| B03 | A stored message that matches 258 ports is more than the bound of a swap | The bound of a swap counts, for each place of the store and for each owed release, each port that the program has: a pattern can match them all (S5). The bound of a wake counts a place of a command as the sum of the bounds of the ports (part C) | `b03`: 258 ports, one held `/p/*`, a swap of the program to itself: the count is 518, and no `LAW` |
| B05 | A second swap brings back a play that a frame showed as ended | S3: only a program that made no frame takes no step. A program that made a frame is in use (K5) and takes its `each` step at the next swap. This replaces round 3, B04. The scenario B12 of the round 2 page changed, with a note | `b05`: the frame at 10 is 0, the swap at 15 keeps 0. Both swaps in one wake: 255, and the report `replaced` |
| B06 | Refused packets have no upper count in a wake | The refusal queue has 256 places for each wake. A packet above that is dropped: `dropped-packet`, no serial, no turn, no record (`contract.md`, K4) | `b06`: 300 refused packets: 256 records, `dropped-packet` is 44 |
| B08 | The Clock gets the raised time of a beat | `sent` is the stamp as it came. An earlier entry of the queue raises the turn and `at`, not `sent`. The scenario B06 of the round 2 page changed, with a note | `b08`: a beat with the stamp 500, then one with the stamp 100: `sent` is 100, `at` is 500, and it is not late. The scenario of the breaker with the Clock was not run |
| B09 | A change of the rules can show in two frames | Option A (the lead). The program text has the constants `stay` and `rules`, the count of the rule changes. The port `rules` and the cell `stay` are removed. The cell `ruled` keeps the count: a program with a new count does `unkept` in its first instant. New difference T5: of two rule changes in one wake with no command between them, the first is replaced before use | `b09`: Latest and Stay give `20 77`. One swap to Highest and Reveal: `200 0`. `tests/old_engine_wake.rs`: each `Rules` command is a swap, 300 cases, 0 differences. A version with no `unkept` fails at seed 5, wake 27 |
| B10 | A release of 257 grabs is more than one bundle | Port `grabs`: a list of `batch` places, applied in order by the function `grab-apply`, which the port `grab` uses too. `batch` is the number of grabs | `b10`: two starts in one command, then free, free and start in one command. A raw hold that the command does not name stays |
| B11 | A record that grows loses a part that fits | `convert`: a part is the same part by its name, an array part by its index, also when the shape has more parts or fewer | `b11`: `master` 73 stays and `extra` is new. An array `4 5` becomes `4 5 1` |
| B14 | Identify cannot probe an address that is not patched | No new rule. A probe is a swap that adds a field with the mark `identify` and the next number, and a second swap that removes it | `b14`: channel 1 shows 255 with the tag identify, the field of the user stays at rest. After the second swap: at rest, and an item for the number 1 is refused, reason `field` |
| B16 | A feed list that is not valid counts as applied | A port can have a guard, `(when x a)`: a truth value from the value alone. The machine checks it when the item arrives, as the type. Reason `guard`. `feeds`, `lock` and `beat` have one | `b16`: a value outside the guard, alone and in a bundle. `b16_b17`: the feed list `1 1` in a bundle with `master 0`: refused whole, the byte stays 200 |
| B17 | The beat port has no publication time | `beat` has `published` | `b16_b17`: a beat that was heard at 2,760 ms and published at 2,772 ms is taken. The trace has `sent` and the value |
| B18 | A port name cannot have `(`, `)` or `;` | A word in double quotes can have each character | `b18`: the port `"/desk/(solo);x"` takes an item, a pattern matches it, and the program text is equal after a write and a read |
| B19 | A hold cannot owe a release pattern | The owed release is matched as an item is. All matched ports are one obligation | `b19_b20`: a hold owes `/release/*`. The release from another queue runs and stays owed. The release from its queue runs both ports, and nothing is owed |
| B20 | An owed release takes no place of the command queue | Each owed release holds one of the 256 places. Reason `full` | `b19_b20`: with one owed release, 255 writes of 11 are taken, and the write of 22 is refused: the frame has 11 |
| B21 | The trace does not have the value of a command | The record of an instant of a port, and of a refused item, has the value | `b21`: the values 3 and 77 (refused) are in the trace |

### Refuted

| # | Break | Answer |
|---|---|---|
| B24 | The start order is 65, and today it is 97, after a wake with no command | The number is no output of the engine of today: `playback.rs:133-135` has `#[serde(skip)]` and `ts(skip)` on `order`, and only the Mixer reads it, as an order. Today each settle that moves the Clock keeps 32 orders, also the settle of a frame. So the number of today depends on how many frames ran. A program cannot count frames (part X; L2 (b): an added wake with no entry changes no cell). A test showed it: with two settle steps in `each` the scenario of the break gives 97, and after two wakes with no command the numbers differ again (seed 0, wake 14: 967 and 1,031, with 32 slots). What must be equal is the order between the sources. The compare now checks it: for each play, how many plays have a lower start order. 300 cases, 0 differences. Phase 4 gets one row: the start order is equal as an order, not as a number |

### Accepted and open

| # | Break | State | Next |
|---|---|---|---|
| B04 | A late beat from outside starts a look and ends it before a frame shows it | The program text has the change: `launch` has `late`, and `on beat` gives `(< sent shown)`. Then the play starts at `wake`. **No test shows it.** The author tried a grid with beats at 200, 700 and 1,200 ms, a look that waits for 1,200 ms, a frame at 1,050 ms, and a late beat that was heard at 820, 900, 960, 1,000 or 1,040 ms: in each case the play still waits. `align` (`1-time.vm:289`) did not put beat 2 on the heard time | Run the scenario of the breaker as it is written: `[VirtualDJ, Tap]`, a request at 700 ms, a frame at 900 ms, a beat heard at 850 ms in the wake of 1,100 ms |
| B12 | Identify does not blink and does not end | Not built. `channel-model.md` and `who-wins.md` give no blink period and no timeout: T8 has only the word "timeout" | A question for the lead: the source of the two numbers. Then the block `desk` keeps the start and the end of each Identify |
| B13 | Identify under Blackout is taken and shows later | The state is corrected: under Blackout an item with a word is not taken (`b13`: the frames are 0, also after Blackout is off). **Open: the refusal with the reason `Blackout`.** A guard reads no cell (B16), so it cannot read Blackout | A: a guard can read a shared cell, at the turn of the entry. A held bundle is checked when it arrives, so the rule in the block stays as the second line. B: a statement `refuse` in a block: then a bundle is not whole. Recommended: A |

## Not checked

- The text of each scenario of the breaker. Each test of the author shows the rule with a scenario of the same kind.
- B08 with the Clock: the stale check of `beat` with a heard time before the beat before it.
- B04: see the table.
- The compare `tests/old_engine_wake.rs` has no `grabs`, no `beat`, no `feeds`, no `lock` and no `identify` command, and no patch swap.
- `plan` for a play that lingers changes nothing. No test has this case.
- `stop-slop` and the read checker were not run on this page.
