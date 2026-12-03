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
| Corrected, with a test that runs | B01, B02, B07, B15, B22, B23, B25, B26 | 8 |
| Refuted, with a source | B24 | 1 |
| Accepted and open: the change is planned, not made | B03 to B06, B08 to B14, B16 to B21 | 17 |

The author ran only the scenarios of the corrected breaks. B15 was corrected after the first answer (`b858b2d5`). For each open break the author takes the runner result of the breaker as true.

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

### Refuted

| # | Break | Answer |
|---|---|---|
| B24 | The start order is 65, and today it is 97, after a wake with no command | The number is no output of the engine of today: `playback.rs:133-135` has `#[serde(skip)]` and `ts(skip)` on `order`, and only the Mixer reads it, as an order. Today each settle that moves the Clock keeps 32 orders, also the settle of a frame. So the number of today depends on how many frames ran. A program cannot count frames (part X; L2 (b): an added wake with no entry changes no cell). A test showed it: with two settle steps in `each` the scenario of the break gives 97, and after two wakes with no command the numbers differ again (seed 0, wake 14: 967 and 1,031, with 32 slots). What must be equal is the order between the sources. The compare now checks it: for each play, how many plays have a lower start order. 300 cases, 0 differences. Phase 4 gets one row: the start order is equal as an order, not as a number |

### Accepted and open

Each row has the planned change. The lead decided the two rows with options on 3 Dec, in the pane of the author: B06 = A and B09 = A. The order of the lead: build each of the open changes, and part 2B.

| # | Break | Planned change | Part |
|---|---|---|---|
| B03 | A stored pattern message that matches 258 ports is more than the bound of a swap | The bound of a held message counts each port that the program has: the count of a swap adds 1 + the size for each matched port. Alternative: a limit of matched ports for one message, and a refusal above it | 2E, `machine.rs` |
| B04 | A late beat from outside starts a look and ends it before a frame shows it | `tempo-feeds.md:341`: a play that a late beat launches starts at the frame time of the wake that takes the beat. In `on beat`: when `sent` is before `shown`, the launch uses `wake` and not the crossing. A beat in time keeps the crossing | 2D, with the OS2L beat parts |
| B05 | A second swap brings back a play that a frame showed as ended | S3: the shortcut is only for a program that made no frame. A program that made a frame takes its `each` step at the next swap. L7 stays: "no use" means no frame | 2E, `machine.rs`, S3 |
| B06 | Refused packets have no upper count in a wake | **A:** a refusal takes a place of its own queue of 256 for each wake; above that the packet is dropped and only counted (`contract.md`, K4, P5). B: one count for each adapter and no record | 2E, `contract.md` |
| B08 | The Clock gets the raised time of a beat, not the time it was heard | The machine raises the turn of an entry, not its stamp: `sent` stays the stamp as it came, and `at` is the order time. The Clock reads `sent` for the stale check. Part F, steps 1 and 5 | 2E, `machine.rs` |
| B09 | A change of the rules is a swap (brightness) and an item (`stay`): two frames can show it in halves | **A:** `stay` becomes a constant of the program text, as the policy of a field. Then a rule change is one swap. The `each` of `sources` lets each kept play go that the rule does not keep. B: a swap can bring items that run in its instant | 2D |
| B10 | A release of 257 grabs is more than one bundle | Port `grabs`: an array of a fixed size of (entry, change), applied in order, as `Grabs` of today (`tick.rs:699-715`). The size is a size of the program | 2D |
| B11 | A record that grows loses a part that fits | S, `convert`: the parts are matched by name, and array parts by index, also when the shape grows | 2E, `machine.rs` |
| B12 | Identify does not blink and does not end | The block `desk` keeps the start of each Identify and its end time, and the result computes the offer from `at` (`channel-model.md:482`) | 2D |
| B13 | Identify under Blackout is taken and shows later | `on identify`: refused when Blackout is on. The port needs a way to refuse with a reason: see B16 | 2D |
| B14 | Identify cannot probe an address that is not patched | A probe is a swap that adds a field with the mark `identify` and a number from `next`. The desk removes it with a second swap. No new rule in the Mixer | 2D |
| B16 | A feed list that is not valid counts as applied, and the rest of its bundle runs | A port can have a guard: `(port name T (when a))`, an expression over the value with no cell. The machine checks it at admission, as the type. Reason `guard`. `feeds`, `lock` and `beat` get their checks as guards | 2D, parts P and F |
| B17 | The beat port has no publication time | `beat` gets `published`. The trace has the value (B21) | 2D |
| B18 | A port name cannot have `(`, `)` or `;` | A quoted atom in the text form: `"/desk/(solo)"`. The match uses the bytes | 2E, `sexp.rs` |
| B19 | A hold cannot owe a release pattern | The owed release is matched as an item is: each matched port must take the value, and all of them are one obligation | 2E, `machine.rs` |
| B20 | An owed release takes no place of the command queue | K4: each owed release holds one place of its queue until it comes. The 256 places of a queue are counted with them | 2E, `contract.md`, `machine.rs` |
| B21 | The trace does not have the value of a command | The record of an instant has the value of the item | 2E, `machine.rs` |

## Not checked

- The author did not run the scenarios of the 18 open breaks.
- `plan` for a play that lingers changes nothing. No test has this case.
- The compare has no patch swap. `tests/round4.rs`, `b01` is the only test of a swap of the engine program.
