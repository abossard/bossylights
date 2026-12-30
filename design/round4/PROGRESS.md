# Progress of the build of round 4

This file is the only state of the build. The order is `PROMPT.md`. The orders below are newer than the prompt, and they win over it.

## Orders of the owner after the prompt

- **Context (30 December 2026):** "dont forget to do handover when a session has more then aroudn 30% of theor context filled, use long context seession only." At about 30 %, a session updates this file, commits, and starts the next session. It uses only sessions with the long context.
  - Start the next session with `tuios start-agent "claude --model opus[1m] --effort high"`. Opus 5.6 has the window of 1 million tokens (code.claude.com, model-config), so 30 % is about 300,000 tokens.
- **Verification (30 December 2026):** "also it's fine to fully verify everythign ones all work is done. and until then to only do small verifications." This is later than the text of the prompt on the full test, so it also wins over "after the foundations and after each layout". Until the end, run only the tests of the changed part. Run the full test, `compare` on both rigs, the 3 window sizes and `verify.js` when all the work is done. `scripts/pre-push` now runs only the short checks, so a push needs no `--no-verify`.
- **The old harness (30 December 2026):** "it's fine to throw out the old harness and work directly and most efficiently as possible." It is out of the repository: no gate, no locks, no worker roles. `harness/out/` stays as the folder for scratch files. Work directly, and use agents only where they save time.
- **The lead (30 December 2026):** "also as orchestartor, bein midnful of your context and what work you do directly." The lead writes the contracts, looks at the borders and judges the result. Agents do the long reading, the building and the tests. They write long results to files in `harness/out/b4`, and their answer has at most 20 lines. `python3 harness/out/b4/context.py SESSION.jsonl` gives the context that a session uses.
- **The night of 30 December 2026, 02:00:** "you are tej 100% boss now" and "I'll be sleping th enext 7 hours, you carry on". Decide by yourself, write each decision down, and go on. The part "What I approve now" of the prompt still names what only the owner decides.
- **What counts (30 December 2026):** "what you have to make sure is to implement the architecture changes and reach the mockup experience with the full bossylight app."
- **The 22 repairs and MIDI (30 December 2026):** "make sure to incprepate the 22 repair from the other session and of course the midi stuff that is coming soon too". Both are part of the goal. The lists are below.

- **The keys (30 December 2026):** "Ok no, mockup is the goal!!!" The new window has the keys of the locked mockup: Space is Go or Play, Command B is Blackout. This is settled, see the end of `OWNER.md`.

- **Transparency, and no gate for performance (30 December 2026):** "What is important is not the absolute performance, but that there's transparency." Each running part reports its own latency and work: in the load, in Metrics and traces, and on the Engine page. A step is not complete without it. No measured time stops or repeats a step. The words are at the end of `OWNER.md`.

- **Lines of code are no gate (30 December 2026):** "what matters is that it's simple, easy and very good to maintain". A step is judged by its design and by the rules that we agreed on. The words are at the end of `OWNER.md`.

- **Several agents at the same time (30 December 2026):** "Why don't you swarm implement all open changes with rubber duck and small test directly on main and then verify end to end?" Agents build independent changes in parallel, each with a small test, and commit directly on `main`. Another agent reviews each commit. The full verification comes when all changes are on `main`. Later he said: "Archive the existing harness and then seam ultracode and then use the tests and free unbiased agents to verify and make it super goos". The old process skills are in `plan/archive/skills`. The 5 layouts Show, I/O, Stage, Song and FX are built at the same time with the requests of the engine of today (`harness/out/b4/SWARM-LAYOUTS.md`). When all of it is on `main`: all tests, then fresh agents who use the desk (`design/round4/verify.js`), then the repairs. The rules for the agents: `harness/out/b4/SWARM.md`.

## State

- 30 December, 01:35: the checkout is free for the build. `main` was equal to GitHub at 35c31031. The app code passed the full test at 72072f47.
- `theorylab/src/round4` belongs to the build now. Its last state has MIDI and the live Engine page (a62de485). Builds to look at: `harness/out/o37/r4/dist24` for MIDI and `dist25` for the Engine page. The texts are at the end of `BEHAVIOR.md`.
- The owner ordered the live Engine page, but he has not seen the result yet. It is the direction, and it is not locked.
- 1 fault has 1 colour in all places. In the mockup, an output that is gone is red in the Engine map and orange in Doctor and in the dock. The real desk must not do this.
- Pictures of the locked mockup, empty and with the Garage example: `node harness/out/b4/mock.mjs`, into `harness/out/b4/mock`.

## Proven

- **Steady LED panel:** the desk sends the correct bytes for the panel of the film, 300 whole frames in a row for each case, and in each frame the same bytes. Test: `a_panel_with_values_that_nobody_changes_sends_the_same_whole_frame_each_time` in `crates/engine-server/tests/scenarios/wire/pixels.rs`. With 1 wrong expected byte it fails.
  - Dark green instead of light green: the window of the WLED simulator does not draw the white LED (`~/Desktop/projects/wled-simulator/internal/gui/app.go`, lines 351 to 356). The owner said yes to the repair. It is done there with a test (`internal/state/visible.go`), and not committed, because that repository has other open changes of the owner.
  - Black parts for a moment: they are not in the bytes. The cause is probably the window of the simulator. Nobody has proven that.

- **1 light calculation:** `light` in `crates/cue-stacks/src/light.rs` makes each frame of the stage. It has no clock, no thread and no file. The old and the new engine give the same frames, answers and LEDs on the garage rig and on the theatre rig (`npm run compare -- OLD NEW`, and `--rig theatre`). The 267 tests of `cue-stacks`, `rig`, `engine` and `output-orders` pass. The time of a frame is equal within the noise: 1.2 % more for the frame, 3.1 % less for the chase with its FX, and 2 runs of the same engine differ by 2.5 to 8.6 % (`node harness/out/b4/frame-time.mjs 3`, debug builds, 3 runs each).

- **Preview of a cue at a fixed time:** a client watches a cue and gets its light, and each frame at the output stays the same. The light of the preview is the light at the output after the press. Test: `a_watched_cue_gives_its_light_and_changes_no_frame` in `crates/engine-server/tests/scenarios/wire/who_wins_on_the_wire.rs`. It fails when the preview takes the Blackout of the stage, and when a cue of a chase takes the plan of the stage. The code is `crates/engine/src/preview.rs` and `crates/cue-stacks/src/preview.rs`.
- **Preview of a cue stack that moves:** a client watches a press on a cue stack. A chase changes its colour at each Hold, in seconds and in beats, a head goes along its Circle, and no frame at the output changes. The same id keeps its clock. Tests: `a_watched_chase_moves_keeps_its_clock_and_changes_no_frame` and `a_watched_circle_goes_along_its_path_and_changes_no_frame` in `who_wins_on_the_wire.rs`, and `a_client_that_takes_its_lights_slowly_gets_the_light_of_each_topic` in `crates/engine/tests/fx.rs`. 1 planted fault for each contract makes one of them fail.

- **Keep a screen:** a client stores a screen (an id, a name and a text that the engine never reads). It is equal after Undo, after a save and after a new start, and no byte of an output changes. Test: `a_screen_that_the_engine_does_not_know_is_equal_after_undo_and_a_restart` in `crates/engine-server/tests/show.rs`. It fails when a quiet change makes a step of Undo, and when Undo gives back a screen that the step did not change.
  - A save never fails because of the screens: they do not count in the 64 MB of the file. The largest case is 50 removals and 50 times Undo, a file of 40 MB. It opens again with all screens.

- **Preview of an FX with a script:** the preview shows the picture of the script, and each new setting goes into the script that runs. A script that does not answer for 1 second says so, and stops only its own picture. 64 previews with 1 such script change no frame of the output. Tests: 4 in `crates/engine/tests/fx.rs` (`a_setting_changes_the_picture_of_a_watched_script_at_once` and the 3 after it), `the_preview_of_a_cue_shows_what_its_script_draws` in `fx_scripts.rs`, and `sixty_four_previews_and_a_script_that_never_answers_change_no_frame` in `who_wins_on_the_wire.rs`. 4 planted faults make them fail. The code is `crates/engine/src/preview/scripts.rs`.
  - Largest case: 16 threads, 8 that draw and 8 more that do not answer, with at most 1 GiB of memory.
  - Not done from the brief: the load of the previews in the load report, and the size of 64 pictures in the garage. This measurement decides if a small picture needs fewer colours. It comes with the first small picture in the window (slice 10).
- **The new window, slices 1 and 2** (`/desk.html`): the dock has Blackout, the Grand Master and Release, and they also work with a stored dock that cannot be read and after a fault in another widget. On the DMX map he drags a fixture to another address, and the light follows. Used channels say why, Undo brings it back. Tests: `e2e/workflows/window.spec.ts` and `patch.spec.ts`, 5 times in a row. 3 planted faults make them fail. Pictures at 3 sizes: `harness/out/b4/desk`.
  - Open there: "State of the rig" says OK while a universe with fixtures has no output. The mockup shows it in orange. It needs the list of faults from the engine (Devices, Acts).
  - No test yet: Shift and Command in the selection, a drag of several fixtures, Command Z and Command Backspace (slice 6, the keys).

- **The new window, slices 4 and 5:** Edit layout (move, change the size, remove, add a widget also 2 times, 3 grids and own numbers, Undo, also for the dock), own layouts (new, copy, rename, remove, reset, Command 1 to 9), the borders between widgets and the narrow strips at the side. The show stores each step, a second window and the next start show the same layout, and no DMX value changes. Tests: the 2 last ones in `e2e/workflows/window.spec.ts`, 5 times in a row. 3 planted faults make them fail. 16,000 random layouts: no widget gets lost, overlaps or goes below its minimum.
  - Open there: 1 manual run after a planted fault in Add widget did not answer for more than 5 s. It did not come back in 180 repeats, and nobody knows the cause.
  - Open there: when another client changes the show while Edit layout is on, Undo of this mode takes back that change. Changes repairs it.

- **3 small changes of the engine:** an edit is never refused because the show would be too large for its file. Then the desk says that the show is not saved (`a_show_too_large_for_its_file_plays_and_is_saved_when_the_large_thing_is_gone`). `NextPlace` with `quantity: 0` gives the first free place from a given place on (`the_next_place_is_the_first_free_one_from_the_given_place_on`). `Types` gives all types of fixtures 1 time, each with the mode that a new fixture gets (`the_types_are_listed_with_the_mode_for_a_new_fixture`). 616 lines less. A save of the theatre rig needs about 4 ms more in a debug build, beside the output.
  - For the window: the types come in the order of their bytes, so "beamZ" is after "Z". The library in the window must sort them as a person does.
  - `BEHAVIOR.md` says that a new fixture gets the last mode with a dimmer and a colour. That is a fault of the mockup and 1 of the 22 repairs: it is the first one.

- **The new window, slices 3 and 6:** he puts a new fixture on the DMX map in 5 ways (a drag, Place and a press, a double press, Enter, a free place first). Used channels give the next free place. He patches, moves and removes fixtures with no mouse: the frame is on the control that Enter then uses. Tests: `patch.spec.ts`, 5 times in a row with `window.spec.ts`, and the light follows each time. 3 of 4 planted faults make them fail. The fourth one (an older answer of the engine moves the ghost) has only code as its proof, because the engine answers in order.
  - Open there: the frame is lost when Undo or another client takes the fixture with the frame to another universe.
  - No test yet: 2 maps with the keys, Escape in the number field of a slider, another type while Place waits.

- **The new window, slice 7:** Fixture details at the right of the DMX map: name, address, mode, groups and channels of the selected fixtures, or the size of the rig. The map has a list with a filter, and a double press changes a name or an address in its place. A wrong address stays in its field with the reason, and no DMX value changes. Test: "Fixture details and the list" in `e2e/workflows/patch.spec.ts`, 3 times in a row. 3 planted faults make it fail. Pictures beside the mockup at 3 sizes: `harness/out/b4/s7`.
  - Open there: Shift and an arrow in the list. "+ New group" and its name are 2 steps of Undo.

- **The new window, slice 8: the layout Patch is whole.** All makers with letters, counts and kinds, a search over all types ("6ch"), a group and an address before Add, Copy, Change type, Close gaps, Rename, Remove of all fixtures with 1 question, the pixel panel with the picture of its wire, and the import of a table. Tests: all 9 of `patch.spec.ts` and `window.spec.ts`, 3 times in a row. 5 planted faults make them fail. Each capability with its test line, or what it waits for: `harness/out/b4/s8-capabilities.md`. Pictures: `harness/out/b4/s8`. All 1,782 types show in 59 ms.
  - It waits for Things 7: Number, own types, the first free universe for a panel, the next name for 1 copy. For Changes: Was and Now, "used in 2 cue stacks". For Acts: Find. For the app: export and print.
  - Open there: 4 of the 6 tests of `patch.spec.ts` fail with `--clock real`, because they read the light 1 time directly after a command. No test proves which mode an import takes when 2 modes have the same number of channels. The import was not tried in the app.
  - The first round of `verify.js` on this layout comes when the menu File is there.

- **The new window, slice 9: the menu File.** New, Open, Save as, Retry save, recent shows, older copies and the import, with Command O and the arrows. The menu says before the press what stops, and it asks nothing. While it is open, the keys of the actions do nothing. 1 press on the name in the top line changes the name of the show. Tests: `e2e/workflows/files.spec.ts`. 3 of 6 pass with the engine. The other 3 pass only with a stand-in for the 3 answers that the engine must give (Next slices, point 6).
  - Open there: Command O does nothing in Edit layout. No test proves that Escape gives the frame back to a control of the dock.

- **The settings of a cue stack are a record** (Things, slice 2): a client reads them with `Things` and sets them with `Change`, and each old command goes the same way. The light of a cue stack that runs follows with no new press, 1 change is 1 step of Undo, and a refused change changes nothing. A chase that runs stays on its cue after a new order, timing or Time unit. Tests: the 3 with "cue_stack" or "chase" and `Change` in `who_wins_on_the_wire.rs`. The first save of an old show keeps the old file as `<name> (old format).bossylights`: `the_first_save_of_an_old_show_keeps_the_old_file_beside_the_new_one` and `an_old_show_that_cannot_be_kept_is_not_saved_until_the_next_save` in `crates/engine-server/tests/show.rs`. `compare` with the engine before round 4: 0 frames, answers or LEDs differ, on both rigs.
  - **Gate 1, case 1: 1 file** (`crates/show/src/stack.rs`). The goal was 3.
  - For slice 3, no test yet: 2 chases that change in 1 `Change` (the second one must not jump), and a cue stack of a phase with a new Fade out.
  - Open: when a show does not open because of a wrong record, the window says "The engine could not apply the settings in this show". It must name the cue stack. The new window repairs it (slice 9, menu File).

- **The Rig** (Programmer, slice 2): a widget with a live picture of the light at the output: colour, intensity, pan and tilt, and each pixel of a panel. It has 1 selection with the DMX map. The window asks for light only while a Rig shows. He adds it to a layout of his own with + Add widget. The layout Programmer comes into the list with slice 1, when he can set a value there. Tests: `e2e/workflows/programmer.spec.ts`, 3 times in a row. 8 of 10 planted faults make it fail. Pictures beside the mockup: `harness/out/b4/slice-rig`. 1 picture with 60 heads and a panel of 32 x 10 needs 4.5 ms.
  - No test finds these 2 faults: a Rig that comes back shows the light from before (the code is right), and `data-frame` does not wait for the light.
  - Open: gobo, prism, iris, frost, zoom and haze are drawn, but nobody looked at one. The UV wash is white in the picture and not violet. A fixture with no output must be dark (it waits for the engine).

- **A cue is a thing** (Things, slice 3): each cue has an id that stays. A client makes, changes, orders, copies and removes cues and cue stacks with `Change`, several in 1 step of Undo, and each old command goes the same way. When 1 window moves a cue, the edit of another window still goes to the correct cue. A chase that runs stays on its cue after a new order, a copy, a removal, a new Hold, and Undo of each. Tests: the 4 new ones about cues in `who_wins_on_the_wire.rs`, `an_edit_of_a_cue_never_changes_the_cue_that_another_client_put_at_its_place` in `admit.rs`, the old show in `crates/show-file/tests/file.rs`. All Rust tests pass, 44 old browser tests of cues pass, and 12 planted faults are found.
  - `compare` with the engine before round 4: on the theatre rig nothing differs. On the garage rig 108 of 13,543 frames differ, all after 1 press: a new Fade in on a chase that runs. Before, the chase jumped. Now it stays on its cue. Without this press nothing differs.
  - No test yet: 1 `Change` for a cue stack with Go and for a chase that its cue plays.

## Light: contract

- **Data.** `Live` has all that a frame reads and changes: plays, levels, fades, the places of the FX, and the output at the last press. The stage has 1, and each preview has its own.
- **Calculation.** `light(plans, live, now, pictures, measure, out)` gives 1 frame. It has no clock, no thread and no file, and it allocates nothing. `Pictures` has 2 functions: ask for a picture of a script, and take the newest one. `Measure` has no return value.
- **What a client sees.** It sends the list of what is on its screen, `watch`, and gets the message `light` for each topic. A topic has an id. The same id with other values keeps its clock and its script.
- **What is refused.** A topic that names a thing that is not in the show. The answer names the thing.
- **What never happens.** A preview changes no byte of an output. A script that does not answer stops only its own picture.

| Slice | The operator or a client notices | Test at the border |
|---|---|---|
| Preview of a cue (done) | A client watches a cue, and gets its light. The output does not change | The light of the preview is the light at the output after the press |
| Preview of an FX with a script (done) | Each setting changes the picture at once | The FX does not start again. A script that does not answer stops no other preview |

## Screens: contract

- **Data.** `Screen { id, name, data }`. `data` is text that the engine never reads. It is in the show, in the file and in Undo.
- **Commands,** until Changes brings the general edit: put a screen, and remove a screen. Put has `quiet`: then it makes no step of Undo, for example for a panel that the operator opens.
- **What a client sees.** All screens at the start, then only those that changed.
- **What is refused.** An id that is not there (but not in "show this screen", "show this page" and Learn, because another window can have removed it a moment before), and data above the limit that the engine gives to the client. No name is refused, and 2 screens can have the same name.

| Slice | The operator or a client notices | Test at the border |
|---|---|---|
| Keep a screen (done) | A client stores a screen that the engine does not know | A screen of 48 x 2 with an unknown widget 2 times is equal after Save, Open and Undo |
| The open page. In its final form, with `Act` in Things, slice 5 | "Show this page" needs no layout. The controller shows the same page | The LEDs and the press of the controller follow the page |
| What the faders set. In its final form, with `Act` | The faders of a controller set the colour or the position in each layout | A fader moves the correct DMX channel, with no layout named in the request |
| The old layouts go. Together with the old window, when the new layouts replace it | An old show opens with its layouts in the new form | An old file with 1 layout. No name of a layout is in `crates/` |

## The 22 repairs of the mockup

The judge found 22 causes in the mockup. They are repaired in db59949f, 8dd5f34f, 97b97755 and 43331c77, so the locked mockup has them. The real desk must not have these faults. The part in the second column carries the repair. A row is done when its test passes on the real desk.

| What must be right | Part | Proven by |
|---|---|---|
| Stage details stops when the selection changes after a size field was used | Stage | |
| Undo gives back the show, what plays, the levels, the selection and the layout as 1 whole thing | Changes | |
| A change of a level is 1 step of Undo | Changes | |
| The frame is on the control that the keys act on | Fabric | `patch.spec.ts`, "with no mouse" |
| The arrows and Enter go through the things of each widget | Fabric | `patch.spec.ts`, "with no mouse" |
| A flash does not take the selection from the cue stack that runs | Acts | |
| A cue stack at level 0 says that it takes the intensity from the others | Acts, Show | |
| Connect starts from the output that is selected now | I/O | |
| Add takes the size of a pixel panel at the first press, and a size above the limit says why | Patch | |
| A new fixture gets a mode with a dimmer and a colour, and not the last one in the file | Things, Patch | |
| Names fit in their place: while Record waits, on Fill the page and on a fader of 1 cell | Show | |
| The small pictures show the fixtures of the button, and no example lamps | Light | |
| Pixel panels can stand in a row on the stage, and Space evenly works with them | Things, Stage | |
| New cue stack records the values of the Programmer, as the large button beside it does | Changes, Show | |
| A fixture that gets no DMX is dark in the picture of the rig | Light | |
| A colour that waits below another one has a mark on the page | Acts, Show | |
| Enter in the Library adds 1 thing each time | Fabric | `patch.spec.ts`, "in 5 ways" |
| A long name does not push the last column out of a narrow panel | Fabric | |
| A change that changes nothing is no step of Undo | Changes | |
| Position FX are off for a group that cannot move, with the reason | Values | |
| The table of a cue stack does not move under the pointer while a chase runs | Show | |
| No mark stays behind: wires of an output, the frame, Blackout | Fabric | The frame and Blackout: `patch.spec.ts`, `window.spec.ts`. Open: the wires (I/O) |

## MIDI controllers

The words of the owner are in `OWNER.md`, part "MIDI controllers". The mockup has them from 863537a7 on. Its work ended with d0e81e4e. `BEHAVIOR.md`, part "MIDI controllers", says what the engine needs. The part Devices carries the first 4 rows.

| What the operator can do | Part | Proven by |
|---|---|---|
| He plugs a controller in, and it shows under "Found". Nothing uses it before he adds it | Devices | |
| The desk proposes the profile that fits the name of the port. He can select another one, "Generic MIDI" or a profile file | Devices | |
| He uses several controllers at the same time, also 2 of the same kind, each with its name, profile, page and mappings | Devices, Acts | |
| He unplugs a controller. It stays as "Not connected", keeps its mappings, and works again when it comes back | Devices | |
| The drawing comes from the profile: APC mini mk2 and Launchpad Mini MK3 | I/O | |
| A button shows the colour of its cue stack, also when the profile knows no LED for it | Acts, I/O | |

## Next slices

Independent steps run at the same time, with the rules in `harness/out/b4/SWARM.md`.

**Engine, in this order.** The tests of 2 to 7 are written, but no compiler has seen them. Apply the diffs, read the CONTRACT.md beside them, then start the build.
1. Things 3 is done.
2. The 3 answers for the menu File: `harness/out/b4/slice-files/`. Small. It makes `files.spec.ts` green.
   - Directly after it: **the new parts report their load.** The previews (how many, the time of each round, scripts with no answer) and the pictures of the Rig in the window (pictures in a second, the time of 1 picture) are in no report today. They go into the load, the metrics and the traces, in the form of `decisions/engine-view.md`. Tests first.
3. Values 1, Strobe, Pulse and Random by name: `harness/out/b4/values/slice1/` (DECISIONS.md). First its step 0 on the code of before: it prints the checksums for the test.
4. Values 2, what the selected fixtures can do: `harness/out/b4/values/slice2/`. The Programmer in the window waits for it.
5. Values 4, Go is never refused for an FX: `harness/out/b4/values/slice4/`. It takes 32 places, with no measurement before it, and the load shows how many are in use and how long the FX need. It is before Things 4.
6. Things 4, "Go" for this cue, a time for the next: `harness/out/b4/slice-go/` (run its `make.sh` after Things 3).
7. Values 3, the light of values before he sets them: `harness/out/b4/values/slice3/`.
8. Things 5: a cell is a thing, on 0, 1 or 2 pages. Gate 1 is judged there. Then Devices 1, the correct adapter: when the first of 2 DMX USB adapters is unplugged at a new start, its universe goes to the second one (ran: `harness/out/b4/devices/`).
9. Things 7 and 8, then Values 5 to 14, and Devices 2 to 5 for the layout I/O.

**Window:** the layout Programmer (`harness/out/b4/brief-programmer.md`, 17 slices). Its slice 2, the Rig, waits for nothing: tests first. Slices 1, 3, 4 and 5 wait for Values 2. Then 6 to 8 after Things 3, 9 after Things 4. The first round of `verify.js` on the layout Patch comes when `files.spec.ts` is green.

**Holes that the brief of the Programmer found in the engine, and their slice:**
- A colour on a dark fixture stays dark (ran). The mockup also sets the intensity. Values 5.
- Record of a cue into a cue stack that runs makes the light jump back to the old cue (ran: 128 to 255). A deed Record that shows the new cue: with Things 4 or directly after it, tests first.
- `Lights` must say which fixture gets no DMX: with Values 3. `choices` for a cue: Values 6.

**Briefs:** `harness/out/b4/brief-fabric.md` (18 slices of the window, at `/desk.html` until it replaces the old one), `brief-things.md` (11), `brief-values.md` (15), `brief-devices.md` (13), `brief-programmer.md` (17). Browser tests with a finished engine and no cargo: `harness/out/b4/browser-test.sh FILE`.

## Decisions taken for now (D3)

| Decision | What proves it wrong |
|---|---|
| An arrow never changes a slider, also not the Grand Master: he types a number. In the mockup, left and right change it | He expects that an arrow changes the level |
| In the search, Command Backspace deletes text, as in each text field of macOS, and is not Release. Blackout works there | He presses it in the search and expects Release |
| Quantity is 1 to 999 | He patches more of 1 type in 1 step |
| In Edit layout, a widget that he makes too small stops at its minimum and says why, as a border does. The drop keeps the minimum | He expects the old size back |
| The Grand Master follows the mouse wheel only after he used it, as each fader of the kit | A scroll over the dock changes the light by mistake |
| In a preview that runs, a new Hold, order or Time unit keeps the time since the press, so the preview can jump to another cue | He edits a chase, looks at its preview, and the jump disturbs him |
| Blackout, the Grand Master and Release cannot be removed from the dock. In the mockup only Blackout stays | He wants to take the Grand Master out of the dock |
| A press on an action that is off says why. The mockup says nothing at a press with the mouse | - |
| "Show this page" and "the faders set this" come 1 time, in their final form (`Act`), and not first as requests of their own | The new window needs them before Things, slice 5 |
| A running chase stays on its cue after a new order, timing, Time unit or Hold. Today it can jump | He expects that the chase starts its round again |
| When a page goes, its cue stacks stay in the show, as in the mockup. Today they go with it | He expects that they go |
| The first save of an old show copies the old file beside the new one. The app of today cannot read the new file | The copy is missing 1 time |
| The old window keeps its layouts until the new layouts replace it. So nobody moves it to `Screen`, which is about 30 changed tests for a window that goes away. Then the old window, the old commands and the old words in `crates/` go together, and the reader of old shows comes | The new window must run beside the old one with the same layouts |
| A preview that repeats in a new list goes on, and a topic with new values always gets its light 1 time | A window with many small pictures gets too many messages while he moves a value |
| When a script does not answer, a second preview of the same script file shows "no answer" too, and starts no more threads | 1 slow setting of a script stops good previews of the same script in real work |
| Undo and Redo of a screen always work, also above the limit for the size of the screens. Only a new change is refused | Shows get so large that a client cannot read them |
| Until Acts is done, a pad for the layout Programmer changes the faders only while a window is open | He uses the controller with no window |
| An RGBW panel on an output that says RGB sends 4 bytes for each pixel, and the desk says nothing. The part I/O gets a warning for it | The owner wants the desk to change the bytes |
| All open decisions in part 8 of `ARCHITECTURE.md` have the recommended option | The owner says another one |
| An address for many fixtures, and Close gaps over the universes, act at the first press. The mockup asks 1 time. OWNER.md: "No action asks", and Undo takes it back. Only Remove of all fixtures asks 1 time | He moves many fixtures by mistake in a show |
| A patch comes in from the menu File, which has only this entry until slice 9 | - |
| An FX does not go on over a newer steady look: the newer cue stack covers the channels that it sets, as today | The owner says that a colour FX must go on over a new colour |
| Release of 1 fixture out of a value of its group: this fixture is free of the Programmer, as today | He expects the value of the group again, as in the mockup |
| When all places for FX are full, the newest FX waits, and the desk says so | He wants that the newest one plays and the oldest one stops |
| All FX of a cue get their places together, or none. So a running cue that gets 1 FX too many shows its values with no FX until places are free | He adds an FX in a show, and the others of this cue stop |
| A new time or "Go" for the cue that shows counts from the edit, also at Undo. A new Speed, order or Time unit keeps the part that is done | He expects that the time that is over counts |
| With 1 cue that waits for Go, the cue stack goes through its cues in their order, and after the last one comes the first one | He wants PingPong, Random or One time with a Go in it |
| The show file has the serial number of a DMX USB adapter. Without it the light goes to the wrong one | He opens the show on a rig with another adapter and expects that it works at once |
| Art-Net is not in Devices. It can come after the layout I/O works | The owner needs it for a rig |
| Nothing uses a controller before he adds it, so an old show with no mapping needs Add 1 time. Tell the owner before the new version opens his shows | - |
| The name of the show is the name of its file. New opens the selector, because a show always has a file | He wants a show with no file at first |
| Another show stops all that plays, and the menu File says so before the press. A device that the new show does not use keeps its last light, as today | A lamp stays on after another show opens, and he does not know why |
| Strobe is in the group Intensity on the screen, as in the mockup. brief-values.md says Beam: change its test | He looks for it in Beam |
| Values of a cue: the widgets on the screen change the cue that is open for edit. R with no page records the next cue at once | He changes a cue and thinks that he changes the Programmer |
| The selection of the new window does not go to the controller until Acts | He selects in the window and moves a fader of the controller |
| A new cue stack is `Cue stack N`, 1 more than the highest number in a name. Its internal number never comes back | - |
| Strobe: 0 % is Off. When a type has several ranges of 1 kind, the first one with an amount counts | - |
