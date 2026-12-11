# Plan

The plan, the work items and the state of the project. This file replaces GitHub issues. Change a line here when its state changes.

State on 2026-12-09: the cuts CUT-LAB to CUT-ISSUES are done and pushed. The design rounds DESIGN-CUE-MODEL to DESIGN-AUDIO-PORT are decided. The agent harness HARNESS is in `harness/`.

## 1. Cuts

Done (the text is in `PLAN-HISTORY.md`): CUT-LAB, CUT-APC-PROTO, CUT-WASM, CUT-UI-CATALOG, CUT-AUDIO-IN, CUT-MUTATION, CUT-DOCS, CUT-CI, CUT-RUST-TESTS, CUT-WORKTREES, CUT-LASER, CUT-ARTNET-SACN, CUT-VIZ-RELAY, CUT-ISSUES.

Do the cuts first, in this order. After each cut, `cargo build --workspace` and the browser tests in `e2e/` must pass. Set the tag `before-cut` on `main` before the first cut.

Approved by the owner:

Make one commit on `main` for each cut. Commit and push often.

Known traps:

- Seven Rust test files read fixture files from `research/rig-viz/fixtures`. The same files are in `fixtures/qlcplus`.
- `scripts/up-run.mjs` starts the server of `research/rig-viz`. That server loads the prototypes from `research/386-apc-midi`.
- `scripts/check-licences.mjs` reads `mockups/package-lock.json`.
- `npm test` is one chain. It stops at `test:contract`, because the toolchain has no WASM target.
- On macOS the test `whole_performance` in `crates/engine-server` gets wrong DMX values. Find the cause before you remove tests.
- `crates/engine-slot` permits one engine on the machine. It goes with TEST-PARALLEL.

## 2. Harness

Done (the text is in `PLAN-HISTORY.md`): OUT-DEBUG, TEST-PARALLEL, TEST-PREPUSH, TEST-REPORT, TEST-STORY, RIG-SHOW, HARNESS.

- [x] REC-FRAMES Each fake DDP device (`e2e/ddp.ts`) and each fake DMX USB Pro adapter (`e2e/widget.ts`) records each frame that it gets, with its time and its sequence number, in a frame log for each test. A test fixture gives a test the frames of its devices. The report writes the time of each step and the channels that changed between 2 steps, and it keeps 2 runs: `reports/latest` and `reports/previous`. The test of this item is `e2e/frames.spec.ts`. (Q59, owner 2026-12-10, DESIGN 3.1)
- [x] CLOCK-VIRTUAL A debug build of the engine program starts with `--clock virtual`, and takes no machine slot. Each command runs 1 engine frame at once, and the server publishes the new picture directly. The debug route `POST /test/advance` runs the engine frames of a time span at full speed, with the schedule of the engine. Each output counts each frame that it wrote, and the next engine frame starts only after that. The DMX USB Pro has no wait for its link time and no drop in virtual time. Library loading and device discovery reach the UI when the engine time stands still. `scripts/release-shell.mjs` keeps `--clock virtual` and `/test/advance` out of a release. A Rust module test shows that 2 runs give equal frames. Measure the cost of one engine frame. (owner 2026-12-10, DESIGN 3.2)
- [x] CLOCK-UI The engine of each workflow test starts with `--clock virtual`. In a test, `clock.advance(ms)` runs a time span in parts, gives each recorded frame its engine time, and moves the browser clock. A count of frames that does not agree fails the test at that part. The gate command gets `--grep-invert "@slow|@hardware"`, and `--clock real` selects the real-time clock. The test of this item is `e2e/clock.spec.ts`. After REC-FRAMES, CLOCK-VIRTUAL. (owner 2026-12-10, DESIGN 3.2)
- [x] CHECK-RULES One module in `e2e/` has the checks over time as pure functions on the recorded frames: `expectValue`, `expectUnchanged`, `expectFade` and `expectNoDroppedFrames`. A check names a fixture and a channel. It reads the patch and the universes of each output at the time of the check, so a patch change in a test and more than one universe are correct. The parametrized test `e2e/checks.spec.ts` puts 4 faults into frame lists: an address off by one, a wrong Grand Master scale, a lost frame and a late fade. It checks the time, the fixture, the channel, and the values "got" and "want" of each failure. The report shows a small timeline for each fixture, with a mark at each failure. After REC-FRAMES. (DESIGN 3.3)
- [x] HARNESS-MEASURE Record the cost of each step in `run.log`: model calls (main and subagents apart), W (input + 5 x output + 0.05 x cache read + 1.25 x cache write), the largest context of one call, the calls of the prologue, and the cause of each try (first, gate-suite, gate-time, guard, review, block, owner). Add the usage of the scout and of the orchestrator. Each action that the script does in place of a model call gets a `BYPASS` line. The commit body gets one line with W, calls and bypasses. After the 5 changes below, compare W per committed slice over the next 10 slices with the baseline of 2.99M W, and check that the items still succeed: no fewer slices committed with no block, no more review fails, no more REPAIR commits or reverts, no longer flaky list. Keep a change only when the median and the sum of W fall. The analysis is `HARNESS-TURNS-ANALYSIS.md` in the notes folder of session `local_6aff00b6-270e-4aeb-add2-457c9bd61dd9`. Change `harness/` only when no step is active. Keep the gate and the review. Add a test to `harness/run.test.mjs`, and keep `node --test harness/run.test.mjs` green. The script does not select this item: a worker pane does it between steps. (owner, 2026-12-11)
- [x] DRIVE-LOOP `node harness/run.mjs run --panes tuios`: the existing run loop gets a TUIOS pane adapter in place of `agent()`. It starts a fresh pane with `HARNESS_ROLE`, types the repair text into a warm pane, types into the scout pane, and waits for the answer file. A warm retry runs the model that the step asks for. Each other receipt (stop, blocked, error, needs_input, no answer after 60 minutes, a pane that does not start, JSON that does not parse) goes to `harness/out/wake.json`, and the script ends with exit code 4. The orchestrator model then wakes only for a decision. Change `orchestrator.md` to match. The analysis is `HARNESS-TURNS-ANALYSIS.md` in the notes folder of session `local_6aff00b6-270e-4aeb-add2-457c9bd61dd9`. Change `harness/` only when no step is active. Keep the gate and the review. Add a test to `harness/run.test.mjs`, and keep `node --test harness/run.test.mjs` green. The script does not select this item: a worker pane does it between steps. (owner, 2026-12-11)
- [x] PROMPT-CONTEXT The script writes the fixed context into each prompt: the lines of `DECISIONS.md` whose marks the item names, the newest entry of the handover log, `git log --oneline -8`, `GLOSSARY.md` for test, build and review, and `scout.md` for plan and test. The prompts say "The context below is current. Read more only when you need it." They do not ask for `AGENTS.md`, because `CLAUDE.md` loads it. Remove the text on parallel agents from `harness/prompts/test.md` line 9, because parallel agents are off. The analysis is `HARNESS-TURNS-ANALYSIS.md` in the notes folder of session `local_6aff00b6-270e-4aeb-add2-457c9bd61dd9`. Change `harness/` only when no step is active. Keep the gate and the review. Add a test to `harness/run.test.mjs`, and keep `node --test harness/run.test.mjs` green. The script does not select this item: a worker pane does it between steps. (owner, 2026-12-11)
- [x] PARENT-SCOUT The first slice after a split starts at its test step with the scout report of its parent, when `git diff --name-only` from the HEAD at the start of the parent scout gives only `PLAN.md`. The report gets the line "From the scout of <parent> at <sha>". Otherwise the scout runs as today. The analysis is `HARNESS-TURNS-ANALYSIS.md` in the notes folder of session `local_6aff00b6-270e-4aeb-add2-457c9bd61dd9`. Change `harness/` only when no step is active. Keep the gate and the review. Add a test to `harness/run.test.mjs`, and keep `node --test harness/run.test.mjs` green. The script does not select this item: a worker pane does it between steps. (owner, 2026-12-11)
- [x] ORCH-HANDOVER The orchestrator hands over at an item boundary: after `done` gives done or split, when its context is above 150k tokens. Write the rule in `harness/prompts/orchestrator.md`. HARNESS-MEASURE shows the effect. The analysis is `HARNESS-TURNS-ANALYSIS.md` in the notes folder of session `local_6aff00b6-270e-4aeb-add2-457c9bd61dd9`. Change `harness/` only when no step is active. Keep the gate and the review. Add a test to `harness/run.test.mjs`, and keep `node --test harness/run.test.mjs` green. The script does not select this item: a worker pane does it between steps. (owner, 2026-12-11)
- [x] GATE-TRIAGE When the gate fails: a failed test with no tag of the item or its parent, in a file that is not in the diff, runs again twice. When both runs pass, the gate passes with a flaky line in `run.log`, the commit body and the review prompt. Else the warm build agent gets the parsed failures (file and line, title, first lines of the error) in place of the last 60 lines of output. The analysis is `HARNESS-TURNS-ANALYSIS.md` in the notes folder of session `local_6aff00b6-270e-4aeb-add2-457c9bd61dd9`. Change `harness/` only when no step is active. Keep the gate and the review. Add a test to `harness/run.test.mjs`, and keep `node --test harness/run.test.mjs` green. The script does not select this item: a worker pane does it between steps. (owner, 2026-12-11)
- [ ] RIG-CHECK A procedure for the rig check by hand before a release. (Q55)
- [ ] PORT-REFS Reference files for the two ports. A tool in the QLC+ fork plays fixed recordings. It writes the audio values of each block and the picture of each script. The owner supplies 2 or 3 short recordings. A Rust module test compares the audio values of each block with the reference files of the fork, in the tolerances of the fork. (M30)

## 3. Operator workflows

Done (the text is in `PLAN-HISTORY.md`): OUT-FIRST, OUT-SETUP, PATCH-GRID, FIXT-OPTIONS, GROUP-GRID, CUE-RECORD, PRIORITY, PALETTES, WHY-VIEW.

Each workflow has an end-to-end test: from a press in the real UI to the DMX values at the output. A workflow is done when its test passes. Build them in this order. The name of an item is a short mnemonic, for example OUT-DDP. A test shows the items that it covers with tags, for example `@OUT-DDP`. One deep test can cover many items. The order of the list is the build order.

- [x] EXEC-GRID Arrange Execute: a grid with pages, button modes Toggle, Flash and Hybrid, the hold setting of a button, Lock. (Q23, Q27, Q32, M23)
  - [x] EXEC-LAYOUT Add pages to Execute, move a button to another page, and set the size of a button in columns and rows. Select a page to see its controls while cue stacks on other pages keep their output; the desk refuses a size or move that covers another control, and the show file keeps each page and size. (Q23, Q32)
  - [x] EXEC-BUTTON-MODES Each new button in Execute has the mode Hybrid (tap starts or stops, long press plays while held), and its options also offer Toggle and Flash. Lock Execute to refuse each move, page, size or mode change while presses still play cue stacks. The show file keeps each button mode and the priority level of each cue stack (Normal by default), so High still has control after reopen. (Q23, Q27, M14, M15, M16)
- [x] MASTERS Grand Master, group masters and Blackout. (Q25, Q26)
  - [x] GROUP-MASTER Add group masters for groups in Playback. Each fader scales the intensity of the fixtures of its group only, multiplies with the Grand Master and with any other group master on the same fixture, and the show file keeps each group master and its level. (Q26)
- [x] CUE-FADE Fade a cue stack in and out in seconds. When it stops, its channels fade to the value below. Two cue stacks on one level: HTP for intensity, LTP for the other channels. The test reads the frames of a fake device, and `cue-record.spec.ts` does the same in place of its own `framesOf(udp)`. (Q17, Q24, M9, M20, M21)
  - [x] CUE-FADE-IN Set the Fade in time of a cue in seconds. When the cue stack starts, its fade channels go from the value below to the cue values in that time, and wheels, shutter and macro channels jump; the show file keeps the time. (Q17, Q24, M9, M20, M21)
  - [x] STACK-FADE-OUT Set the Fade out time of a cue stack in seconds. When it stops, its fade channels go to the value below (the next cue stack that controls the channel, or the home value) in that time, a Fade out of 0 s jumps, and the show file keeps the time. (Q17, Q24, M9, M20, M21)
  - [x] FADE-OUT-DEFAULT A desk setting gives the Fade out time of each new cue stack. Its first value is 0 s, and the show file keeps it. (Q17, Q24, M9, M20, M21)
  - [x] LEVEL-HTP-LTP Two cue stacks on one priority level: HTP for intensity and LTP for the other channels, in both start orders. This is the default rule of the desk and of the garage rig. (Q17, Q24, M9, M20, M21)
  - [x] CUE-RECORD-FRAMES `cue-record.spec.ts` reads the frames of a fake device with `network.plug` and `frames()` in place of its own `framesOf(udp)`. (Q17, Q24, M9, M20, M21)
- [x] RIG-VARIANTS One parametrized workflow test runs on calculated variants of `e2e/garage.bossylights`: a moved fixture, a DMX USB Pro output, and the rig with 8 universes of Q7. Code makes each variant from the garage rig, so no second show file is in git. The checks name fixtures, so they do not change. Put it directly after CUE-FADE. After CHECK-RULES, CLOCK-UI, *CUE-RECORD*. (Q7, owner 2026-12-10, DESIGN 3.5)
- [x] FLASH-FADE Set how a held button plays its cue stack: at once, or with the fade times of the cue stack. The default is at once, and the output shows the full values of the cue at the first frame of the hold. (Q23, Q27, Q32, M23)
- [x] STACK-FADER A fader for a cue stack: it sets the intensity, and zero stops the cue stack. The cue stack becomes the latest when the fader leaves zero. (Q33, M17, M18)
  - [x] STACK-FADER-START Set the control of a cue stack in Execute to a fader: when the fader leaves zero, the cue stack starts as the latest and the fader sets its intensity; zero stops the cue stack. The show file keeps the fader. (Q33, M17, M18)
  - [x] STACK-FADER-MOVE Move the fader of a running cue stack above zero: it changes the intensity of the cue stack, and the cue stack does not become the latest. Another cue stack that started later keeps its colour and position. (Q33, M17, M18)
- [x] SOLO-RELEASE Solo groups, the Running list and Release all. (Q28, Q29)
  - [x] RUNNING-STOP The Running list shows each cue stack that plays now, also from other pages of Execute. Press Stop on a cue stack in the list: it stops with its Fade out time, and the other cue stacks and the programmer stay. (Q28, Q29)
  - [x] RELEASE-ALL Press Release all: each cue stack stops and the programmer releases each value at once, the Running list is empty and the DMX output returns to the home values. Blackout stays as it is. (Q28, Q29)
  - [x] SOLO-GROUP Put cue stacks in a solo group in the options of a cue stack. When a cue stack of the group starts with its button or its fader, the other cue stacks of the group stop with their Fade out time, and a cue stack out of the group keeps on; the show file keeps the solo group. (Q28, Q29)
- [x] CHASE A cue stack with chase timing: order, and a fade time and a hold time for each cue. Remove the old type `Sequence` and its commands in the same change. (Q19, M3)
  - [x] CHASE-CUES Record a cue into an existing cue stack, so that the cue stack has Cue 1, Cue 2 and more. The cue stack runs from cue to cue on time in a loop, with a Fade in and a Hold for each cue in the options of the cue stack, and a cue step does not make the cue stack the latest. (Q19, M3)
  - [x] CHASE-ORDER Set the order of a cue stack with chase timing in its options: Loop, One time, Ping-pong or Random. (Q19, M3)
  - [x] SEQUENCE-REMOVE Remove the old type `Sequence` and its commands. The engine refuses `PutSequence`, and `Wave` stays until FX-2D. (Q19, M3)
- [x] CUE-TIMING A cue stack with cue timing: Go, Back, fade time, note. Change the timing setting of a cue stack. A cue refers to a cue stack. (Q20, M3, M4)
  - [x] CUE-GO-BACK Set the timing of a cue stack to Cue timing or Chase timing in its options. With Cue timing the cue stack waits on its cue until you press Go or Back in Execute, each step fades with the Fade in of the new cue and does not track, and each Go makes the cue stack the latest; the show file keeps the timing. (Q20, M3, M4)
  - [x] CUE-NOTE Write a note for each cue in the options of the cue stack. Execute shows the active cue and its note of a cue stack with Cue timing, and the show file keeps each note. (Q20, M3, M4)
  - [x] CUE-REFER A cue refers to another cue stack and plays its values, also after a change to that cue stack. The engine refuses a loop of references and the removal of a cue stack that a cue uses, Used by shows the cues that refer to a cue stack, and the show file keeps each reference. (Q20, M3, M4)
- [x] ENGINE-ONCE The suite builds the engine one time, before the Playwright workers start. Each worker starts that program and does not build it. Today each worker calls `cargoBuild` in the fixture `program` of `e2e/engine.ts`. macOS then refuses a program that one worker copies while another worker starts it. This failed the gate 3 times. (owner, 2026-12-11)
- [x] BUSK-PALETTE Busk with palettes: set the Fade field of the programmer, apply a palette, Release. (M22)
  - [x] PALETTE-FADE The programmer has the field "Fade", with the first value 0 s. Apply a colour palette or a position palette: each fade channel goes in a straight line from the output value to the palette value in the Fade time, wheels, shutter and macro channels jump at once (M20), and a fader move stays at once. (M22)
  - [x] RELEASE-FADE Press Release with a Fade time: each fade channel of the programmer goes in a straight line back to the value below in the Fade time, and wheels, shutter and macro channels jump at once (M20). A new value on a channel stops its fade, and Release all releases at once. (M22)
- [ ] DESK-FRAME The desk has a frame instead of one long column. A bar holds Blackout, the layout buttons, Lock, Release and the Grand Master. A press on a layout button shows its layout: Show, Programmer, Patch, Outputs, Stage. A fixed region at the right of Show holds Running and the Cue stack options. Options never open on the grid. "Store layout" with the field "Layout name" adds a layout button. The show file keeps each layout, as in MagicQ. Add the terms Layout and Store layout to `GLOSSARY.md` first. The design is in `desk-layout/ROUND2-BUILD.md` in the notes folder of session `local_9bf163b0-bef2-4b15-9a3d-11b25382620f`. (owner, 2026-12-11; desk layout round 2)
  - [ ] DESK-BAR Add the term Layout to `GLOSSARY.md` first. The desk has a frame instead of one long column: a bar holds Blackout, the layout buttons, Lock, Release and the Grand Master, and a press on a layout button shows its layout: Show, Programmer, Patch, Outputs, Stage. (owner, 2026-12-11; desk layout round 2)
  - [ ] OPTIONS-SIDE A fixed region at the right of Show holds Running and the Cue stack options. Options never open on the grid. (owner, 2026-12-11; desk layout round 2)
  - [ ] STORE-LAYOUT Add the term Store layout to `GLOSSARY.md` first. "Store layout" with the field "Layout name" adds a layout button, and the show file keeps each layout, as in MagicQ. (owner, 2026-12-11; desk layout round 2)
- [ ] TEST-QUALITY A test checks the change that the subject must show, not an absolute value that is not the contract. 2 Rust tests in `crates/engine-server/tests/show.rs` fail since GROUP-MASTER (`82a7679c`): `a_show_open_is_atomic_if_admission_runs_out_of_room` (line 997) and `a_show_opens_whole_or_not_at_all` (line 1085). They expect that a show open takes 2 places of the 256 places of the queue. Since GROUP-MASTER it takes 3. The engine is right. The gate runs only `npm run test:e2e`, so no check saw it. The rule is in `DECISIONS.md`, section Rules, directly after the rule on end-to-end tests: a test measures the state before the action, does the action, and checks the change that the action must cause (the delta or the relation), not a fixed absolute state that includes other things. 1) Assess all Rust tests under `crates/` (335 test functions in 105 files) with this rule. A test fails the assessment when a change in another feature can break it, for example a fixed count of queue places, a command count, a byte position or a fixed size. Write the findings under the rule in `DECISIONS.md`. 2) First repair the 2 failed tests: test the property, not the number. For example, fill the queue until the desk refuses the open, then check that a refused open leaves the show unchanged and that an open that fits is whole. 3) Repair the other tests that the assessment finds. 4) Write the time of `cargo test -p engine-server` in the answer. The owner decides if it joins the gate, with the suite time as a budget. A module test stays only at the public API of a crate. No unit tests. (owner, 2026-12-11)
- [ ] PATCH-CUES Remove fixture removes the fixture from each cue, as the delete of a fixture in MagicQ. The cue keeps its other fixtures. Move fixture: the cues follow the fixture, because a cue holds the fixture and not the address. A cue stack that runs plays at the new address at once. (owner, 2026-12-11)
- [ ] UPDATE Update: each value goes back to its source, a cue or a palette, after you confirm the list. Undo the last change. (Q22, M13)
- [ ] RECORD-OPTIONS Record options: all attributes of the fixtures that you touched, and the full output. A group entry: add a fixture to the group, and the cue controls it. (M6, M7)
- [ ] TEMPO Tempo: a BPM number, tap tempo, a speed multiplier for each cue stack. A button starts its cue stack now, on the beat or on the bar. (Q30, Q33, Q40, M10)
- [ ] EXECUTE-CONTROLS More kinds of control in a cell of Execute: Go and Back with the active cue and the next cue, an XY pad for the position of a group, the colour palettes of a group, a group master, Tap tempo with the tempo. A cue stack whose cue refers to a cue stack gets one more row of Go and Back for each level. The page options have "Columns" and "Rows", 8 by 8 at first. Only an 8 by 8 page mirrors the MIDI controller one to one. The Cue stack options have the field "Name". (owner, 2026-12-11; desk layout round 2)
- [ ] BEAT-AUDIO Beat from audio and from VirtualDJ over OS2L. Audio comes from an input device. You select the tempo source. The test uses a fake OS2L server that sends each beat at an engine time. For the tempo source Audio, a debug build of the engine has an audio input for tests that gives the samples of a file by engine time, and a script makes a click track with the exact time of each beat. After CLOCK-UI. (Q40, M27, M29, DESIGN 3.4)
- [ ] FX-2D 2D FX: a HUE Matrix script from the script folder runs on a group and reacts to audio. It has RGB and RGBW output, rotation, mirror and beat transforms. A speed fader and a size fader control the selected FX. The check `expectPeaksOnBeats` goes into the module of CHECK-RULES, and the fault "late beat" goes into `e2e/checks.spec.ts`. A cue refers to the FX. Remove the old types `Pattern` and `Wave` and their commands in the same change. (Q18, Q30, M4, M24, M25, DESIGN 3.4)
- [ ] SONG-RUN One workflow test plays a song of 4 minutes in virtual time, with audio and 2D FX, through the real UI. It checks the peaks on the beats with `expectPeaksOnBeats`, that no frame is lost, and that 2 runs give equal frames. Put it directly after FX-2D. After CHECK-RULES, BEAT-AUDIO, *FX-2D*. (DESIGN 3.4)
- [ ] OLD-WORDS The old words are not in the code of the engine, the API and the UI as names for a cue, a cue stack or an FX. The old words are Look, Scene, Chaser, Cue list, Effect, Step, Sequence, Pattern, Wave and Rank. A search checks this. Do it before NIGHT-V1. (M2)
- [ ] FADER-CHANNELS A fader controls a channel group, for strobe, fog and haze. It has control on the level High and releases at zero. Channel faders and DMX monitor. (Q31, Q2, M19)
- [ ] SHOW-FILE Show file: New, Open, recent files, automatic copies, the last file opens at start. The show file has a version number. (Q45)
- [ ] APC-MINI APC mini mk2: the built-in profile mirrors a page, pickup, LED feedback, Learn. The test uses a fake MIDI controller, as the fake adapter of `e2e/widget.ts`. It sends pad and fader input and records the LED feedback of the engine. (Q37, Q38, Q39)
- [ ] VISUALIZER Visualizer: each patched fixture shows live in rows by group. It has 2D and 3D. 2D is the first picture in Show, 3D only in Stage. 3D draws at 30 frames a second at most and stops when it does not show. The view head shows the frames per second and the frame time. A laser does nothing for now. (Q43, Q44; owner, 2026-12-11; desk layout round 2)
- [ ] FX-MOVE Movement FX for pan and tilt. They move around the position below them. (Q2, M11)
- [ ] PROGRAMMER-LAYOUT The layout Programmer. At the bottom, the fixture selection: one button for each group and each fixture, with a small live picture of its colour and intensity, and a mark when the programmer holds a value. At the right, the attribute rail: Intensity, Colour, Position, Beam, FX, Channels, Palettes. The centre shows one attribute in real units, with a small 2D preview of the selection. A fader controls each linear value: intensity, strobe speed, each other speed, and pan and tilt beside the XY pad. Colour has a colour palette for each colour. Search finds a fixture, a group or a palette by its name. (owner, 2026-12-11; desk layout round 2)
- [ ] PROGRAMMER-CHANNELS The attribute Channels in the Programmer: one fader for each channel of the selected fixtures, with the channel name, the DMX value and the name of the QXF capability at that value. You can select more than one channel, type a value, and type a range of channels. The engine applies these values last. (owner, 2026-12-11; desk layout round 2)
- [ ] WHY-SOURCES The Why view lists each source of the attribute, the source in control first. Each line gives the reason for control, the time that it is on, and "by hand" or the cue stack and the cue that started it, for example "by Sodium and steel, Cue 3". Then the masters with the value before and after, and a graph of the value in the last 60 s. (owner, 2026-12-11; desk layout round 2)
- [ ] APC-PROGRAMMER While the layout Programmer shows, the whole APC mini mk2 is a control surface for it. The 8 buttons at the right select the attribute: 7 attributes, and Record. The 8 buttons below select a row of the panel. Shift and a button below select the next bank of 8 fixtures. Faders 1 to 8 set the linear values of the attribute that shows, with pickup. Fader 9 stays the Grand Master. In Colour, the pads are a field of colours: the columns are the hue and the rows are the saturation. A press on one pad gives each selected fixture that colour. A press on 2 pads at the same time spreads the colours between them over the selection. The LED of each pad shows its colour. A ring on the screen marks the control of the last change. (owner, 2026-12-11; desk layout round 2)
- [ ] SHOW-HOUR This item replaces TEST-NIGHTLY. One test with the tag `@slow`, in its own file, has 2 modes. In virtual time it runs the garage show for 1 hour of show time through the engine API, and checks that no frame is lost, the rules that are always true, and that 2 runs give equal frames. With `--clock real`, a receiver with time stamps of the kernel (from `crates/engine-server/examples/delay_agreement.rs`) checks 0 lost frames, a frame interval below 25 ms at 60 Hz and below 30 ms at 44 Hz, and a limit for the memory. Put it directly before NIGHT-V1. After CLOCK-UI, CHECK-RULES, *CUE-RECORD*. (Q59, owner 2026-12-10, DESIGN 3.6)
- [ ] NIGHT-V1 The owner busks one full night by hand on the garage rig. This is version 1. (Q6)
- [ ] TIMELINE After version 1: record what you busk, and play it on a timeline. (Q6)
- [ ] LAUNCHPAD After version 1: a built-in profile for the Novation Launchpad, as for the APC mini mk2, with Learn and LED feedback. (owner, 2026-12-11)
- [ ] UNDO After version 1: undo the last change of the show. (owner, 2026-12-11)
- [ ] LARGE-RIG After version 1: a design round for larger rigs, with a larger rig variant: pinning, search across the show, and fast changes of many fixtures. (owner, 2026-12-11)

## 4. Design rounds with the owner

Done (the text is in `PLAN-HISTORY.md`): DESIGN-CUE-MODEL, DESIGN-RELEASE, DESIGN-HUE-PORT, DESIGN-AUDIO-PORT, LICENSE-GPL, LICENSE-LEDFX.

The owner decided these rounds on 2026-12-09. The decisions are in `DECISIONS.md`, with the mark `(M n)`.

Work that follows from the rounds:

- [ ] HUE-SCRIPTS-RUN Test that all 70 scripts run in the JavaScript engine. Measure the time of one call. Do it before FX-2D. A Rust module test compares the picture of each of the 70 scripts with the reference files of the fork. (M24)
- [ ] DESK-LAYOUT The last layout round with the owner. A composable design language, a layout as data, and the screens of the whole desk, from MagicQ with our rules. Fable builds two opposite concepts as desks of the Theory Lab, next to the Fable and Gemini desks of the bake-off, and publishes the Lab as an artifact where the owner rates and comments. The Lab stays on its branch `claude/theorylab-stage-624a86`. The brief is `desk-layout/BRIEF.md` in the notes folder of session `local_9bf163b0-bef2-4b15-9a3d-11b25382620f`. The harness does not select this item. Do it before NIGHT-V1. (owner 2026-12-11)

## 5. Handover log

Add one entry for each handover: done, next, traps.

Older entries are in `PLAN-HISTORY.md`.

### 2026-12-11, orchestrator 5

- Done: EXEC-BUTTON-MODES (`c846dceb`), GROUP-MASTER (`82a7679c`), REC-FRAMES (`237425b6`), CLOCK-VIRTUAL (`4e3c1cab`), CLOCK-UI (`c3d10f9e`), CHECK-RULES (`b92f5a46`). No step is active. The next item comes from `next`.
- Owner decisions 2026-12-11:
  - Accepted the 8 show recording test items and the 7 text changes (`b9640a83`). The held section is gone.
  - The scout stays at one run for each slice (maximum quality).
  - The test agent can write `DECISIONS.md` and `GLOSSARY.md`.
  - DESK-LAYOUT (`d738672e`): the Fable pane `scenario-recording-format` built the Theory Lab with 4 desks (Fable, Gemini, concept A "Fixed desk", concept B "Free workspace") as the artifact "Desk layout round 1" (https://claude.ai/artifact/KLVVLDz36mz7KBR6xXkCr4). Commit `d36384cc` on `wip/photoreal-people` in the worktree `.claude/worktrees/theorylab-stage-624a86`, not pushed. The brief and `STATUS.md` (8 open questions) are in `desk-layout/` of the notes folder of session `local_9bf163b0-bef2-4b15-9a3d-11b25382620f`. The owner rates; round 2 follows the ratings.
- Harness changes: the hook acts only with `HARNESS_ROLE` (each pane starts with `--env HARNESS_ROLE=<phase>`); the test agent writes `DECISIONS.md` and `GLOSSARY.md`; a review blocker in `e2e/workflows/` goes to `retest`; the answer `already_there`; `rebuild <ID>` (once for each item, when no question waits for the owner); `run.log` gives the models and the tokens of each step.
- Reviews in the notes folders: `REVIEW-HARNESS.md` (in `test-data-design/` of `local_9b79b35b-…`) and `REVIEW-PRODUCT-AXIOMATIC.md` (in `local_9bf163b0-…`). The product review has 3 questions for the owner: Remove fixture and cues, HTP on a fixture with no dimmer (before CUE-FADE), Record when Execute is full.
- Open for the owner:
  - 2 Rust module tests in `crates/engine-server/tests/show.rs` fail since GROUP-MASTER (a show open queues 3 commands, not 2). The gate runs only the end-to-end suite, so nobody sees it. A repair item is not in the plan.
  - The gate failed once from a race: each Playwright worker runs `cargo build` and copies the engine program while other workers start it, and macOS Gatekeeper refuses the start. A test agent can build the program once before the workers start.
  - The UI is one long column with no navigation. DESK-LAYOUT is the answer.
- Traps:
  - `tuios respond` refuses an agent. A question in a pane needs the owner at the keyboard.
  - The helper scripts `step.sh`, `cycle.sh` and `wait.sh` of orchestrator 5 are in `/private/tmp/claude-501/s/987539030296/scratchpad/`. `step.sh` also types the repair text into a warm pane. `cycle.sh done` starts only fresh steps; for a warm step run `step.sh` after it.
  - A push runs the gate first (pre-push hook), so it takes about 2 minutes.

### 2026-12-11, orchestrator 6

- Done: CUE-FADE (5 slices: CUE-FADE-IN `ffdf5ca9`, STACK-FADE-OUT `12deb42d`, FADE-OUT-DEFAULT `cc105779`, LEVEL-HTP-LTP `ab90ae9c`, CUE-RECORD-FRAMES `a7b3628c`), RIG-VARIANTS (`66df887d`), FLASH-FADE (`bacc520e`), STACK-FADER (`826e5241`, `d726de40`), SOLO-RELEASE (`06e17be3`, `6563f2e5`, `0cd78fb5`), CHASE (`fecc1f1e`, `91856a43`, SEQUENCE-REMOVE `080da742`), CUE-TIMING slices CUE-GO-BACK (`ba5aba06`) and CUE-NOTE (`e5b190f5`). No step is active. Next: the third slice of CUE-TIMING (a cue refers to a cue stack).
- CUE-GO-BACK used its one `rebuild`. Then the owner rule for a test helper gave a `retest`: the loop end of `chaseChecks` is `at < end - PERIOD / 2`.
- Owner decisions 2026-12-11:
  - 6 group masters are enough. The limit is the byte `follows` of a channel in the engine.
  - FADER-CHANNELS stays at its place.
  - Joins of Fable (`9544de61`): AUDIO-TEST-IN is in BEAT-AUDIO; the speed and size faders and `expectPeaksOnBeats` are in FX-2D. The analysis is `join/ANSWER.md` in the notes folder of session `local_6aff00b6-…`.
  - Tokens count, not time. `parallelAgents` is false. The suite time is a budget: over 120 s gives a line in `run.log`, not a failure (`9544de61`).
  - Sizes (`2f7d22ec`): no small; normal is Sonnet xhigh; hard is Opus xhigh, only for a new model or algorithm in the engine. A retry of normal gets Opus xhigh.
  - The operator manual is on GitHub Pages from the branch `gh-pages` (worktree `.claude/worktrees/gh-pages`, push with `--no-verify`). The status is `manual/STATUS.md` in the same notes folder. The workflows `probe 566` and `reset probe` are off.
  - Desk layout round 2 is published (`desk-layout/STATUS-ROUND2.md` in the notes folder of session `local_9bf163b0-…`, commit `5cc5fbe6` on `wip/photoreal-people`). The owner rates it.
- Open for the owner:
  - The engine start race (macOS refuses a program that a Playwright worker copies while another starts it) failed the gate 3 times. A plan item to build the engine once before the workers start?
  - Move OLD-WORDS directly after SONG-RUN, as Fable recommends?
  - Delete 34 old remote branches and 1,189 old workflow runs?
  - PORT-REFS needs 2 or 3 recordings of the owner before BEAT-AUDIO.
  - The 8 questions of round 2.
- Traps:
  - Change `harness/` only with no active step. The script refuses a step when a file in `harness/` changed.
  - A retry can raise the model (Sonnet to Opus). The warm pane keeps its model; the TUIOS path sets only the effort. For a start race this is correct.
  - A Copilot pane needs `--allow-all-paths`. A Claude pane with `--add-dir` stops at a trust question.
  - The helper scripts of orchestrator 6 are in `/private/tmp/claude-501/s/542385645599/scratchpad/`.

### 2026-12-11, orchestrator 7

- Done: CUE-REFER (`7bb86004`), ENGINE-ONCE (`e908dc2a`), BUSK-PALETTE (slices PALETTE-FADE `8136873f`, RELEASE-FADE `678503f6`). DESK-FRAME is split into DESK-BAR, OPTIONS-SIDE and STORE-LAYOUT (`23c4cb1d`). No step is active. Next: DESK-BAR.
- Harness items (section 2), built by the pane `harness-dev` between steps: HARNESS-MEASURE `6fa2f330`, DRIVE-LOOP `3958e339`, PROMPT-CONTEXT `08b3bf69`, PARENT-SCOUT `3d289dfe`, ORCH-HANDOVER `a57c1f9d`, GATE-TRIAGE `6c9785e5`. `node --test harness/run.test.mjs`: 72 pass. The orchestrator now follows "The drive" in `harness/prompts/orchestrator.md`: `node harness/run.mjs run --panes tuios --once`. The first drive is not tried yet.
- Owner decisions 2026-12-11:
  - New items: ENGINE-ONCE; DESK-FRAME, TEST-QUALITY, PATCH-CUES after BUSK-PALETTE; EXECUTE-CONTROLS after TEMPO; PROGRAMMER-LAYOUT, PROGRAMMER-CHANNELS, WHY-SOURCES, APC-PROGRAMMER after FX-MOVE; VISUALIZER has 2D and 3D; LAUNCHPAD, UNDO, LARGE-RIG after version 1 (`2189e906`). OLD-WORDS is after SONG-RUN (`7deb975d`).
  - `DECISIONS.md`: Go keeps a cue stack that you started by hand, and no "Loop" setting; Remove fixture removes it from each cue; cues follow Move fixture; a test checks the change that the action causes, not a fixed state; the first slice after a split can use the scout of its parent.
  - The 34 remote branches stay. The 1,189 old workflow runs are deleted.
  - HARNESS-MEASURE compares W per committed slice over the next 10 slices with the baseline of 2.99M W.
- Open for the owner:
  - PORT-REFS: the owner makes 3 recordings (steady beat, breakdown, no beat), WAV 48 kHz, music that may be public, in `reference/audio/`.
  - TEST-QUALITY step 4: does `cargo test -p engine-server` join the gate?
- Traps:
  - A Copilot scout asked for approval to read a file outside the repository (DESK-FRAME). Put files for workers in `harness/out/`.
  - The notes of orchestrator 7 (questions, desk drafts, statuses) are in the notes folder of session `local_6aff00b6-…`.

## 6. Removed code: where to find it

The list is in `PLAN-HISTORY.md`.
