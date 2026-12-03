# #507 design floor: the show file holds its outputs

Planner, eleventh session, 2 Dec. Facts: a research agent read `main` at `b6aab04` (each with file and line below). Nothing was built or run. This is the floor of the builder's plan, not the plan. The plan goes to the planner before code: it changes the front of `engine` and the show file.

```mermaid
flowchart LR
  F["Show.bossylights<br/>6 keys: + outputs"] --> R["show_file::read<br/>same checks as an edit"]
  R --> O["each output: the path<br/>of SetOutput, off the tick"]
  O --> P["Sender::open<br/>patch and looks"]
  O --> Q["command queue (rtrb)<br/>the tick gets a lane"]
  S["SetOutput, RemoveOutput<br/>accepted"] --> K["show::keep<br/>the one writer"] --> F
```

**Nothing new runs on the tick or on an output thread.** A device opens on the blocking pool, as `SetOutput` does today, and reaches the tick through the command queue that exists.

## What exists (so the plan does not invent it)

| Fact | Where |
|---|---|
| The file has 5 required keys, strict: an unknown key is a broken file. No version | `crates/show-file/src/lib.rs:395-431`, `tests/file.rs:954` |
| The owner-approved design of the key `outputs`: `{id, kind, rate, route}`, with `DmxUsbPro {adapter: n}` and `Ddp {address, color}` | `docs/design/show-file-format.md:45-49, 150-161` |
| `Command::SetOutput {output, kind, universes, rate}`, `RemoveOutput`. `Kind::Output` says "Not in the show file" | `crates/engine-core/src/lib.rs:365-382, 519` |
| The adapter has a name already: `Adapter(n)`, the n-th DMX USB Pro in the order of the USB serial numbers. Once found, the engine holds the serial in memory and finds the same adapter at any port path | `engine-core/src/model/kinds.rs:24-49`, `crates/outputs/src/dmx_usb_pro.rs:1098-1136` |
| The serial is "never logged, printed or put in the state" | `dmx_usb_pro.rs:1116-1118` |
| An adapter that is not there is a state, not a refusal: `SetOutput` is accepted, the status is `NotFound`, then `Connecting`, `Running`. Unplug: `Reconnecting {failures}`, then `Running` | `engine-core/src/model/output.rs:71-81`; tests `scenarios/wire/dmx_usb_pro.rs:69, 132` |
| A port that another program holds (EBUSY) is `Link::CannotOpen` inside the adapter. The API does not say it. `outputs.md:62` names #265 for it, but #265 is closed and is another thing: the issue is #515 | `dmx_usb_pro.rs:941-965`, `docs/design/outputs.md:62` |
| The window has the words "not found", "connecting", "running", "reconnecting" | `ui/src/picture.ts:191-216` |
| The engine opens its kept show once, before any client: `serve` calls `show::open`, which calls `show_file::read`, then `Sender::open(patch, looks)` | `engine-server/src/lib.rs:87-98`, `show.rs:113-134` |
| `Sender::open` takes a show only when the front is "as it starts": no fixture, default Mixer settings. Outputs do not count | `crates/engine/src/front.rs:1440-1478` |
| A fixture over 2 or more universes needs an output that streams them (`NotStreamed`). An output that streams such a fixture cannot go (`StreamsFixture`) | `front.rs:458-510, 556-557` |
| The outputs off the tick live in `Project` (kind and universes). The rate lives only in the tick's `State.outputs[n]` | `engine-core/src/project.rs:20-135`, `model/output.rs:232-245` |
| The one writer of the file: `show::keep`, from `Kept {patch, looks}` | `engine-server/src/show.rs:136-165, 214-300` |
| The fake serial port of the tests: `Fake::new(plugged)`, a pair of pseudo-terminals that answers label 3 | `crates/outputs/tests/common/mod.rs:31-93` |
| `show-file` may use `engine-core` (where `OutputKind`, `Adapter`, `Rate` are), never `outputs` | `scripts/layers.mjs:24, 27, 31` |

## Decisions, each with the reason

| # | Question | Decision | Why |
|---|---|---|---|
| 1 | By which name the show finds the adapter again | `Adapter(n)`, as the API and the format design have it. No serial in the file | it exists, the owner approved the format, and the serial is private by rule. The ticket text asked to decide it: decided by the code |
| 2 | States of an output of a show | no new machine. The file gives the output; the machine of the adapter (`Status`) gives its state | `docs/coding.md:82`: output device is a machine we know. `coding.md:121`: a lost adapter is a state on screen |
| 3 | A show whose adapter is not there | the show opens, the output is `NotFound`, the window says "not found". Plug it in: `Running`, with no command | fact row 5. No new control: no gate of #102 |
| 4 | A file with a wrong output (number twice, 0 or 17, a rate the kind refuses, too many universes, an unknown kind or key) | the file is broken: the show does not open, the engine starts empty | `theory.md:254`: rebuilt on open with the same checks as a new edit. `show-file-format.md:287-294`: nothing half opens |
| 5 | How the checks run | `show_file::read` replays each output as `SetOutput` through `Project::update` on an empty project, then checks the patch against that project. As groups are replayed as `SetGroup` today (`lib.rs:279-337`) | one set of rules. A calculation: no device, no thread |
| 6 | How the outputs start | option A: after `read`, `show::open` sends each output on the path of `SetOutput` (`begin`, `opening.open()` on the blocking pool, `publish_output`), then `Sender::open(patch, looks)`. Outputs first: the front is still "as it starts", and a fixture over universes finds its output. Option B: one new `Sender::open(patch, looks, outputs)`. **Recommended: A**, if the builder's reading of `front.rs:1440-1478` and `:890-1053` holds it | A adds no method to the front and nothing near the tick |
| 7 | A device that cannot open at the start (`OpenFailure`), or a full queue | all or nothing: remove the outputs that are set, the show is `LeftAlone` with the output named | no state "an output with no device" exists, and a patch without its output can be invalid |
| 8 | What the file holds for each output | number, kind, rate, universes, in the shape of `show-file-format.md:150-161`. Where today's `universes: RunNumbers` differs from the designed `route` spans, the plan says which one the file takes and corrects the doc in the same change | the doc is the approved design, the code is what runs |
| 9 | Acceptable delay (`SetAcceptableDelay`) | not in the file | not in the format design. A later ticket |
| 10 | When the file is written | each accepted `SetOutput` and `RemoveOutput` is a save, as an edit. `Kept` gets the outputs. During a switch (`Setup::Switching {was, to}`) the file holds `to` | the command was accepted. A crash in the switch opens `to` at the next start |
| 11 | An output that a test attaches (`Setup::Attached`) | not saved | it has no kind |
| 12 | Old files | a file with no key `outputs` is broken. No default, no migration | owner rule, `owner-rules.md` Product. Each hand-written show file of the tests gets the key |

## State rows to write before code (each cell is a case)

At the open, for each output of the file:

| # | The file says | The world | After the open |
|---|---|---|---|
| O1 | DMX USB Pro, adapter 1 | the adapter is there | show `Kept`; output `Running`; frames with the rest values of the patch |
| O2 | the same | no adapter | show `Kept`; output `NotFound`; no frame |
| O3 | the same | plugged in after the start | `NotFound`, then `Running`, with no command |
| O4 | the same | another program holds the port | show `Kept`; the status that `Link::CannotOpen` gives today (read `dmx_usb_pro.rs:749-758`: write it in the plan). The port becomes free: `Running` |
| O5 | the same | the device is no DMX USB Pro (`NotAPro`) | show `Kept`; the status of today. Write it in the plan |
| O6 | DDP | | show `Kept`; `Running` |
| O7 | two outputs, and a fixture over universes 1 to 3 | | show `Kept`: the output is there before the patch is checked |
| O8 | a fixture over universes 1 to 3, no output for them | | broken (`NotStreamed`): no show, no output |
| O9 | each wrong entry of decision 4, one row each | | broken, with line and column or the refusal |
| O10 | a good file | the device open fails (`OpenFailure`) | `LeftAlone`, the output named; no output stays set |
| O11 | no file | | empty show, no output (as today) |

While the show runs (both orders of two commands):

| # | Event | File after |
|---|---|---|
| W1 | `SetOutput` accepted | has the output |
| W2 | `SetOutput` again for the same number (other rate or universes) | has the new values |
| W3 | `RemoveOutput` accepted | does not have it |
| W4 | `RemoveOutput` refused (`StreamsFixture`) | unchanged |
| W5 | `SetOutput` refused (`TooFast`, `TooManyUniverses`) | unchanged |
| W6 | the save fails | the save trouble machine of today (`RetrySave`): one row that it holds for an output change too |
| W7 | `SetOutput`, then `Stop` before the switch ends | has `to` (decision 10) |
| W8 | stop the engine, start it again | O1 to O3 hold with no API command |

## Expected answers, from outside the code

| Claim | From |
|---|---|
| The DMX frame: `7E 06 01 02 00`, 512 slots, `E7` | ENTTEC DMX USB Pro API v1.44, pages 2 and 4 (`docs/design/outputs-dmx-usb-pro.md:20-37`) |
| The slots after the open: the rest value of each channel | the QLC+ file of the fixture, as a hand table. **The issue says "each channel at 0": true for a dimmer and RGB, not for a channel with a rest value (a shutter that rests open). Say so in the plan** |
| The shape of the key | `docs/design/show-file-format.md:150-161` |
| Which adapter is number 1 | the order of USB serial numbers (`kinds.rs:24-49`) |

## Slices

| Slice | Dark or on | What | Files |
|---|---|---|---|
| 1 | dark | `show-file` reads, checks and writes `outputs` (calculations). `engine-server` writes an empty list and refuses a file with an entry as broken, with the words "outputs: not yet". Each hand-written show file of the tests gets the key. Rows O8, O9, O11 | `crates/show-file/src/lib.rs`, `tests/file.rs`, the test show files (`e2e/shell.spec.ts:301-338` and others: list them), `docs/design/show-file-format.md` |
| 2 | on: "A show that opens starts its outputs" | the open starts them, each accepted output command is a save. Rows O1 to O7, O10, W1 to W8. The end-to-end test with the fake serial port | `crates/engine-server/src/show.rs`, `src/lib.rs` (hot file), `tests/scenarios/wire/show_outputs.rs` (new, each test with `// proves: f-project, f-usbdmx`), `engine-core/src/lib.rs:519` (one comment), `docs/engine.md` |

If the builder finds that slice 1 cannot be dark without the refusal "not yet", one slice is correct: say so in the plan.

## Lanes

| Point | |
|---|---|
| #455 | it changes `engine-server/src/lib.rs`, `tests/api.rs`, `health_on_the_wire.rs`, `e2e/shell.spec.ts`, `docs/engine.md`, no `show-file` file (`455-design.md:73`). **#455 merges first**: it removes code. Slice 1 of #507 shares only `e2e/shell.spec.ts` with it and can run beside it; slice 2 comes after |
| #505 | its check commands send `SetOutput` when output 1 is not there. After slice 2 this changes the kept show. The builder of #505 has the note |
| #508 | it writes the first show through the engine: `SetOutput`, `Patch`, `PutStep`. After slice 2 the engine keeps all three |
| #510 | its slice 2 changes `engine-server/src/lib.rs` too: after slice 2 of #507 |

## Questions for the lead (each with a recommendation)

| # | Question | Options | Recommended |
|---|---|---|---|
| Q1 | Two adapters: adapter 1 is unplugged before the start, so adapter 2 is "the first" and gets the frames of output 1 | A: accept for M1 (one adapter), open a follow-up "the show names its adapter by the widget serial" (gap U3, `outputs-dmx-usb-pro.md:82`). B: solve it in #507 | **A** |
| Q2 | A port that another program holds shows no word of its own (#515) | A: #515 runs beside #507, before day B: it is the most likely failure on the owner's Mac (QLC+ or the ENTTEC tool is open). B: later | **A** |

## Risks

| Risk | What to do |
|---|---|
| The path of `SetOutput` at the start waits for a device | `DmxUsbPro::open` does not wait for the adapter (row O2). The plan names each call that can wait and says that no client is served before the open ends, as today |
| The size budget of the file (`MOST_BYTES`, `LIMIT`) | 16 outputs are small. One row: an output change keeps the budget, as an edit |
| The sweep of test show files misses one | `git grep -l '"modes"'` over tests and `e2e/`; the test `a_file_without_one_of_its_keys_is_broken` gets the sixth key |

## Not checked

- The body of `Project::update` for an output: which refusals it gives for two outputs on one adapter or one DDP address.
- Where the save task gets the rate (it is only in the tick's state today): the plan decides, with one owner (`coding.md:51`).
- `front/opening.rs` past line 60, `docs/design/output-cutover.md`.
