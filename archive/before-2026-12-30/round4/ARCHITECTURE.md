# The architecture that carries the mockup

29 December 2026, code as at 4763423a. Made from needs.md, facts.md, axiomatic.md, ousterhout.md and grokking.md, and repaired after 3 attacks (attack-changes.md, attack-live.md, attack-code.md, see part 9). The owner has not confirmed the requirements yet.
Marks: **ran** = one of us ran it. **read** = read at the line. **estimate** = calculated. D1 = decided by information. D2 = decided by building it thin first. D3 = taken for now, with what proves it wrong.
Short names: `core` = crates/engine-core/src, `rig`, `stacks` = crates/cue-stacks/src, `engine` = crates/engine/src, `server` = crates/engine-server/src, `wire`, `ui` = ui/src. The experiments are in `lead/`, `attack/`, `attack-code/` and `repair/`.

**The answer.** The part that sends light is good and stays. The parts around it have 1 fault: the show has no form of its own. It is cut into lists, in the form that the output thread, the file, the message and the screen each needed. So the work is not a new engine. It is 1 show made of things, 1 form for values, 5 calculations that everybody uses, and 1 small fabric in the window. That is 8 pieces of work.

## 1. The architecture on 1 page

```mermaid
flowchart TB
  W["Widgets<br/>1 file and 1 row each"] -->|12 names| F["Fabric<br/>grid, selection, held thing, actions"]
  F -->|requests| D
  C["Controllers, keys, a second client"] -->|the same acts| D
  D["Desk<br/>1 entrance: steps, selection, open page, devices"] -->|after, compare| S["Show<br/>things with an id"]
  S -->|its values| V["Values<br/>what the operator meant, to channels"]
  V --> P["Plans"]
  D -->|handover| T["Output thread<br/>the live state"]
  P --> T
  P --> R["Preview threads<br/>live states of their own"]
  T -->|calls| L["Light<br/>1 calculation"]
  R -->|calls| L
  T --> O["Outputs"]
  R -->|pictures| D
```

| Part | What only this part knows | Where | Today |
|---|---|---|---|
| **Show** | The things, their ids, the rule of each kind of thing, what uses what, what is severe, the form of the file | New crate `show`. A calculation | Spread over 4 crates. The rules of fixtures, groups and palettes are in `rig` |
| **Values** | What a value means, who wins in 1 list, how each type of fixture gives it, what gets lost | The form in `show`, the way to channels in `rig` | There, by number and in 9 forms (ousterhout.md, part 2) |
| **Light** | How plays, cues, FX, layers, fades and the hand join to 1 frame | New file `stacks/light.rs`. A calculation | Private in engine/tick.rs |
| **Output thread** | The live state, the order of events in 1 turn, the time | engine/tick.rs, lane.rs | Stays |
| **Preview threads** | Which previews somebody looks at, when each one gets its turn, and which script does not answer | New file `engine/preview.rs` | Missing |
| **Desk** | Steps, the accepted show, the selection, the open page, what a press means, what a client watches, what the output thread must get after a change | `engine/front.rs` and `server` | There, with 136 commands and 57 fields |
| **Devices** | How a device is found, opened, lost, and if it answers | `server`, `midi`, `outputs`, `beat-input` | There, in 5 forms |
| **Fabric** | The grid, the held thing, the table of widgets and of actions, the keys, the socket | New folder `ui/src/fabric/` | Missing |
| **Widgets** | How 1 kind of thing looks | `ui/src/widgets/` | 45 files of the layer `view` that import each other |

**5 calculations do the work.** Each one takes values, gives a value, and needs no thread, clock or file.

| Calculation | Who uses it |
|---|---|
| `after(desk, edits)`: the new show and hand, or why not | Each change, the question before a change, import, Undo, Reject |
| `handover(desk, desk, what plays)`: what the output thread must get, or why there is no room | Each change, Undo, Reject. The question asks it and throws the result away |
| `compare(desk, desk)`: what is different, thing by thing | Changes with Was and Now, the steps, "used by", messages to the windows |
| `lower(values, rig, room)`: the meaning as channels | Each cue, the hand, palettes, FX, preview |
| `light(plans, live state, pictures)`: 1 frame | The outputs, the preview, small pictures, a group with no fixture |

`handover` is not new. `Sender::publish` (engine/front.rs:4346) and `Base::back_to` (engine/front/undo.rs:162) do this work today, and `back_to` already goes to any older show (**read**).

**1 direction between the crates:** `core` and `fixture-library`, then `show` (data and rules), then `rig` (channels), then `cue-stacks` (plans and light), then `engine`, then `engine-server`. Each one knows only those before it. `show-file` stays only as the reader of version 1: it needs `rig` (crates/show-file/Cargo.toml, **read**), and it gives records of `show`.

**What may never cross a border**
- No word of a screen goes into `crates/`: no layout, widget, page of a view, key or text.
- No rule of the show goes into `ui/`. The window asks.
- The output thread gets plans and acts only. Never a show, an edit, a question or a preview.
- A preview shares nothing with the output thread that can change. It never takes a place of a script of the stage, and it never runs a script on the thread of the other previews.
- No widget imports another widget. No widget sends a request by itself.
- Nobody repairs a reference. A thing has an id for its full life, and a new name changes 1 record.
- Nobody keeps a changed copy of the show. An older show is a pointer to a value.
- No long work under the lock of the front: `compare`, `ask` and a compile run on a worker.
- Blackout, the Grand Master and Release work when a widget or a layout has a fault.

## 2. The contracts

**A thing**
```rust
struct Ref { kind: Kind, id: u32, part: Option<u16> }   // part: a head of a fixture, or a place in a group
enum Kind { Fixture, Type, Group, Palette, Stack, Cue, Page, Cell, Song, Phase, SongCue, Take, Output, Input, Control, Room, RoomPart, Screen, Hand }
struct Show { things: Map<(Kind, u32), Arc<Record>>, order: Map<Kind, Vec<u32>> }
struct Desk { show: Arc<Show>, hand: Arc<Hand>, accepted: Arc<Show>, next_id: u32 }   // Undo never gives next_id back, so an id is never used again
```
1 record for each thing, and it is the same in the show, in the file and in a message. **All that he can select, drag, compare or reject is a thing with an id**, also when it stands in another one: a cell in a page, a cue in a cue stack, a phase and a cue in a song, a truss in the room. The new fields for the mockup:

| Record | New fields |
|---|---|
| Group | `stands_for { kind, columns, rows }`, and its grid. The group All is always there |
| Cue | An id, and `next`: Go, or the Hold that it has today (core/api.rs:1051). The name is the `note` of today. A cue stack has the order of its cues and settings, and no list of values |
| Cell | `{ page, at: [column, row, columns, rows], holds }`. So a cue stack is on 0, 1 or more pages, each time with its own press |
| Control | `{ input, control, holds, leds }` of a controller |
| `holds`, 1 type for cells and controls | `{ what: Function, press, held, playback, start }`. These 4 are on the button of the cue stack today (core/api.rs:1729) |
| Fixture | `place { on, at, turn }`, or none for "No place yet". `on` is the id of a truss |
| RoomPart | A truss, a wall or a booth |
| Phase, SongCue, Take | Records with the id of their song |
| Palette | `kind`: Colour, Position, Beam or FX, and its Values. A stored FX is a palette |
| Output, Input | `name`, `device`, an address that can be empty |
| Cue stack | `colour` can be empty: then it comes from the light. It stays in the engine, because the LED of a pad shows it with no window |
| Screen | `{ name, data }`. `data` is text that the engine never reads: layouts, the dock, favourites, all that only a window needs |
| Each kind | `gone`: he removed it and something still uses it. The record goes when nothing uses it |

**What `gone` means for each kind.** A thing that is gone holds no address, no cell and no universe. Reject takes the mark away through `after`, so the normal check of the place gives its reason when the place is not free.

| Kind | Does it still give light | What ends |
|---|---|---|
| Fixture | No. Its channels go to rest, as after a removal today | Its address is free at once |
| Group, palette | Yes, through its users: they keep the values that they had | Nothing. He cannot select it for something new |
| Cue stack | Its play ends as with a press on Stop. It cannot start | Its cells are empty, and its controls do nothing |
| Cue | A play that shows it goes on, as after a removal today | It is in no order |
| Output, input | No | The device is closed, and its universes are free |

**Values**: 1 form for the hand, a cue, a palette, and a group with no fixture
```rust
struct Values { set: Vec<Row>, fx: Vec<FxRow> }                   // the FX are layers over the values, as today
struct Row   { on: On, what: What }
struct FxRow { key: u32, on: On, fx: Own(Fx) | Stored(id) | NoFx }   // the key stays when he changes the FX, so the FX does not start again
type On = Vec<Ref>;                                               // several fixtures or groups are 1 row of places. Empty: each light that no other row names
enum What {
  Amount   { control, from, to, fan },                            // 1 number: from = to. "20 to 80" stays a spread
  Colour   (Rgb),
  Position { Angles { pan, tilt } | Point { x, y, z }, fan },     // a point stays in the room when the truss moves
  Choice   { control, is: Gobo { picture, wheel, slot } | Colour | Prism(faces) | Named(text) | Open, amount },
  Palette  (id),  Raw { channel, value },
}
struct Fx    { layers: Vec<Layer>, drives: Vec<Drive>, white, grid }
struct Layer { draws: Shape | Script { file, settings }, colours, invert, background, order, direction, speed, per, times, size, spread, turn, mirror, offset, on_beat, join, level }
enum Drive   { Colour, Amount { control, from, to, by: Brightness | Red | Green | Blue }, PanTilt }
```
- **Who wins:** in 1 list the later one wins, for each property. `put` takes away what the new one covers fully. A colour also takes away the FX that drives the colour there. Today a value of a single head wins over each group, also when the group came later (rig/patch.rs:1972, **read**). So the reader of an old show puts the heads after the groups, and the light stays equal.
- **An empty `On`** is the "each other head" of a position palette today (rig/patch.rs:341). A colour palette has only this row.
- **A gobo has 1 rule.** When the wheel and slot of this fixture show this picture, take them. Else take the first slot with this picture. Else the value is in `Lost`. A gobo with no picture is only a wheel and a slot, as today. So slots with no picture (478) and slots with a picture that comes 2 times (483) stay correct (**ran**, attack-live.md). When an old value of a group has different pictures on 2 types, the reader stores no picture, and the light stays equal.
- **It carries less than it sounds:** for 2 types of fixtures by chance, the second one has 6.6 % of the gobos of the first one (**ran**, `attack-code/gobos.txt`). So `Lost` with the names is as important as the search.
- **1 rule for FX (HUE Scripts and shapes): first a picture, then a mapping by meaning.** The layers give 1 picture over the places of `On`: 3 numbers for each place, or 2 for a movement. 1 group gives its own grid of rows and columns, and a free selection gives 1 row in its order, or the `grid` that he arranged. `drives` says what these numbers move, also several at 1 time, for example Amber and UV, or red to the zoom and blue to the iris. Then `lower` does the rest, as for each other value. So a control that a cue can set is a control that an FX can drive, with no case for White, UV, Zoom or Strobe.
- The join is ready for it: `FxJoin::of` already works on 1 number (core/api.rs:309), and only 2 kinds of target stop it, `Shows::Colour` and `Shows::Intensity` (rig/fields.rs:77). `Shows::Amount(control)` takes the place of the second one.
- **A control has a list of ranges, each with its own amount or none.** Today `Moves` is 1 band or steps, never both, and a control keeps 1 number (core/model/controls.rs:154). 541 of 1,308 types have 2 or more ranges that strobe (**ran**, `attack-code/strobe.txt`). So Strobe, and an FX that drives it, need this change first. The 32 places for controls are also too few: 24 are in use.
- An old show reads as it was: `Colour` stays, and `Brightness` becomes `Amount { Intensity, 0, 100, Brightness }`.

```rust
fn lower(&Values, &Rig, &Room) -> (Words, Vec<Lost>);             // Lost: "Gobo 6 is not on this type", with the fixture
fn choices(&[Ref], &Rig, &Values) -> Vec<Control>;                // each control 1 time, its ranges with names and pictures, "mixed", 3 of 4 have it
```

**The light of 1 frame**
```rust
struct Plans;                             // what the show gives a frame: the field table and the plan of each play
struct Live;                              // all that a frame reads and changes: the time, plays, levels, live settings, fades, places of the FX, the output at the last press. 1 for the stage, 1 for each preview
struct Frame;                             // what a frame gives: the channels, and which play gave each one
trait Scripts { fn ask(..); fn shown(place) -> &Cells; }          // the stage and a preview have threads of their own behind it
trait Measure { fn begins(work); fn ends(work); }                 // tick.rs reads the clock here. A preview passes ()
fn light(&Plans, &mut Live, raw, (&mut Scripts, &mut Measure), out: &mut Frame);   // allocates nothing, copies nothing. raw: the channels that somebody holds by hand
```

**A change of the show**
```rust
enum Edit { Put(New, Kind, Fields), Set(Ref, Fields), Remove(Ref), Order(Ref, before), Do(Deed) }   // Set has only the fields that he changed
enum Deed { Hand(Values), LetGo(On), Record(where), Update(where), Patch, Move, Copy, PointAt, Place, Fill, Import, Take }   // acts with a rule of their own
fn after(&Desk, &[Edit], &Now, &Library) -> Result<Desk, Why>;    // all edits or none. Now: what the lights show at the press. Only Record reads it
fn handover(was: &Desk, now: &Desk, &Playing) -> Result<Chunk, Why>;   // new plans, the place of each play that runs, and what the hand lets go, in 1 chunk
fn compare(was: &Desk, now: &Desk) -> Vec<Change>;                // Change { thing, fields, was, now, used_by, severe }
fn give_back(now: &Desk, was: &Desk, &[(Ref, Fields)]) -> Result<Desk, Why>;   // makes edits and calls `after`. Accept is the same call with the accepted show as `now`
struct Step { changes: Vec<Change>, accepted: Option<Arc<Show>>, did: Did, who: Client, gesture }   // did is data ("Record", the thing). The words are in the window
```
- **`New(1)` is a name for this change only.** A later edit of the same change can use it. So a new cue stack with a cue on a cell is 1 change and 1 step.
- **A step keeps only what it changed.** Undo gives back these fields and nothing else. A field that a later step changed stays, and the answer says so. A step that accepts also keeps the accepted show of before.
- **A gesture belongs to 1 hand** (a window, a controller). It stays open until this hand does something else, and it joins its own step, also when another step came after it. A fader has no "up" (midi/profile.rs:145), and this rule needs none. Without it, 2 hands that move at 1 time fill the 50 steps in 1 second (engine/front/undo.rs:9, :240, **read**).

**1 rule for the values of the Programmer**
- Each value and each Release is a `change` with a step, also from a controller. Release exists 1 time.
- An edit says what it reads: the show, the hand, or both. Only that must still be the newest one when the front takes it. So a fader that moves never makes an edit of the show old. Today an edit is refused after 3 tries (server/lib.rs:3069, **read**).
- A change that has only values of the hand goes to the output as a press, as today. It never waits for a worker.
- `change` and `undo` have an optional `fade`, as Release and the palettes have today (wire/programmer.rs:88 to :117).
- Undo changes the hand only when the step changed it. So a blinder that he released never comes back with the Undo of a name.

**Requests of a client** (window, controller, second client)
```ts
{ show, ago, request }                              // around each request 1 time: the show that he saw, and how long ago he pressed
{ change: { edits, did, gesture, fade?, quiet? } }  ->  { made: Ref[] } | { why, edit, at }     // quiet: no step. Only for a Screen, for example a panel that he opens
{ ask: { edits, full } }                            ->  { changes: Change[] } | { why, edit, at }   // nothing is kept. full: also `handover`
{ undo: { only?: Kind, fade? } } | { redo }         ->  { did, changed: Ref[] }                 // so the window can go to the place
{ accept: [Ref, Fields][] } | { reject: [Ref, Fields][] }
{ act: Function, how: "down" | "up" | { to: number } | { by: number } }
{ select: { refs, how: "only" | "add" | "remove" } }
{ watch: Topic[] }                                  // all that is on this screen now. The new list replaces the old one
{ took: number }                                    // the window took this message. The next picture comes after it, and it is the sign of life
type Topic = { id, light: Ref | Values | "output", at: "now" | number[], over: "nothing" | "stage", moves: boolean, detail: "colours" | "heads" }
           | { id, choices: Ref[] | "selection" } | { id, levels: universe } | { id, heard: device }
type Function = Ref | { cell_here: at } | { level: of } | { setting: { of, name } } | { faders_set: what } | "Go" | "Back" | "Stop" | "Stop all" | "Release" | "Blackout" | "Tap" | "Play" | "Record live" | "Highlight" | "Find" | "Test" | "Lock"
```
- **A topic has an id.** The same id with other values keeps its clock and its script, so each setting changes the preview at once. The engine has this rule for the stage already: `goes_on` (engine/fx_lane.rs:712, **read**).
- `at` with a list of times gives the light of a song at these times, for the colours of the waveform and for a widget that looks ahead. `over: "stage"` shows a button on top of what plays now.
- **`detail`:** a small picture gets a few colours, and only a large one gets the heads. 64 pictures with all heads are 349 KB each time, so 21 MB in a second (**ran** in Node, attack-live.md).
- **A function that changes the show or the hand is a `change` with a step,** also from a pad: a palette, Release. All others are live and have no step.
- **A `Ref` to a page shows this page, and a `Ref` to a cell presses this cell,** so the engine knows which of 2 cells he pressed. `cell_here` is the place on the open page.
- **A live setting** is the size, the speed or a value of a script on a fader while the FX plays. The live state keeps it and `light` reads it. It ends with the play, and Update stores it (D3).
- `faders_set` says what the faders of a controller set now, for example the colour. It is a state of the controller, with a light on its pad. It takes the place of `Attribute` and of the question for the layout "Programmer".
- The server knows who sends: each connection is a `Hand` today (engine/front.rs:2316). So no request has a name in it, and the step stores the client.
- Questions for facts stay as they are: Why, Search, Channel history, Doctor, Load, the list of scripts, New, Open and Save.

**Messages to a client**
```ts
{ things: Record[], removed: Ref[] }        // all at the start, then only those that changed
{ live: { plays, masters, settings, beat, pages, selection, faders_set, lock, undo, redo, waiting, devices, songs } }   // only the fields that changed
{ light: { of, at, heads | colours, pictures, sound, no_place } }   // no_place: an FX that has no free place on the stage. sound: "simulated" when no input runs
{ choices: { of, controls } }               // the ranges 1 time, then only the values
{ levels } | { heard: { control, value, does } }
```
- `live.pages`: the page that is open, 1 for the desk (a window and its controller), as today. A second controller can keep a page of its own. The act is a `Ref` to a page.
- Inside the server 1 snapshot stays: the show, the live state and the frame of the same moment. Record live, Doctor, Why, the controller and Update read it today as `Picture` (146 lines in 15 files, **ran**, look.py). Only the message goes.

**Devices**
```rust
struct Device { id, kind, name, address, state: Found | Opening | Answers | Silent | Lost, used_by: Option<Ref> }
fn wishes(&Show) -> Vec<Wish>;   fn steps(&[Wish], &[Device]) -> Vec<Open | Close | Reroute>;    // calculations. 1 loop does the steps
```
A controller with displays or endless knobs is 1 more client over the API. It gets names from `things`, pictures from `light`, and sends `{ by }`.

**The fabric.** A widget knows these 12 names and the kit, and nothing else.
```ts
all(kind)  get(ref)  live()  light(topic)  choices(refs)     // the fabric watches while a widget reads it
selected(kind)  select(refs, how)                // 1 selection of things for each kind
hold(ref, event)  target(element, { takes, spotAt, edits })   // drag, P and a press, double press, Enter, a free place first. The reason comes from `ask`
change(edits, { did, gesture })                  // each field, slider, colour and name in place
act(action, refs)  file(kind)                    // `file` opens the selector of macOS
WIDGETS: { name, view, least }    ACTIONS: { name, key, on, edits or act }    LAYOUTS: { columns, rows, widgets: [{ widget, at, closed }] }
```
- **Blackout, the Grand Master and Release always work.** They are widgets of the dock that he can move and not remove, as the owner ordered. The fabric gives the guarantee: each widget has its own border for errors, data that the window cannot read opens the dock from the code and leaves the stored one as it is, and the key of Blackout belongs to the fabric and to no widget.

## 3. Where the views disagreed, and what the attacks changed

| Question | The views | Choice and reason |
|---|---|---|
| Who wins in 1 cue | Mockup and all 3: the smallest group, so old shows change | **The later press wins, as the engine does today between groups.** D1, **ran** (`lead/who-wins.txt`): with groups inside each other, 0 of 160,000 lights are different from the mockup. With groups that overlap in part, 5 % are different, and there the mockup ignores the last press. When a fixture comes into a group later, 1 % are different |
| Where Light is | `engine`, or `cue-stacks` | `cue-stacks`. D1: the layer check forbids clocks and threads there. Today the code reads the clock 6 times inside the calculation (engine/tick.rs:2089 to 2189). grokking.md also ran this crate as WebAssembly in Node: 500 of 500 frames were equal |
| Scripts in a preview | No more threads, or threads of their own | **A few threads of their own,** in the pattern of `fx_lane`, with no real-time priority and a stated size of the stack. The previews with no script have 1 thread. D1, **ran** (`attack/run.txt`): 64 scripts on 1 thread need 188 ms for each round at 64 x 32, and a script that sorts a large list draws for 1 s with no limit that stops it. My first version was wrong here. A script that does not answer loses its place, and its picture says so. Only the picture under the mouse and the large preview move. What plays shows the picture of the stage and is not drawn again |
| The FX of the hand | 1 play above High beside the grabs | **The hand is 1 play made from its Values, above High.** D1 that values and FX must be in the same play, **ran**: with the grab of today the head stands still (1 picture of 8, `attack-code/hand-fx.txt`). With the position and the Circle in 1 play it moves around the position (8 of 8, `repair/same-play.txt`). D2 for the speed: a value then compiles a plan, 67 µs in the Garage and 594 ms with 10,000 PARs (facts.md). When this is too slow, only the lights with an FX of the hand go into the play, and the grabs stay for the others |
| Places for FX | 8 for the full stage | 8 is too few: each layer takes 1 place, and with 8 on the stage the next Go is refused (**ran**, `NoFreeFx`, `repair/same-play.txt`). First measure a frame with 16 and with 32 places (D2). Then the rule (D3, for the owner): Go is never refused for this. The FX with no place shows the values below it, and the desk says so |
| Preview in the window or the engine | Engine, or free | Engine. D1: 62 µs against 139 µs, and the window needs no copy of the show |
| The show in a new crate, or in `cue-stacks` | Both | New crate `show`. D1: the output thread never reads `Command`, `SavedCue` or `CueValues` (**read**), so the rule "no heap" is not for them. That rule is why a cue has 24 KB and at most 64 fixtures with their own values |
| Edits by thing, or more commands | Commands, things, or both | By thing for the show, by act for what is live. D1 for speed: 1 general `set` and `compare` served 3 kinds of records, 48 µs and 122 µs with 500 fixtures and 200 cue stacks (**ran**, `lead/show-value.txt`, a model and not the real records). D2 for the cost of a change: see the gates in part 4 |
| Repair references, or not | Rename, repair, or give back | Never repair. `gone` in the record keeps the values of its users. Reject of a type changes no cue, because a cue has meanings |
| What a client gets | All, only topics, or things that changed | All records that changed go to each client, because they are small. Only heavy live data is watched: light, levels, choices, messages of a device |
| Where the selection and the open page are | Engine, or server | `server`, 1 for the desk and its controller. The window may send a list of refs, because only it knows the order on the screen. This needs 1 exception in design/RULES.md, rule 5. D3: wrong when 2 operators work at 1 time |
| Devices: a list only, or a loop | List, or wish and fact | The loop, before Changes. D1: today Undo of an output waits for its device (engine/front/undo.rs:263). The handoff of a lane stays (engine/cutover.rs) |
| Fabric first, or last | First, or last | Both, see the order below. Its contract is fixed first, so the inside can change later |

## 4. The 8 pieces, in the order that the matrix forces

**The reference (the owner, 30 December 2026): "I can't say the old engine was doing everything 100% correctly, so that's not the reference."** So "equal frames" below is a search for differences and no proof. The expected values come from what the operator set, from the rules of the goal and from the fixture file, calculated outside the engine by the one who writes the test. Each frame that differs from the old engine is explained: a fault of the old one that is now repaired and has a test, or a fault of the new one. `PROMPT.md`, part Verification, has the full rule.

Rows are what the operator needs (needs.md). X = a change of this piece changes this need. The tool says **decoupled** (**ran**, `repair/matrix.txt`). The marks are judgement.

| | Light | Screens | Things | Values | Devices | Changes | Acts | Fabric |
|---|---|---|---|---|---|---|---|---|
| **Output, Preview** | X | 0 | 0 | 0 | 0 | 0 | 0 | 0 |
| **Keep what only a screen knows** | 0 | X | 0 | 0 | 0 | 0 | 0 | 0 |
| **Alone, Keep, Music** | 0 | 0 | X | 0 | 0 | 0 | 0 | 0 |
| **Meaning** | 0 | 0 | X | X | 0 | 0 | 0 | 0 |
| **Device** | 0 | 0 | X | 0 | X | 0 | 0 | 0 |
| **Undo, Answer** | X | X | X | X | X | X | 0 | 0 |
| **Act, State** | X | 0 | X | X | X | X | X | 0 |
| **Screen, Hand** | 0 | X | X | 0 | 0 | X | X | X |

(Undo, Answer) needs Light since the attacks: `ask` also says when an FX has no place.

- **2 lines of work.** Engine: Light, Screens, Things, Values, Devices, Changes, Acts. Window: Fabric starts after Screens, on the messages of today, and is finished last. Its adapter to the messages of today (about 200 lines) goes away at the end. So the owner sees new layouts early.
- **Gate 1, in Things.** Things starts with the cue stack only, all the way from the widget to the DMX values. 3 cases:
  - A field that only the show and the window use. More than 3 files (record, use, widget): repair the design first. Today a setting is in 13 files (facts.md).
  - A field that the plan uses: "Go for this cue, a Hold for the next one". Count it alone. The goal is 5 files: record, plan, playback, widget, and its test table.
  - 1 cue stack on 2 pages, with Flash on one and a fader on the other. The goal is 0 changed contracts.
- **Gate 2, in Acts.** The size of an FX that plays goes to a fader of the controller. The goal is 0 changed contracts.
- **The desk stays usable.** Until Acts is done, the engine makes the messages of today from the new show, and 1 table turns the commands of today into edits. Both go away with Acts. The table then lives on in `scripts/compare`, because the old engine still needs the old commands.
- **There already.** Commits 58153df7 to 9b7e573e: a fixture with no output, an output with any set of universes, panels with their wiring, changes of many fixtures, values for a group with no fixture, test of an output, a control for an empty cell, a cue with no light, and a trace of each message. Also good and not touched: the plays, the mixer, the clock, the script threads of the stage, the lanes of the outputs, and "prepare outside, admit under the lock".

Lines are estimates with an error of 40 %, without tests and without generated files. Together: about 9,800 new, 10,500 gone and 1,700 moved. **So the fundamentals alone save almost no lines.** "Less code" comes when the views become widgets.

**1. Light: 1 calculation for the stage and for each preview**
- Makes possible: the preview of a cue or a button, small moving pictures, cues in their colours on the timeline, pictures of the scripts.
- Changes, each in a commit of its own: (1) split "ask a script" from "take its picture", (2) 1 struct `Live` with all that a frame changes, (3) `Moment`, `run_fx`, `join_layers` and the inside of `frame` (engine/tick.rs:138 to 337, :1990 to 2238) move to `stacks/light.rs` with the types `FxFrame`, `ScriptOf` and `Version`, (4) `engine/preview.rs` with its 2 kinds of threads and the topic `light`. Gone: `FxPicture` and `Lights` as 2 ways. Focus and the turn of the prism go into `Aim` (rig/stage.rs:102).
- Proof: `npm run compare -- OLD NEW` on both rigs, each frame equal byte by byte. Browser test: the light of a preview is the light at the output after the press. With 64 previews and 1 script that does not answer, 0 bytes of the output change, and the previews with no script still move.
- Risk: the highest for the output. The load of a frame is compared too. 64 live states beside the frame did not slow it: 86 µs against 87 µs (**ran**, `attack/beside/run.txt`, 1 cue, no FX, no real-time priority).
- Lines: 850 new, 250 gone, 460 moved.

**2. Screens: the engine keeps them and does not read them**
- Makes possible: each grid, the dock, 1 widget 2 times, free names, a new widget with no change in Rust.
- Changes: `View`, `Regions`, `Draws`, `StoredLayout`, `BUILT_IN` (core/api.rs:1932 to 2265), 5 commands with `KeepLayout`, and the question for "Programmer" go. New: `Screen { name, data }`, and `faders_set`. **The open page stays:** `ShowPlace` (wire/lib.rs:338) loses its layout and becomes the act "show this page" with `live.pages`. Without it the controller does not know its page (server/controller.rs:78, :130).
- Proof: over the API, a screen of 48 x 2 with an unknown widget 2 times comes back equal after Save, Open and Undo. A check finds no name of a layout in `crates/`.
- Risk: none for frames. 3 tests say "While the layout Programmer shows" or use the attribute (exec-grid.spec.ts:4672, :4857, :5076). They are written again from the concept, and the other controller tests stay green. Old layouts are read 1 time into the new form.
- Lines: 250 new, 650 gone.

**3. Things: 1 show, each thing with an id**
- Makes possible: start anywhere. A cue stack on no page or on 2, an output with a name, what a group stands for, trusses, own types, a mapping that never breaks, songs in Undo, a selection of cues of a song.
- Changes: new crate `show` with the records. **`rig::Patch` is split first, in a commit of its own:** its rules for fixtures, groups, palettes and places (about 1,250 of 2,900 function lines, estimate) move to `show`, and the way to channels stays in `rig`. `handover` grows out of `Base::back_to` and `Sender::publish`, so each edit of the new show reaches the output in 1 way. The song list of the server (server/songs.rs:71) goes into the show. Gone: `NameChange`, 8 lists for the settings of a cue stack, the button that each cue stack needs (stacks/lib.rs:1187), about 50 constants for room in bytes, palettes by place in the list.
- Proof: each old show opens and gives the same frames on both rigs. Save, Open, Save is equal. With a full page, Record works (today it is refused). A new name of a group changes exactly 1 record.
- Risk: medium. The plans come from new data, and the thread gets the same plans. The file has a new version, and the app of last year refuses it (show-file/src/lib.rs:1826). So Save says it, and the old file stays beside the new one until he removes it.
- Lines: 1,700 new, 2,300 gone, 1,250 moved.

- **Changed on 30 December, after reading the code at 4df9829d** (`harness/out/b4/brief-things.md`, part 7). These lines win over the text above:
  - The cue stack goes first, and the split of `rig::Patch` comes after Gate 1. A cue stack uses the patch only to compile, so the split helps no case of the gate.
  - Each kind has its own counter for ids. A cue stack is `u16` in 174 lines, down to the tick, and 1 counter for all kinds uses these numbers up.
  - The order of the cues is only in `order`, and a cue has the id of its cue stack.
  - The settings of the show are 1 record. A phase has no record, because it is calculated from the analysis.
  - Palettes become records in Values. Outputs, inputs and controls become records in Devices. Else each of them is written 2 times.
  - The values in a cue keep the form of today until Values. So "a new name of a group changes exactly 1 record" is proven there.
  - The file reserves no room in bytes any more. A show above 64 MB is not saved, and the desk says so.
  - Gate 1, case 2 can need 6 files: the front keeps its own copy of the active cue until Values.

**4. Values: what the operator meant**
- **Changed on 30 December, after reading the code at 529dc7aa** (`harness/out/b4/brief-values.md`, parts 3 and 7). These lines win over the text below and over part 2 and part 3:
  - The hand is not a play. With 2 Go on 1 cue stack, the second one ends the first fade at once (**ran**), so a value would end the fade of another one. Each row of the hand is 1 entry of the mixer with its own fade, and all FX of the hand share 1 more.
  - A spread is a second value on the row (`to`), for an amount, a colour and a position. `part` of a `Ref` is `u32`: 0 is the light of the fixture itself, and on a panel it is 1 + row x 1,024 + column.
  - Each layer goes to the number of its drive first, and then `FxJoin::of` joins the layers, as today.
  - The controls keep their 32 places: 24 are in use, and this piece needs 6 more.
- Makes possible: choices by picture and name, "mixed", the same gobo on another type, spread and fan, FX and "No FX" in the hand, stored FX, HUE Scripts on each group and each combination of channels, a point in the room, more than 64 values in a cue, "what the cues lose".
- Changes, in this order: (1) measure the hand as a play, and a frame with 16 and 32 places for FX, (2) `Values`, `lower` and `choices` in `rig`, (3) a control with a list of ranges, from Values to `ControlTake` and `Words`, (4) `Shows::Amount(control)` in the layers, (5) the hand as a play. A group with no fixture gets heads for the preview threads only, in a `Patch` of their own. Gone: `CueEntry`, `CueGroupEntry`, `CueValues`, the gobo as only a slot, the guess of the group (rig/patch.rs `group_entries`), each repair of a cue after a change of type, 2 sets of commands for palettes, `Attribute` and "the page of Channels" (wire/programmer.rs:17), and most of `grabs.rs` (1,276 lines) when the hand is a play for all values.
- Proof: 1 colour, 1 amount, 1 position and 1 script on a group with 10 types: the DMX values are correct. 1 gobo: correct on each type that has it, and a name in `Lost` for each other one. 1 shutter with open, strobe, pulse and random. 1 script that drives Amber and UV moves only these channels. A position, then a Circle in the hand: the head moves. After Record, no byte changes. Each shipped type with each gobo slot, old form against new.
- Risk: high for the hand, because it is on the way to the output. Medium for old shows. compare proves the garage and the theatre rig, but both have no cue with a gobo (**ran**), so 1 old show with gobos on 2 types comes into compare. Both file changes (Things and Values) go out as 1 version.
- Lines: 2,300 new, 1,200 gone, and up to 1,000 more when the hand is a play for all values.

**5. Devices: 1 list, and a loop that makes it true**
- Makes possible: 2 controllers of 1 kind, an unknown controller, "found and not in use", "No answer from", a name, an output with no address, Undo of an output at once.
- Changes: 1 list in `server` takes the place of the number of adapters, the list of addresses, 1 controller (server/controller.rs:46), the audio name and VirtualDJ. An output in the show is a wish. `opening.rs` works for the loop and not for an edit. `midi` opens each port.
- Proof: 2 virtual controllers with 1 profile do 2 different things. Pull and plug while a show plays: 0 bytes change at the other outputs, and 0 records change.
- Risk: high for the output that changes, low for the others. All tests of `output-orders` stay. A device that does not open is no longer a refusal: the output says so.
- Lines: 550 new, 400 gone.

**6. Changes: 1 way to change, and to ask before**
- Makes possible: Undo and Redo with names, a step for each drag of a value, "Undo live", Changes with Accept and Reject, "used in 3 cue stacks", the reason at a wrong place.
- Changes: `after`, `compare`, `give_back`, `severe` in `show`. engine/front/undo.rs keeps steps that hold only their own changes, Redo, and a gesture for each hand. `protected` for Lock is 1 calculation over `compare`. Gone: 3 kinds of steps, 71 of the 95 commands that edit, with their arms in `Base::stack` (engine/front.rs:1087). Record, Update and Record as cue go the way of each other edit. Today they compile while they have the lock of the front (engine/front.rs:2540, :3627, **read**), and each press waits for that.
- **Who runs `compare` and `ask`:** 1 worker, never under the lock. It takes the newest pair of shows and passes over older ones. Each client has 1 open question. While he drags, `ask` uses only `after`. When the thing rests, it also uses `handover`.
- The question needs little: 2 µs for a refused address, 415 µs for a new fixture (**ran**, axiomatic.md).
- Proof: a run of random edits from 2 hands, Undo to the start, Redo to the end: show, hand and frames are equal at each step. For each edit, `ask` says what then happens and changes 0 bytes. Reject of 1 address keeps the new name of the same fixture. A blinder that he released stays off when he takes back an older change. An edit in a large rig works while a fader moves.
- Risk: medium. Undo of the hand changes the stage at once, and the button says so.
- Lines: 1,200 new, 1,000 gone.

**7. Acts: each hand can do all, and each client gets only what changed**
- Makes possible: Go, Stop all, Release, Play, a palette or an FX on a pad, the size or the speed of an FX on a fader. Highlight and Find. A window that is small. Values on the screen that are those of the output.
- Changes: `Function` is 1 type for a cell, a pad, a key and a request. Highlight, Find, Test and Doctor share the 1 holder of channels that is not in the show (engine/doctor_light.rs), but each has its own rule for its start and its end: Doctor waits while a cue stack plays, and Find works during a show. `live.plays` says how much of each cue stack another one overrides. When a window or a controller gives no sign of life, its held buttons, its topics and its `faders_set` end (D3, for the owner). Gone: `MappingAction`, `Program`, `Picture` and `Changed` as messages with 57 fields each, `changed` in server/lib.rs:4190, most of ui/picture.ts, and the 2 bridges of today.
- Proof: `npm run compare -- ENGINE ENGINE --hand controller` over all acts. A client that comes late and one that was there have the same show after 500 edits. A new name with 64 cue stacks sends 1 record (today 41 KB, **ran**). A window that stops in the middle of a Flash: the light ends.
- Risk: low to medium. It is behind the output thread. Old mappings must be read.
- The records as messages are no hard blocker for a UI. They are for less code. The rest of this piece is a hard blocker.
- Lines: 1,250 new, 2,400 gone.

**8. Fabric: the window is a grid of widgets that do not know each other**
- Makes possible: all layouts and the ones that nobody planned, 1 selection, 1 way to hold and place, 1 line of actions, keys, search, the tour.
- Changes: new `ui/src/fabric/` (grid, store, selection, held thing, keys, 3 tables) and `ui/src/widgets/`. The kit stays. Gone: most of main.tsx, Arrange.tsx, layouts.ts, Bar.tsx (1,363 lines together), 7 listeners for keys, commands at 144 places, `Engine` with 50 functions. Do not copy `store.js` of the mockup: it has 235 exported names.
- Proof: with the mouse, he builds the layout Patch from an empty one on 12 x 8 and on 24 x 16. 1 more widget and 1 more action change 2 files. The 5 ways to put a thing down give the same show at each of the 6 places. With a widget that throws, an empty dock and a layout that cannot be read, Blackout, the Grand Master and Release still work.
- Risk: none for the output. 58 test files use e2e/layout.ts: change this helper first. Space is Blackout today, and Go or Play in the mockup: the owner decides.
- Lines: 1,700 new, 2,300 gone.

## 5. Each capability, and the pieces that carry it

"Yes" = only a use: a widget, a row, a field, an edit or a kind. The last column says what is still to write.

| Capability | Pieces | Only use | Still to write |
|---|---|---|---|
| Move, resize, add, remove, collapse a widget, drag a border, own layout, other grid, dock | Screens, Fabric | Yes | Data |
| Line of actions, keys, digits, reason for each action that is off | Fabric, Changes | Yes | Rows |
| Undo, Redo, "Undo live", Was and Now, Accept, Reject | Changes | Yes | 1 widget |
| Blackout, Grand Master, Stop all, Release, Tap, the beat | Acts | Yes | Widgets of the dock |
| State of the rig, Doctor, Load, Output rates, Messages, Session log | Acts, Devices | Yes | Widgets, the answers are there |
| New, Open, Save, import and export, selector of macOS | Things, Fabric | Yes | `file`, 1 function of the app |
| Library: cue stacks, palettes, gobos of the patch, FX, groups, functions | Things, Values, Fabric | Yes | 1 widget |
| Drag, P, double press, Enter to a page, timeline, phase, pad, stage, DMX map | Fabric, Changes | Yes | 1 target each |
| Small moving pictures, preview of a button, a cue, a palette, an FX | Light, Values | Yes | 1 widget |
| Press, Hybrid, Toggle, Flash, Go, Fader, solo, priority, start, order, speed, fade out | Things | Yes | Fields, all there today. The press goes to the cell |
| Buttons with a size, pages with other columns and rows, Edit page | Things, Changes | Yes | Fields |
| Cue table: name, fade, Go or a wait time in seconds or beats | Things | Yes | Name, fade and wait time are there. New: Go for 1 cue and a time for the next, gate 1 |
| Running: level, cue, time to the next cue, what overrides it, "Then Red" | Acts, Light | Yes | 1 field of `live` |
| A covered button waits and comes back | There | Yes | The mixer does it, a play goes on below |
| Fill the page, Fill the phases | Changes, Values | Yes | 1 deed |
| Faders, group master, position pad, Go and Back, speed on a page | Acts, Things | Yes | There today. The size and the speed of an FX that plays: gate 2 |
| Select fixtures, groups, heads, pixels, ranges, numbers | Acts, Fabric | Yes | Rows |
| A group with no fixture, what it stands for, its picture, 1 place in it | Things, Values, Light | Yes | 1 table of kinds |
| All channels in groups, choices by name or picture, "mixed" | Values | Yes | 1 widget |
| Palettes of each kind, a new value in each cue that uses it | Values, Changes | Yes | 1 widget |
| FX shapes with beats, size, spread, Strobe by the shutter | Values, Light | Yes | 1 shape. Strobe needs the ranges with amounts of piece Values |
| **HUE Scripts on any selection or group, on any combination of channels** | Values | Yes | `drives` in the widget FX |
| **Preview of a script as in QLC+, each setting changes it at once** | Light, Values | Yes | A topic with an id, `pictures` |
| Background, offset, invert, order, direction, fades of the steps, several layers, a stored FX | Values | Yes | Fields of `Layer`. A stored FX is a palette |
| Scripts with music or without, with a simulated sound | Light | Yes | 1 sound for the preview |
| Fan and spread on a group that changes later | Values | Yes | There in the form |
| Programmer values with Release for each, No FX | Values, Changes | Yes | 1 widget |
| Record, Replace, Update, Values of the cue with no change on the stage | Changes, Values | Yes | Edits on the cue |
| Rig with gobo, prism, focus, zoom, iris, frost, beam on a wall | Light | Yes | 2 fields of `Aim`, drawing |
| Highlight, Find | Acts | Yes | 2 functions, each with its own rule for start and end |
| Library of fixtures, several at the next free place, drag on the map, wrong place says why | Things, Changes, Fabric | Yes | Widgets |
| Patch with no output, pixel panel with its wire and split | There | Yes | Widgets |
| Change type or mode, "Violet becomes Lavender", what the cues lose | Values, Changes | Yes | `lost` in the widget |
| Groups of a fixture, a group by its name, names in place, list with filter | Things, Fabric | Yes | Fields, 1 widget |
| Own type of fixture | Things | Yes | Kind Type |
| Patch as a table: import, export, print | Changes, Fabric | Yes | 1 deed, 1 page to print |
| Connect universes, found devices, "No answer from" | Devices, Changes | Yes | Widgets |
| Controller: each message, unknown controls, LEDs in the drawing, colour of a pad from the light | Devices, Acts, Light | Yes | 1 widget |
| A function, a cue stack, a palette, a layout on a pad | Acts, Screens | Yes | Nothing in the engine |
| Room with trusses, places, "No place yet", Space all on the truss | Things, Changes | Yes | Fields, 1 deed |
| Point heads at a place, a palette that keeps the point | Values | Yes | `Point` in `lower` |
| Songs, phases, cues of the song, takes, PERFORM | There, Things | Yes | Widgets, ids for songs, phases and cues |
| Record live makes cues of the song | Things, Changes | Yes | 1 calculation from a take to cues. Today Record live makes only a take (server/record_live.rs, stacks/take.rs:263), and no code makes a cue from it |
| Light of the song that plays, waveform in the colours of the light | There, Light | Yes | 1 widget |
| Start from scratch, with a tour | Fabric | Yes | Rows of actions |

**6 were "no" in my first version,** and each one changed the architecture:
- Amber and UV from 1 script: `drives` is a list of meanings and not 2 fixed cases.
- A spread or an FX over 4 single fixtures: `On` is a list, because the row of places belongs to the value.
- 1 head or 1 place of an empty group in the selection: `part` in `Ref`.
- An FX of the hand on the stage: the hand is a play. The grabs of today cannot run an FX, and they also stop the FX below them.
- The picture of an empty group while a cue plays: a preview thread also calculates the stage, with the heads that the group stands for. They never get a channel of an output.
- Heads that follow the truss, also in cues: `Point` is a value, and `lower` knows the room.

## 6. What we do not build now

| Not now | Why it stays possible |
|---|---|
| Art-Net, sACN, other DJ players | 1 more kind of device. No other part knows a protocol, and scripts/names.mjs checks that today |
| Pictures, video and text on a panel | They are 1 more kind of `draws`: they give a picture over places |
| Draft (the stage keeps the accepted show) | The accepted show is there as a value. The output thread would need plans of 2 shows and a fade between them |
| 2 operators with 2 selections | 9 things change, and not 1: `select`, `live.selection`, the hand, the step, `undo`, Record, `faders_set`, Highlight, and who wins between 2 hands. Already prepared: a step keeps its client, and the hand is a record with an id. A tablet for the same operator needs nothing new |
| 2 rigs in 1 show (garage and club, with the same cues) | `lower` takes the rig as an input. New: a rig field in fixture, members of a group, room and output, 1 function that gives the rig of 1 name, and an act that changes the rig of the stage |
| A time of its own for 1 value in a cue ("the colour in 2 s, the position at once") | `Row` is a record, so it gets 2 fields. The plan and `light` also change: today 1 Fade in holds for the full cue (core/mix.rs:1002) |
| Light in the window or on another computer | Light is a calculation, and its parts already ran as WebAssembly in Node |
| Topics for records, light as bytes | `watch` and the messages have the place. Measure first: 1 message needs 0.11 ms in the window today |
| A loader for plugins, a language for layouts | Not wanted. A widget is 1 file and 1 row |

## 7. The checks that keep the borders

| Border | Check |
|---|---|
| A calculation has no clock, thread or file | scripts/layers.mjs: `show` is of the kind "calc", as `rig` and `cue-stacks` are. A clock that comes in as a function is not found by it, so `Measure` has no return value |
| The output thread knows no show and no edit | scripts/layers.mjs, 1 new rule: tick.rs, lane.rs and cutover.rs do not name the crate `show` |
| No widget knows another widget | scripts/layers.mjs: the layer `widget` can import `fabric`, `kit` and `data`. The layer `view` goes (:127) |
| No word of a screen in the engine | scripts/check-names.mjs reads the names of the tables WIDGETS and LAYOUTS and refuses them in `crates/`, as it refuses the names of protocols today |
| No rule of the show in the window | design/catalog.mjs: rows for who wins, severe, `lower` and `after`, each with a planted fault |
| The light is right | Tests with values that are calculated from the fixture file. To find each difference: `npm run compare -- OLD NEW`, garage and `--rig theatre`, for each commit of the pieces 1 to 7. New: 1 old show with gobos on 2 types |
| Each hand gives the same result | `npm run compare -- ENGINE ENGINE --hand controller`, with a list of all acts |
| A question changes nothing, and Undo takes back only its own step | 1 test over random edits from 2 hands: `ask`, do, Undo, Redo |
| The engine keeps what it does not know | 1 test: a screen with an unknown widget, through Save, Open and Undo |
| Blackout works when the window has a fault | 1 test: a widget that throws, an empty dock, a layout that cannot be read |
| A bad script disturbs only its own picture | 1 test: a script that sorts a large list 1,000 times, beside 10 previews and the output |
| A change stays cheap | 1 test adds a widget and an action and counts 2 files |
| No width in pixels | scripts/check-ui.mjs, 1 new rule |

## 8. What is still open

- For the owner: the 8 decisions in page.json.
- Taken (D3): layouts belong to the show. When he wants the same layouts in each show, `Screen` goes to a file of the computer, and 3 more things change: a pad names a layout by a word and not by an id, Undo has no layouts, and a widget that always shows 1 cue stack needs another way to find it.
- Taken (D3): the later press wins also where 2 groups overlap in part. The mockup does it in another way.
- Taken (D3): a live setting on a fader ends with its play, and Update stores it.
- Not run: a preview with a script or several layers in the engine, the hand as a play, a frame with 16 or 32 places for FX, 2 controllers at 1 time, the loop for devices, the scripts with sound, 64 previews beside a real output. Each of them is the first test of its piece.
- Not in the lines: 993 lines in 71 test files read the lists of the picture (**ran**, axiomatic.md).
- With 10,000 PARs, a compile of a cue needs 0.6 s (**ran**, facts.md). So `ask` during a drag compiles no plan.
- The mockup is newer than needs.md: an FX has layers, a grid that he arranges, and a stored form (open files of theorylab/src/round4). The forms of part 2 have a place for each of them. Nobody ran this version for this document.

## 9. The 3 attacks: 48 points

27 points were musts and 21 were shoulds. I looked at the code or the log behind the musts, and at most of the lines behind the shoulds. 41 are right and repaired. 7 are right in the fault, and wrong in the repair or in a detail: they have **wrong** or **simpler** in the table. None is wrong in full. Points that 2 people found are 1 row.

| Point | Verdict | Repair, or why it is wrong |
|---|---|---|
| Cells, phases, cues of a song and trusses have no id | Right | `Kind`, and records of their own |
| The open page has no owner | Right in the fault | `live.pages` and `Ref` to a page. **Wrong in 1 detail:** not 1 page for each controller at first. Today the desk and its controller share 1 page, and the later press wins (server/controller.rs:78) |
| A topic has no id, time and ground | Right (2 people found it) | `Topic { id, at, over, detail }` |
| An FX has no identity, and a stored FX is copied | Right | `FxRow { key, Own or Stored }` |
| Nothing live can change a setting | Right | `Function { setting }`, gate 2 |
| A step has no scope, no "no step" and no person | Right | `Step { changes, who }`, `undo { only }`, `quiet` |
| 2 contracts contradict each other for the hand | Right | "1 rule for the values of the Programmer" |
| No fade in a change | Right | `fade` in `change` and `undo` |
| A value has no time of its own | **Wrong in the repair** | Do not reserve the fields now: nobody asked for them, and a field in a record can come later. Only the row must be a record and not a pair. Part 6 names the cost |
| "2 operators: 1 place changes" | Right in the count | 9 things. **Wrong in the repair:** no name of the client in the requests. The server knows it from the connection (engine/front.rs:2316) |
| "Layouts to a file, nothing else changes" | Right | Part 8 |
| 2 rigs in 1 show | Right | Part 6 |
| Endless knobs and displays | Right | `{ by }`, and a controller with displays is a client |
| `Drive::Amount` takes only the brightness | Right | `by` |
| Lock is in no contract | Right | `Function` Lock, `live.lock`, a calculation over `compare` |
| The gate tests only the easy case | Right (2 people found it) | 2 gates with 4 cases. The wait time is there today as `hold` |
| The hand in the base makes edits fail | Right | An edit says what it reads |
| Undo brings released light back | Right | A step gives back only its own changes |
| 2 hands empty the steps in 1 second | Right | A gesture for each hand |
| 1 script stops all previews | Right | Threads of their own for the scripts of previews. My "no more threads" was wrong |
| 8 FX for the full stage | Right, and I ran it | A measurement, then a rule (decision for the owner). **Wrong in 1 detail:** the FX of the hand does not give way, because then a movement stops on the stage. The FX that comes last gets no place |
| Blackout is only data of a layout | Right in the fault | **Wrong in the repair:** "they are not data" contradicts the order that he can move them in the dock (OWNER-NO-ORDER.md:83). The fabric gives the guarantee in another way |
| A gobo by its picture, old shows (2 points) | Right in the fault | `Gobo { picture, wheel, slot }` with 1 rule. **Wrong in 1 repair:** no split of an old group value by type. With no picture, the slot works on each type as today, and the value stays 1 value for the group |
| 64 pictures are 21 MB in a second | Right | `detail`, `took` |
| A window that hangs keeps its Flash | Right | The sign of life, and a decision for the owner |
| `light` hides what a frame changes | Right | `Live`, `&mut` |
| Highlight and Find cannot share the rules of Doctor | Right | The channels are shared, the rules are not |
| `gone` does not say what gives light (2 points) | Right | The table in part 2, and `next_id` outside of the steps |
| Nobody runs `compare` for a long list | Right | 1 worker, newest pair |
| The FX of the hand above High does not work | Right, and I ran the repair | The hand is 1 play |
| Nobody owns the step to the output thread | Right | `handover` |
| The split of `rig::Patch` is not named | Right | Piece Things, first commit |
| Reject gives back too much | Right | `give_back` with fields |
| A widget cannot set a value | Right | `change` in the fabric |
| Nothing gives `choices` to a window | Right | A topic |
| "1 missing line" for Strobe | Right | Ranges with amounts, piece Values |
| 1 change cannot use what it makes | Right | `New(1)` |
| No cue of a song and no take, Record live | Right | `Kind`, and a row in part 5 |
| `ShowPlace` goes, 3 tests | Right | The page stays, and the 3 tests are written again |
| No show and no time of the press in a request | Right | `{ show, ago, request }` |
| "Each other head" of a position palette | Right | An empty `On` |
| The accepted show is not in the steps | Right in the fault | **Simpler:** only a step that accepts keeps it. The list of severe changes is a calculation from 2 shows, so no other step has to change the accepted show |
| `Picture` is read by the server itself | Right | The snapshot inside stays |
| Light still has a clock | Right | `Measure`, `Pictures` |
| 58 test files and not 56, 45 views and not 15 | Right, I counted 58 | Corrected |
