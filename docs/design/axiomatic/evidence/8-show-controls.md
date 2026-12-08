# #8 Show controls: evidence

Repo state: `main` at d3472e86. Issue body: `issue-8.body.md`.
Item ids from `items.json`: #8.R1 (C1), #8.R2 (C6), #8.R3 (C8), #8.R4 (C6), #8.R5.

## Common facts

- The closed source issues have no labels.
  `gh issue list --state closed --label bug`, `--label gate-finding`, `--label review:ux`, `--label review:reliability`: no result.
- The closed issue bodies are archive records. Each says "The active target is #8." (example: https://github.com/abossard/bossylights/issues/493)
- The pull requests 389, 449, 453, 479, 498 have no review comments (`gh api repos/abossard/bossylights/pulls/N/comments`).
- The Theory Lab has inventory rows H01 to H09 only.
  `grep -rn -i -E 'pickup|takeover|learn|widget|mapping' simulation/src/engine simulation/tests`: no result.
  The only lab test on these rows is the inventory test: `simulation/tests/capabilities.test.js:5` "the issue and product inventory has one row for every capability".
- The engine has no MIDI, OSC or HID input.
  `crates/engine-core/src/lib.rs:334` `pub enum Command {` has no StartLearn, UpdateMapping or RemoveMapping.
  `crates/engine-core/src/clock.rs:136-142`: `allow(dead_code, reason = "external feeds reach the tick in ticket D, #242")` ... `pub enum TempoFeed { Tap, Audio, MidiClock, ...`
- The UI command list is only a list of needs: `ui/src/controls/commands.ts:1-3` "This is the list the UI needs, not a design of the engine".
- The live UI has two areas only: `ui/src/main.tsx:20-22` renders `<ShowFileControls engine={engine} />` and `<PlaybackControls engine={engine} />`.
- The show file stores no map, page or widget.
  `crates/show-file/src/lib.rs:482-490`: `#[serde(deny_unknown_fields)]` `struct File {` with fields `patch`, `groups`, `looks`, `rules`, `modes`, `outputs`.
  The format document has a `pages` table (`docs/design/show-file-format.md:256`). The code does not read it.

## #8.R1 Map a physical control to a show action

### Symptoms: closed issues and review comments
- #493 "Trigger: The user maps a control to an occupied link. / The user sees the old link disappear without a way to restore the link. / Expected result: The app asks before replacement of the old link." (https://github.com/abossard/bossylights/issues/493)  -> "BossyLights can replace an existing map without a clear refusal"
- #493 "Trigger: The user starts Learn mode on a pad. / The user sees the lights react during mapping." (https://github.com/abossard/bossylights/issues/493)  -> "The control can start the wrong show action"
- #493 "Trigger: The user maps a complex control. / The user sees the control refuse the map without a clear reason." (https://github.com/abossard/bossylights/issues/493)  -> refusal without a reason
- #405 "The user sees a pad act during mapping, the first map get replaced without an undo action, and complex controls fail to map." (https://github.com/abossard/bossylights/issues/405)  -> both effects of symptom 1
- #33 comment "Commit a valid nonconflicting capture automatically and show the mapping in In/Out; refuse conflicts with a reason and require an explicit replace edit." (https://github.com/abossard/bossylights/issues/33#issuecomment-7025345525)  -> "A conflict leaves the current map unchanged"
- #33 comment "`updatePageInputs` keeps one source per page (last wins)." (https://github.com/abossard/bossylights/issues/33#issuecomment-7025345041)  -> QLC+ replaces a map without a warning
- #92 comment "The 64 pad notes and nine fader CCs overlap numerically; learn must retain kind, channel and source port" (https://github.com/abossard/bossylights/issues/92#issuecomment-7025347345)  -> wrong action because two numbers are the same
- #493 comment "in a Learn frame of the catalog, an arrow key on a picker sends `StartLearn`. A held arrow sends it once for each repeat." (https://github.com/abossard/bossylights/issues/493#issuecomment-7355717977)  -> wrong action while the user maps a control
- `d3472e86:docs/history/process/research/ux-review/issues/14-learn-stage-isolation-and-typed-midi.md:16` "Binding a hardware note already mapped to another control overwrites the first mapping with no warning, and Undo does not restore the evicted target"  -> replacement without a refusal

### Theory Lab
- H04, exact text: `| H04 | Learn | D/E | Exact | Enter Learn. Select a strobe pad. Inject a mapping event. No stage command may fire. Cancel must leave no mapping. [#33](https://github.com/abossard/bossylights/issues/33) [#209](https://github.com/abossard/bossylights/issues/209) [#215](https://github.com/abossard/bossylights/issues/215) [#405](https://github.com/abossard/bossylights/issues/405) ...` (`simulation/TRACEABILITY.md`, section H)
- H07, exact text: `| H07 | Physical MIDI, OSC and HID | N/H | Hardware / external | use the named controller and an independent OSC peer; verify input, feedback and reconnect. ...`
- Lab code: none for Learn or MIDI maps. The nearest code connects an on-screen pad to a look: `simulation/src/engine/commands.js:515-522` `case "SetPadLook":` ... `if (!pad || !look) return refused(state, "Pad or look does not exist.");`
- Lab test: none for SetPadLook (`grep -rn SetPadLook simulation/tests`: no result).

### Product today
- Engine: no map command (see Common facts).
- Only a UI specification, with no `engine` field: `ui/src/controls/commands.ts:138-140` `StartLearn: command("Wait for a hardware control to map to this control", "control"),` `UpdateMapping: command("Change a mapping: device, note or controller number, feedback", "mapping, change"),`
- The only refusal is a check of the text shape: `ui/src/catalog/shapes.ts:26` `"inout.mapping.message": (text) => unless(/^(Note|CC) \d+$/.test(text) && whole(text.split(" ")[1] ?? "", 0, 127), "A note, as Note 36, or a controller, as CC 48"),`
- Test: `ui/src/catalog.test.mjs:407-410`, `:424` `shape: ${id} takes "${text}"`: `["inout.mapping.message", "CC 128", "A note, as Note 36, or a controller, as CC 48"],`
- Test (it reads the catalog, not the engine): `ui/src/catalog/catalog.spec.ts:690-691` `["inout.mapping.message", "Banana", "Enter", "Nothing sent yet", "Note 36", ...]`
- Test: `ui/src/catalog/catalog.spec.ts:779` "UX-06 Escape ends Learn from anywhere": `await expect(sent(page, "state:wait")).toHaveText("CancelLearn");`
- Conflict refusal: none found. No code or test refuses a second map on one note or CC.
- On the wire: none found. There is no path from a MIDI event to a frame.

### Facts for the range
- MIDI data is 7 bit: `shapes.ts:26` `whole(..., 0, 127)`. #33 comment: "Use an explicit zero-based MIDI channel type (`0..15`), seven-bit MIDI data (`0..127`)" (https://github.com/abossard/bossylights/issues/33#issuecomment-7025345525)
- QLC+ input space: "control change 0–127, notes 128–255" (https://github.com/abossard/bossylights/issues/33#issuecomment-7025345041)
- APC: "Both generations have 64 grid pads and nine faders" (https://github.com/abossard/bossylights/issues/92#issuecomment-7025347345). `research/386-apc-midi/gemini/concept.md:32` "9 faders (`CC 0x30..0x38`)"
- Controls that a user can map: `docs/design/screens.md:27` "Everything that can be clicked can be mapped." Text against it: `docs/design/controls.md:1412` "no. Arranging is done on screen, not from a controller", `:1400` "no. A list that opens has no pad or fader to stand for it", `:1416` "no. Text cannot come from a pad or a fader".
- One map per control: `docs/design/controls.md:1407` "yes. A button or a value: one mapping"
- A press in Learn must not fire: `docs/design/controls.md:71` "It is picked for Learn. The press maps it and does not fire it"
- Lock: `docs/design/controls.md:45` "nothing that changes what a press does can change. Layout, pads, pages, Learn, mappings."
- Timing: `controls.md:588` "the Learn button is held for more than 350 ms". `controls.md:599` "The bar says what was mapped, for four seconds"
- Proposed map with types: `ux-review/issues/14-...md:25` "`channel: 1..=16`, `kind: Note | Cc7 | Cc14 | RelativeEncoder | PitchBend`"
- Open decision: #33 comment "how should an existing binding be replaced" (https://github.com/abossard/bossylights/issues/33#issuecomment-7025345525)

## #8.R2 Remove a physical control map

### Symptoms: closed issues and review comments
- #493 "The user sees the old link disappear without a way to restore the link." (https://github.com/abossard/bossylights/issues/493)  -> a removal the operator did not ask for
- #436 "The user sees seven removed controls still open as active pages, including Cancel Learn and Surprise me." (https://github.com/abossard/bossylights/issues/436)  -> the user can still reach removed items
- No closed issue says "the control still starts the action after removal". Searches: `gh issue list --state closed --search "remove mapping"`, `--search "unmap"`: none found.

### Theory Lab
- There is no row for map removal. H04 covers "Cancel must leave no mapping." (row above)
- Lab code and test: none found.

### Product today
- Specification only: `ui/src/controls/commands.ts:142` `RemoveMapping: command("Remove a mapping", "mapping"),` (no `engine` field)
- `ui/src/controls/rows/inout.ts:164-168` `id: "inout.mapping.remove",` ... `does: "Removes the mapping. The control on screen loses its paper square",`
- Kit mark for a mapped control: `ui/src/kit/Pad.tsx:64-65` `<Show when={props.mapped}><i class="k-mapped" aria-hidden="true" />`
- Test: none found (`grep -rn RemoveMapping ui/src e2e` finds only the specification rows).
- On the wire: none found.

### Facts for the range
- `docs/design/controls.md:2607` "Remove a mapping | ... | None | yes. One step in Undo"
- `docs/design/controls.md:2524` "Remove a mapping | Lock on | off | Locked while LIVE is on"
- `docs/design/controls.md:303` "`TestMapping` | Show that a mapping is alive: the hardware control lights. Nothing fires"
- C6 (a map change keeps the light values): no document gives this rule in words. The nearest text is "Nothing fires" above, and `controls.md:2521` "A test changes nothing and fires nothing".

## #8.R3 Choose controls for the show

### Symptoms: closed issues and review comments
- #364 "Trigger: The user opens the product page at 1280 by 800 pixels or 1024 by 768 pixels. / The user sees no usable control for patching a light, pressing a pad, releasing, or using Blackout." (https://github.com/abossard/bossylights/issues/364)  -> "The operator cannot see the selected control"
- #432 "The user sees an unavailable control still react to pointer, keyboard, or search input." (https://github.com/abossard/bossylights/issues/432)  -> "cannot operate the control with the selected input"
- #430 "Trigger: The user uses only the keyboard in Learn mode on a fader or XY. / The user sees keyboard-only users cannot learn those controls." (https://github.com/abossard/bossylights/issues/430)  -> reach by keyboard
- #374 "Trigger: The user uses a keyboard to focus a tab, fader, position control, or narrow shelf. / The user sees keyboard and low-vision users cannot reliably see or understand the active control." (https://github.com/abossard/bossylights/issues/374)  -> see and reach

### Theory Lab
- H02, exact text: `| H02 | Widgets and gestures | B kit/D full surface/E | Exact | pad, fader and XY operate their targets; a fader tap does not jump, a drag sends distance-based changes, and cancellation retains the last sent value. ...`
- H09, exact text: `| H09 | Accessible, stable controls | B kit/D screens/E | Exact | keyboard-focus each control, assert accessible name/state and disabled reason, 44 px live targets, and no layout shift on a state change. ...`
- Lab code and test: none found for a control set.

### Product today
- Live controls: Blackout and one pad for each saved look. `ui/src/PlaybackControls.tsx:203-205` `<BlackoutButton …/>` / `<div class="pads">` / `<For each={[...looks().keys()]}>`
- Engine commands with no live control: `SetMaster { level: u8 }` (`crates/engine-core/src/lib.rs:355`). `grep -n -E 'Fader|SetMaster' ui/src/PlaybackControls.tsx ui/src/ShowFileControls.tsx`: no result.
- No command adds or removes a control type (specification only): `ui/src/controls/commands.ts:61-71` `AddWidget: command("A widget on a page, at the first free place", "page, kind"),`
- Kit types: `docs/design/kit.md:25-27` "**Pad** | Play a look", "**Fader** | Set one value | percent, byte", "**XY** | Set two values at once | position, colour"
- Test, keyboard and focus: `e2e/live-press.spec.ts:437` "#432 an off Blackout and an off pad keep the focus, say why and send nothing": `expect([...reached].sort(), "Tab reaches both").toEqual(["Blackout", "Deep blue"]);` `expect(commands).toEqual([]);`
- On the wire, pad and Blackout: `e2e/live-press.spec.ts:30` `udp.on("message", (packet) => { bytes = packet.subarray(10, 16); }); // DDP has a ten-byte header.` and `:54` `await expect.poll(() => bytes && [...bytes]).toEqual([red, 0, blue, marker, 0, 0]);`
  - `:298` "a saved pad follows the engine through held Enter, cancelled flashes and reconnect": `await rig.frame(200, 255);` = bytes `[200, 0, 255, marker, 0, 0]`
  - `:153` "a tapped Blackout stays dark after the window closes until a long release, including after a cancelled press": `await rig.frame(0);` = bytes `[0, 0, 0, marker, 0, 0]`
  - Command: `cargo run -q -p engine-slot -- sh -c 'playwright test e2e/live-press.spec.ts'` (from `npm run test:e2e`). I did not run it.

### Facts for the range
- Widget kinds in the drawer: `docs/design/controls.md:1048` "pads, slider, XY pad, cue list, speed dial, label, frame" (7).
- Widget kinds in the show file: `docs/design/show-file-format.md:263-266` `Pad`, `Fader`, `Xy` (3). `:268` "More kinds come with T29 and T33, each a new row here first."
- Fader targets: `show-file-format.md:265` "`level`: `"Master"`, `"Speed"`, `{ "dimmer": slot }` or a channel ref"
- Source of the C8 rule: `docs/design/controls.md:192-194` "## Missing: 0 things with no control in any mockup"
- Metadata rule: `docs/design/theory.md:114` "a colour picker where channels form a colour, an X/Y pad for pan and tilt, named ranges as buttons, a fader otherwise"
- Engine limits: `PLAYS: usize = 32` (`crates/engine/src/playback.rs:26`), `LOOKS: usize = 1024` (`playback.rs:29`).

## #8.R4 Arrange the selected controls

### Symptoms: closed issues and review comments
- #191 "The user sees the top bar cover or clip show controls, or a control target measure less than 44 pixels." (https://github.com/abossard/bossylights/issues/191)  -> cannot see or reach. The same words are in #402, #426, #481.
- #404 "The user sees 246 text items below 13 pixels, 99 targets below 44 pixels, 6 low-contrast cases, and 352 pixels of overflow." (https://github.com/abossard/bossylights/issues/404)  -> cannot reach
- #433 "Trigger: The user changes Blackout between on/off states. / The user sees a live mode-control bar shifts under the operator." (https://github.com/abossard/bossylights/issues/433)  -> cannot reach
- #433 comment "In a 1,024 px window the sidebar leaves 724 px: the banner and Blackout are off screen" (https://github.com/abossard/bossylights/issues/433#issuecomment-7354142440)  -> cannot see
- #356 "Trigger: The user cancels a touch on Blackout or a control pad. / The user sees the cancelled touch can leave the control active." (https://github.com/abossard/bossylights/issues/356)  -> touch input
- #188 "Trigger: The user changes a placement with arrow keys or a drag action. / The user sees the new placement on the screen while the rig position stays unchanged." (https://github.com/abossard/bossylights/issues/188)  -> arrange by keyboard
- Pull request #498 "| Blackout becomes 32 px wider when it goes off | every button keeps the width of all its words and its own reasons |" (https://github.com/abossard/bossylights/pull/498)
- `d3472e86:docs/history/process/research/ux-review/issues/11-...md:15` small targets on each screen: "Console `8/72`, Songs `34/90`, Looks `64/154`, Patch `60/98`, DMX `20/566`, In/Out `10/46`"

### Theory Lab
- H01, exact text: `| H01 | Console layout | D/E | Exact | add, move and resize widgets on pages; assert one edit and Undo restores the layout. Editing cannot fire a pad. [#74](https://github.com/abossard/bossylights/issues/74) [#81](https://github.com/abossard/bossylights/issues/81) [#91](https://github.com/abossard/bossylights/issues/91) [#93](https://github.com/abossard/bossylights/issues/93) [#228](...) ...`
- H09 (row in #8.R3).
- Lab code and test: none found.

### Product today
- There is no live layout and no stored layout (see Common facts). `PlaybackControls` uses a flow layout.
- Specification only: `ui/src/controls/commands.ts:70` `PlaceWidget: command("Move or resize a widget, in whole cells", "page, widget, x, y, w, h"),`
- `ui/src/controls/rows/console.ts:355` `does: "Moves a widget on the 12 by 12 grid, only where it fits. Says its name and size",`
- `ui/src/controls/rows/console.ts:208` `does: "Ends arranging. The layout was saved as you went",` (no code saves it)
- Test, catalog simulation only: `ui/src/catalog.test.mjs:164` `["a drop of a thing that is not placed says it landed", "console.widget.frame", "edit-surface", [{ is: "lift" }, { is: "drop" }], ["PlaceWidget where it landed"], { at: "idle" }],`
- Touch minimum: `ui/src/kit/kit.css:37` `--target: 44px;`, `:97` `.k-btn` `min-height: var(--target);`
- Below the minimum: `ui/src/kit/kit.css:135` `.k-btn[data-size="small"] { min-height: 30px; padding: 0 10px; font-size: var(--text-sm); }`
- Test: `ui/src/catalog/catalog.spec.ts:1064` "UX-15 ${id}: every target is 44 px both ways": `expect(Math.min(...sizes)).toBeGreaterThanOrEqual(44);` (only for `console.speed` and `songs.section.remove-look`)
- Test: `ui/src/catalog/catalog.spec.ts:1488` "#430 every universe tab is at least 44 px wide": `expect(Math.min(...widths)).toBeGreaterThanOrEqual(44);`
- Test: `ui/src/catalog/catalog.spec.ts:912` "UX-14 the focus ring wins over the marks of ${id} in ${key}": `expect(focused.ring).toBe("solid 3px rgb(244, 239, 230) 2px");`
- On the wire: this does not apply to a layout change. C6 needs "no byte changes". No test asserts it: none found.

### Facts for the range
- Grid: `docs/design/controls.md:1045` "Moves a widget on the 12 by 12 grid, only where it fits."
- Smallest size: `controls.md:1046` "not below its smallest size". I found no number.
- Default console: `docs/design/screens.md:70` "pad grid 8 x 4, six faders, XY pad"
- Pages: `docs/design/show-file-format.md:260` "At least one page: a show without pages opens with an empty `Main`". `controls.md:1051` "The last page stays". Maximum number of pages: none found.
- Stored fields: `show-file-format.md:261` "`id`, `kind`, `column`, `row`, `width`, `height`, `words`, and the target of the kind"
- Touch: `docs/design/screens.md:11` "large targets (44 px minimum for anything pressed live)"
- Screens: `docs/design/screens.md:30` "Works at 1280 x 800 (laptop) and at 1024 x 768 with touch. No hover-only actions."
- Keyboard: `docs/design/screens.md:29` "Keyboard: 1 to 6 switch workspace, Space is blackout hold, Cmd/Ctrl+Z is undo."
- Arrangement by keyboard: `docs/design/controls.md:1377` "Arrows move it, Shift and arrows resize it, Delete removes it | As press and drag. 44 px"
- Drag threshold: `controls.md:723` "Finger down, moved less than 8 px: still a press"
- Kit sizes: pad 128 x 96 px (`kit.css:164-165`), fader track 168 px high, 44 px wide (`kit.css:202`), XY 220 x 160 px (`kit.css:218-219`), fader thumb `const THUMB = 14;` (`ui/src/kit/Fader.tsx:19`)

## #8.R5 Pick up a show value with a physical control

### Symptoms: closed issues and review comments
- #404 "Trigger: The user starts a page while a physical fader is at 10%, then moves the fader to 50%. / The user sees the light level can jump at once because the screen gives no pickup state or marker. / Expected result: The screen shows a pickup state. The fader does not jump before pickup." (https://github.com/abossard/bossylights/issues/404)  -> "The light value can jump before the operator picks up the show value"
- #386 comment "APC Mini MK2 faders have no motor and no LED. When another fixture is locked, the fader position does not match its value: pick-up (soft takeover) is a central design problem, not a detail" (https://github.com/abossard/bossylights/issues/386#issuecomment-7291983934)  -> same symptom
- #33 comment "should faders require pickup on page change or move the new target immediately?" (https://github.com/abossard/bossylights/issues/33#issuecomment-7025345525)  -> open decision
- #92 comment "Which level takeover policy should apply on a page switch?" (https://github.com/abossard/bossylights/issues/92#issuecomment-7025347922)  -> open decision
- On-screen fader, now correct: #435 "Trigger: The user taps a point on the fader track. / The user sees the value jumped to the tapped point." (https://github.com/abossard/bossylights/issues/435). Pull request #449: "a tap changes nothing, / a drag moves the value by the distance from where it was, also by touch." (https://github.com/abossard/bossylights/pull/449)

### Theory Lab
- H06, exact text: `| H06 | Fader pickup | Proposed/R | Reduced | with target 80% and physical position 10%, move to 50% without changing output, then cross 80% and assert control is caught. The exact product profile remains unapproved. [#404](https://github.com/abossard/bossylights/issues/404) |`
- `simulation/src/data/capabilities.js:2692` `"id": "H06"`, `"productStatus": "Proposed/R"`
- Lab code and test: none found (`grep -rn -i -E 'pickup|takeover|caught' simulation/src/engine simulation/tests`).

### Product today
- Pickup: none found. `grep -rn -i -E 'pickup|takeover|soft|catch'` in `crates/`, `ui/src`, `e2e/`: the results are only `catch_unwind` and the fade kind `crates/wire/src/controls.rs:213-218` `/// Between two values: a fade or a jump.`
- The on-screen fader is relative: `ui/src/kit/Fader.tsx:25` "A tap changes nothing. A drag moves the value by the distance, from where it was, also outside the track."
- Keyboard step: `ui/src/kit/common.ts:164-165` `export function keyStep(key: string, shift: boolean)` `const by = shift ? 10 : 1;`. Test `ui/src/kit.test.mjs:70`: `["ArrowLeft", true, -10],` `["PageUp", false, 10],`
- On the wire, the nearest fader case (Master set by a command, no physical fader):
  - `crates/engine-server/tests/patch/channel_ranges.rs:8` `an_ordinary_dimmer_follows_master_and_blackout_on_the_wire`
  - `desk.expect(&[238, 17, 51, 0, 0, 17, 200]).await;` then `(json!({"SetMaster":{"level":128}}), 100), // round(200 x 128 / 255)`, `(json!({"Blackout":{"on":true}}), 0)`, `(json!({"SetMaster":{"level":255}}), 200)`
  - DDP check: `crates/engine-server/tests/patch/ddp.rs:69-71` `assert_eq!(size, 522);` `assert_eq!(packet[0], 0x41);`
  - I ran `cargo test -q -p engine-server --test patch an_ordinary_dimmer_follows_master_and_blackout_on_the_wire`. Result: "test result: ok. 1 passed; 0 failed; ... finished in 20.59s"
- Proposed acceptance: `d3472e86:docs/history/process/research/ux-review/issues/13-fader-pickup-controller-profiles-and-guard.md:31` "Moving the fader to 50% changes zero DMX bytes and shows the physical marker at 50%. Crossing 80% transitions to `caught` and tracks smoothly."

### Facts for the range
- Product rule: `docs/design/controls.md:1407` "A motor fader follows. A plain fader takes over when it crosses the value" (source `ui/src/controls/rows/console.ts:267`)
- Cancel: `controls.md:784` "it stays at the last value sent: no jump on live lights"
- Crossing test: `research/386-apc-midi/gemini/concept.md:277` "`(prevPhysical - target) * (physical - target) <= 0 || Math.abs(physical - target) <= 2` catches fast sweeps reliably even when MIDI CC skips intermediate integers."
- Catch window: `gemini/concept.md:265` "caught = |phys - target| <= 2" (MIDI steps of 0..127)
- Timing: `gemini/concept.md:278` "450 ms after releasing an uncaught fader, the column restores cleanly"
- Alternative catch: `research/386-apc-midi/fable/concept.md:181-182` "Away --> With: the fader reaches or crosses the value" / "Away --> With: you press the white pad (the value comes to the fader)"
- Other desks: `research/386-apc-midi/fable-research.md:11` (Ableton) "has no effect until it reaches the value of its destination parameter"
- Resolution: a physical CC is 7 bit (0..127). Master is 8 bit (`crates/engine-core/src/lib.rs:355` `SetMaster { level: u8 },`). Intensity is 16 bit (`lib.rs:406` `SetIntensity { target: Target, intensity: u16 },`).
- Fine fader: `fable/concept.md:198` "the whole travel is an eighth of the range, 16 bit on pan and tilt"
- Output rate: `docs/design/theory.md:76` "asked 44 times a second". Base tick: `crates/engine-core/src/lib.rs:945` `pub const BEAT: Duration = Duration::from_nanos(1_000_000_000 / 44);`
- A pickup threshold in an issue or a pull request: none found.

## Contradictions found

- `screens.md:27` "Everything that can be clicked can be mapped" against `controls.md:1400`, `:1412`, `:1416` ("no").
- The drawer shows 7 widget kinds (`controls.md:1048`). The show file defines 3 (`show-file-format.md:263-266`).
- `show-file-format.md:256` defines `pages`. `crates/show-file/src/lib.rs:482` refuses unknown fields and has no `pages`.
- Pickup: "takes over when it crosses" (`controls.md:1407`) against "within 2" (`gemini/concept.md:265`) and "press the white pad" (`fable/concept.md:182`).
- Touch minimum 44 px (`screens.md:11`) against the small button 30 px (`kit.css:135`).
