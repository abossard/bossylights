# #396 design: the app can ask what a light can do

Planner, 2026-12-01. The floor for `plans/396.md`, not a script. Lane B. Read with `lanes.md`.

**Status:** slice 1 landed (c9a6820), slice 2 landed (dc5241b), slice 3 in work (`Command::kind`).

## The one picture

```mermaid
flowchart LR
  F["Fixture file<br/>(.qxf)"] --> L["rig lowers the mode<br/>channels, pairs, compounds"]
  L -- "today: dropped<br/>after the patch" --> X(["nobody can ask"])
  L == "new: on request" ==> S["engine-server<br/>turns it into 4 kinds<br/>of control"]
  S ==> W["app message<br/>Controls of fixture 3"]
  W ==> U["Catalog, step editor (#397),<br/>controller (#404), rig-viz"]
```

Three separate problems sit in this ticket. Each is one slice.

| Slice | Problem today | After | Touches the app messages |
|---|---|---|---|
| 1 | The catalog marks by hand which of its 103 commands the engine takes. 23 engine commands are missing from it, 4 have two names | Each catalog command names the engine command that carries it. The compiler and one test check both directions | no |
| 2 | The rig works out every control of a light, then throws it away. The app gets only a channel name and a function | One request, `Controls`, answers with the controls and the rules of every channel of one patched fixture | yes |
| 3 | A new command must be added by hand in 3 lists in 3 crates, on top of the place that handles it | One table beside the command list | no |

## Slice 1: one list of commands, checked both ways

`ui/src/controls/commands.ts` stays hand-written. It is a list of what the screens need, with words for people. Generating it from Rust would lose the 89 commands that the engine does not have yet.

| Option | How | Verdict |
|---|---|---|
| A. Typed link (recommended) | `engine?: true` becomes `engine?: EngineCommandName`: the name of the engine command or request that carries it today. `EngineCommandName` is computed from the generated `Command` and `Request` types, so `tsc` refuses a name that the engine does not have | no new generated file, both directions checked, the 4 double names become one visible mapping |
| B. Generate the list | a script reads `engine-api.ts` and writes a list of names | a fifth generated file to regenerate on every merge |
| C. Stricter test only | keep `true`, add the reverse check to `controls.test.mjs` | the double names stay invisible |

Rules for A. They are one table test in `ui/src/controls.test.mjs`. Today the test at `:179-192` checks one direction only.

| Rule | Example | Fails when |
|---|---|---|
| A catalog command may name one engine command | `AddFixture: engine "Patch"`, `SetWhoWins: engine "SetMixRules"`, `SetStepProperty: engine "PutStep"` | the name is not in `engine-api.ts` (compile error) |
| Every engine command and request is named by a catalog command, or stands on the list "no control yet" with its reason | `SetAcceptableDelay`: no control yet | an engine command is on neither list, or on both |
| The list "no control yet" holds only real engine commands | | a name on it left the engine |

- Expected numbers from outside the code: the review counted 37 engine commands, 14 matched, 23 missing (`research/ux-review/evidence/param-audit.json`, `.commands`). After this slice: all 37 are linked or listed.
- `scripts/controls-doc.mjs:223` prints the engine's name in the column "In the engine today". Regenerate `docs/design/controls.md`.
- Edge: `controls` may import `data` (type only, the generated file). Write it into `UI_LAYERS` in `scripts/layers.mjs` first. If the lead rules the edge out: option C.
- Land this first and fast. Five other tickets add entries to this file (`lanes.md`, change 13).

## Slice 2: `Controls`

### Request and answer

| The app sends | Patch state | The engine answers |
|---|---|---|
| `Controls { fixture: 3 }` | fixture 3 is patched | `Controls { fixture: 3, cells, channels }` |
| `Controls { fixture: 9 }` | no fixture 9 | `Refused { reason: NoSuchFixture }`, nothing changed |
| `Controls { fixture: 3 }` while an edit of the patch waits | the edit is not applied yet | the answer of the patch in the newest picture. The next `Changed` carries `patch`, and the app asks again |
| anything | the engine is stopping | `Stopping` |

It is answered like `Fixture` today: from the picture's patch, off the tick, no queue (`crates/engine-server/src/lib.rs:687-712`). It never reaches the tick.

### Four kinds of control

AGENTS.md has the rule in one sentence: a colour picker where channels form a colour, an X/Y pad for pan and tilt, named ranges as buttons, faders otherwise. The message has exactly these four kinds. The rig's compounds map onto them:

| The rig has (`rig::channels::Shape`) | The message says | The screen draws |
|---|---|---|
| `Rgb`, `Rgbw`, `Rgba`, `Cmy`, `Components` of colour roles | `Colour { parts }`: each part is a role (red, warm white, UV, cyan, hue) and its value | a colour picker, plus one fader for each part that the picker cannot reach |
| `Xy` | `Position { pan, tilt, degrees }` | an X/Y pad |
| `Slot` | `Choice { label, channel, choices }`: each choice has a label, its byte and, for a variable band, the limits of the band | buttons, with a slider inside a band |
| a `Word`, or a `Byte`, that no row above uses | `Level { label, does, value }` | a fader |

| Rule | Why |
|---|---|
| Every channel is in exactly one control. The fine half of a pair is part of its word | no control twice on screen, none missing |
| A value is a channel, or a coarse and fine pair as one word | as the engine mixes it |
| Colour is a list of parts, never a fixed set | #393 adds a second white and 5+ emitters. The message does not change when it lands |
| Controls come grouped by cell: the fixture's own first, then each cell | plain words: cell, not head |
| `channels` lists every channel of the mode with its name, function, rest, dark, fade or jump, latest or highest, what it follows, travel, pair partner | the DMX screen and Patch show the rules. This is the "Patch pages" read of `docs/design/channel-model.md:390`, built early |
| Numbers are absolute channels of the engine | the same numbers `SetChannel` takes |
| A control says whether it is **guarded**: strobe, haze, sound, macro, reset | AGENTS.md: these never move unless a look or a hand sets them. One rule, in Rust: the step editor (#397) and the controller (#404) then agree. From the channel's function and the kind of fixture, never from a model name |

### Module edges

| Edge | Today | Design |
|---|---|---|
| `engine-server` to `rig` | not allowed. The server holds the patch through `engine::Patch` | **new edge**, written in `scripts/layers.mjs` first. The server calls one new method, `Patch::lowered(fixture)`, and translates |
| `wire` to `rig` | not allowed | stays forbidden. `wire` gets its own plain types in a new file `crates/wire/src/controls.rs`, as it has for the library |
| where the translation lives | | new file `crates/engine-server/src/controls.rs`: a calculation, `Lowered` and the mode in, the four kinds out. Table tested without an engine |
| `engine-core` | | no change. `Patched` does not grow: the core knows no light |

Rejected: serde on the rig's own types and `wire` re-exporting them. The app message would then change each time lane A reshapes `Shape`, and #393 does that.

### Expected answers, from outside the code

| What | Source |
|---|---|
| The controls of the owner's five fixtures, every mode | the maker's DMX chart in each manual, written by hand into the test table with the page. Files: `research/rig-viz/fixtures/` |
| One row I can give now | Eurolite LED IP PIX Strobe Frost, 7 channels: red, green, blue, warm white, cold white, strobe, frost. Expected: one `Colour` with five parts (four until #393 lands, and the test says so), a strobe control, one `Level` for frost |
| Which tool QLC+ shows for the same file | open the `.qxf` in QLC+: colour tool, position tool, and the capability list. A second opinion on colour, position and choice |
| Bytes | the end-to-end test patches a garage fixture on a real engine, asks `Controls`, sets one channel the answer names with `SetChannel`, and reads that byte on the DMX output |
| Corpus | all 1,782 QLC+ files lower and translate with every channel in exactly one control. A property, checked over the corpus at `../qlcplus/resources/fixtures` |

### The API version and the doc

- This slice changes the app messages, so it takes the next version number after #399's.
- `docs/design/channel-model.md:365` names the future cut "API v12". Version 12 is today's wire. Rename the section to "The channel API" and add the rule: the number rises with every landing that changes the app messages, and the cut (#253) takes the next one. Fix the anchors at `:47` and `:51`, and `health_on_the_wire.rs:1076` (it asserts 12).

## Slice 3: one table for the kind of a command

Today each of the 37 commands is listed in `Project::update` (`crates/engine-core/src/project.rs:233-433`), in `engine::edits` (`crates/engine/src/lib.rs:122-162`), and in `Press::of` and `is_edit` (`crates/engine-server/src/lib.rs:716-723, 803-842`).

| Kind | Meaning | Commands (37) |
|---|---|---|
| `Edit` | changes what the show file keeps. Prepared off the front | Patch, PatchStrip, Move, Unpatch, Rename, SetGroup, RemoveGroup, PutStep, PutPattern, PutSequence, RemoveLook, SetMixRules |
| `Output` | sets up an output, may wait for a device | SetOutput, RemoveOutput, SetAcceptableDelay |
| `Hold` | a hand takes something | SetIntensity, SetColour, SetProperty, UpdateGrab |
| `Release` | a hand lets go | EndGrab, ReleaseIntensity, ReleaseColour, ReleaseProperty, ReleaseAll |
| `Free` | everything else: in the very next frame, keeps no history | the other 13 |

| Option | How | Verdict |
|---|---|---|
| A. `Command::kind()` (recommended) | one exhaustive match beside the enum in `engine-core`. `edits`, `is_edit` and `Press::of` read it and lose their own lists | a new command: the enum, its kind, its arm in `update`, all in one crate, plus the code that does the work. No byte on the wire changes |
| B. Nest the commands by family | `Command::Patch(PatchCommand)` and so on, so the 30 pass-through arms of `update` go too | changes the JSON of every command. `engine-core` has no `alloc`, so serde's untagged enums are out. This is #253's cut, not this ticket's |
| C. A macro that writes the flat list from the families | | hides the command list behind a macro. #253 rewrites that list one ticket later |

- The table above is the test: one case per command, 37 rows. The expected kind comes from `docs/engine.md` (command rows) and theory idea 8: an edit is undoable project state, a press is performance.
- Behaviour must not change. Every existing test stays green untouched.
- This slice holds four hot files alone (`lanes.md`). No other ticket adds a command while it runs.
- It touches `engine-core`, so the plan goes to the planner. It adds nothing on the tick: `kind()` is read off the tick only.

## Slices

| # | Slice | Dark or on | Proves | Order |
|---|---|---|---|---|
| 1 | Commands linked both ways | on (catalog and docs) | 37 of 37 engine commands accounted for | first, any time |
| 2 | `Controls` on the wire | dark: no screen asks yet | a real fixture's controls match the maker's chart, and a named channel drives its DMX byte | after #399 landed |
| 3 | `Command::kind()` | on, no behaviour change | 37 rows, all old tests green | any time nobody adds a command |

## Risks

| Risk | What to do |
|---|---|
| A pixel strip has thousands of cells: the answer could be megabytes | Decide in the plan, before the types are written. Proposal: a run of cells with the same controls is one row with `count` and `stride`. Check what `Patch::mode()` gives for a strip from `PatchStrip` |
| #393 or #395 lands while slice 2 is in work and reshapes `Shape` | only `engine-server/src/controls.rs` follows. The corpus property catches a channel left without a control |
| Slice 2 lands before #393: the second white is still dropped | say so in the test for the Eurolite, with the issue number, and flip it in #393 |
| The catalog list and the engine drift again | slice 1 makes that a compile error or a red test |
| `Controls` gets mistaken for the write side | out of scope: typed grabs and looks in refs are #253. This ticket reads only |
