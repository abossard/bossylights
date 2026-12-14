# Decisions

The owner made these decisions in two interviews on 2026-12-09. `(Q n)` is a question of the first interview. `(M n)` is a question of the design interview for the cue model. A new decision of the owner replaces a line here.

## Rules

- One product: one coherent lighting desk. In function it is a clone of QLC+.
- Work on the elements that the operator sees and operates. Each feature works from end to end.
- Parts that do not serve the one product leave the repository.
- All text for the user follows ASD-STE100. Each thing has one precise name, the name that a lighting designer uses.
- A thin slice that works from end to end comes first, with its test. Then the feature and the test grow together.
- End-to-end and integration tests come first. Module tests at the public API of a crate are acceptable, with lower priority. No unit tests.
- A test checks the true change that the action must cause, not a fixed state that includes other things. It measures the state before, does the action, and checks the change: the delta or the relation, with no fixed absolute number. For example, a start can add 1 place to the queue; a test must not break for that. A test is wrong when a change in another feature can break it. (owner, 2026-12-11)
  - Assessment of the Rust tests under `crates/` (2026-12-12): 424 test functions in 98 files. The crates with tests are `engine`, `engine-core`, `engine-server`, `fixture-library`, `looks`, `outputs`, `rig`, `show-file` and `wire`.
  - A finding is a test that a change in another feature can break. Each finding is repaired, or an item of `PLAN.md` repairs it, or this list says that no item exists.
  - Repaired by QUEUE-DELTA. Each test measures the room or the commands of its own action:
    - `crates/engine/tests/routes.rs` counted `QUEUE - 2` fillers. It now fills the queue until a send is refused, empties it with a wake, and sends one filler less before the grab update.
    - `crates/engine-server/tests/scenarios/wire/show_outputs.rs` expected `3 + outputs.len()` commands. It now measures the open of a file with no output on a new engine. An open with outputs queues that count and one more for each output.
    - `crates/engine-server/examples/send_to_frame.rs` gave 226, 227, 256 and 30 as numbers, and a burst was `QUEUE - waves` presses. The example now measures the room of one wake: it fills the queue until a send is refused, then a wake empties it. A burst is the swaps and a press for each other place of that room. The test derives the levels of the first 4 channels from the presses.
    - `crates/engine-server/tests/routes/route_edits.rs` sent `QUEUE` holds before a wake. It now wakes after each hold.
    - `crates/engine-server/tests/scenarios/wire/health_on_the_wire.rs` checked the API version as the number 25. The line is gone. `crates/wire/tests/wire.rs` checks the version against `ui/src/engine-api.ts`.
  - Repaired by SHOW-OPEN-ROOM: `crates/engine-server/tests/show.rs`. The 2 tests of a show open took 2 places. They now find the room that the open needs.
  - Repaired by WIRE-FIELDS. A test that reads the picture checks the fields that its action changes. `holds` in `crates/engine-server/tests/common/mod.rs` tests that the picture has each field that the test names.
    - `crates/engine-server/tests/patch.rs`, `crates/engine-server/tests/patch/hero_beams.rs` and `crates/engine-server/tests/scenarios/wire/pixels.rs` compared the whole `FixtureOptions`. A patch changes no option, so they name the fields of the row of the patch only.
    - `crates/engine-server/tests/saved_cue_at_manual.rs` and `crates/engine-server/tests/scenarios/wire/who_wins_on_the_wire.rs` compared the whole `Play`. A start changes the look, the priority and the state, so they name these fields only.
  - Repaired by SHOW-FILE-DELTA: the show file tests of `crates/show-file/tests/`.
    - `crates/show-file/tests/file.rs` found a broken place from a fixed line and column. It now computes them from the written text. It used the number 2154 for the room of the outputs. It now uses `OUTPUTS_ROOM`. The read-back test failed on the default cue stack options, because the file leaves them out. It now compares the rows and the plan of each look.
    - `crates/show-file/tests/rows.rs` subtracted each room constant from `LOOKS_ROOM`. It now subtracts `BESIDE_ROWS_ROOM`, the one sum that `LOOKS_ROOM` adds to the rows.
  - Repaired by PUBLIC-API-TESTS. The rule "No unit tests" forbade 11 tests. Each line names a unit test and its successor: the moved test, or an existing test that covers it.
    - `crates/engine-server/src/lib.rs` had 7 tests in its `cfg(test)` module:
      - `a_picture_joins_the_looks_and_holds_of_its_own_snapshot_when_revision_b_overtakes_it` is in `crates/engine-server/tests/scenarios/wire/front_on_the_wire.rs`. It reads the pictures with Query and Subscribe.
      - `a_press_pays_for_its_moment_as_the_history_table_says`, `an_ended_grab_leaves_the_spare_for_release_all` and `a_stalled_reader_holds_at_most_the_history_of_hold_presses_on_all_16384_lights` are `a_stalled_reader_holds_at_most_the_history_of_hold_presses` in `crates/engine-server/tests/scenarios/wire/front_on_the_wire.rs`. It holds the tick and sends hold presses until the history refuses one. It gives no size of the history.
      - The moment of all 16,384 lights fits in one revision: a check in `crates/engine-server/src/lib.rs` proves it when the crate compiles. Over the API, so many held lights stop at the work limit of the engine first.
      - `a_press_behind_an_edit_turn_is_in_the_very_next_frame` is in `crates/engine-server/tests/scenarios/wire/front_on_the_wire.rs`. The hook `hold_edit_turn` of `test-support` holds an edit turn with the gate and the front. Edit turns a and b and a press queue behind it. The press goes before b, and it is in the very next frame before the edit of b is accepted.
      - `a_save_that_waits_for_the_show_writer_holds_no_turn` is in `crates/engine-server/tests/scenarios/wire/front_on_the_wire.rs`. The hook `show::hold_write` of `test-support` holds the writer of the show. Meanwhile a second client sends a press and an edit.
      - `an_output_edit_that_waits_for_a_cutover_holds_no_turn` is in `a_second_clients_picture_keeps_the_old_run_until_the_reroute_is_accepted` in `crates/engine-server/tests/scenarios/reroute/reroute_drain_seen_by_a_second_client.rs`. While a reroute waits for the drain, a third client sends an output edit of the same output, and it waits for the cutover. Meanwhile a second client sends a press and an edit, and both go. The output edit is answered only after the drain.
    - `crates/engine/src/tick/tests.rs` had 1 test: `scorecard_stamps_the_admission_and_the_device_handoff` is in `crates/engine/tests/health.rs`. It takes the command numbers from `Sender::sent`, not 1, 2 and 3.
    - `crates/engine-server/src/main.rs` compiled 1 test into the program: `an_unwound_tick_closes_clients_and_exits_without_replacing_the_last_frame` is in `crates/engine-server/tests/process/tick_failure.rs`, in the test target `process`. Its child process serves with `serve_on`.
    - `crates/engine-server/examples/send_to_frame.rs` had 2 tests. The example and the tests share the bursts in `crates/engine-server/examples/shared/burst.rs`.
      - `a_burst_at_the_limit_fills_one_wake_with_manual_sends_and_thirty_swaps` is in `crates/engine-server/tests/benchmark.rs`.
      - `measured_rigs_patch_all_the_pixels_and_run_the_expected_roots` is in `crates/engine-server/tests/benchmark.rs`.
  - Repaired by ENGINE-TESTS-DELTAS. No test in `crates/engine/tests/` and `crates/outputs/tests/` sleeps, and each test reads a frame as a delta from the frame that it starts at. `crates/outputs/tests/test_waits/mod.rs` checks both folders.
    - `crates/engine/tests/stalled_free_thread_bounds.rs` computed `returns - 2` and so assumed that the setup takes 2 returns. It now sends swaps until the return entries are full and the engine refuses one.
    - `crates/engine/tests/loop_budget.rs` and `crates/engine/tests/sequence_admission.rs` waited for frames 1, 2 and 3 of the mock. They now count from the frame that each test starts at, and `Wakes::written` waits for the frame of each wake.
    - `crates/outputs/tests/ddp_loopback.rs` sent 120 frames at the rate of the output and expected the first refusal before frame 5. It now sends until the first refusal, and the frame after it is failed too. The host limits how often it answers, so the test checks no time in which the output stays failed.
    - `crates/outputs/tests/dmx_usb_pro.rs`, `crates/engine/tests/mock/mod.rs`, `crates/engine/tests/lane.rs` and `crates/engine/tests/patch.rs` slept in each loop that looks again. Such a loop now lets the other threads run, and the pace of the DMX USB Pro port thread is a count of these looks.
  - No finding: the tests of `engine-core`, `fixture-library`, `looks`, `rig` and `wire`. `crates/engine-server/tests/admit.rs` and `crates/engine-server/tests/linked_sequences.rs` use `QUEUE` only as the limit of a loop that stops at the first refusal.
- A test has no time limit that a functional requirement does not give. (owner, 2026-12-12)
  - The hardware checks of `scripts/hardware-run.mjs` take `--wait 0` as no time limit, as Playwright takes `timeout: 0`. The Rust tests give `--wait 0`. With no `--wait`, the owner keeps the 20 s at the rig. (A 74)
- One harness lets a person or an agent develop and test the software quickly.
- All work is on `main`, in the main checkout `/Users/abossard/Desktop/projects/bossylights`. No agent, worker, scout or harness makes a worktree, a branch, a copy of the repository, a read copy of a file, its own target folder (`CARGO_TARGET_DIR`) or its own session folder in or beside the repository. Scratch files go into `harness/out/`, and build output goes into the shared `target/`. (owner, 2026-12-12)

## Product

- The user is a working operator: small clubs, mobile rigs, DJ sets. (Q1)
- Version 1 has all eight areas: patch, cue stacks with an editor, FX, Execute, channel faders with DMX monitor, output setup, MIDI controller with LED feedback, timeline. (Q2)
- The desk does the QLC+ jobs with a better model where one exists. (Q3)
- No import of QLC+ workspaces. (Q4)
- Version 1 runs on a macOS laptop. (Q5)
- The acceptance test of version 1 is one full night that the owner busks by hand. Recording and timeline come directly after. Autopilot is version 2. (Q6, Q41, follow-up)
- The largest rig has up to 8 universes, with pixel strips. (Q7)
- One operator, plus one remote control later. No work on the code for many windows. (Q48)

## Words

- The UI uses the MagicQ words: Cue, Cue stack, Playback and FX. (M2, follow-up)
- All that you play is a cue stack. A cue stack with one cue replaces the scene. A cue stack with chase timing replaces the chaser. A cue stack with cue timing replaces the cue list. (M2, M3, follow-up)
- The words Look, Scene, Chaser, Cue list and Effect are not in the UI. (M2, follow-up)
- The view for the show is Execute. Its controls are Button and Fader. A button or a fader that plays a cue stack is a Playback. Pad is a control on a MIDI controller. (M2, follow-up)
- Fixture, Fixture type, Head, Attribute, Intensity, Grand Master, Priority, Visualizer: see `GLOSSARY.md`.
- Arrange, Region, Undo, Hide view and Remove layout are terms of the UI: see `GLOSSARY.md`. View is a term since desk layout round 1. (owner, 2026-12-14)

## Patch and fixtures

- The patch UI is a universe grid: you put a fixture on a free address. (Q10)
- On the universe grid, a press on a cell of a fixture selects that fixture, and its block shows the mark of a selected option. A press on a free cell selects its channel. "Move fixture" moves the selected fixture to the Universe and Address fields, as a readdress in the MagicQ patch. (A 7)
- "Remove fixture" removes the selected fixture from the patch, as the delete of a fixture in the MagicQ patch. Its block goes from the grid and its channels at the output go to 0. (A 8)
- "Remove fixture" also removes the fixture from each cue, as the delete of a fixture in MagicQ. The cue keeps its other fixtures. (owner, 2026-12-11)
- After "Move fixture", the cues follow the fixture, because a cue holds the fixture and not the address. A cue stack that runs plays at the new address at once. (owner, 2026-12-11)
- Options for one fixture: pan and tilt limits, maximum intensity or dimmer curve, exclusion from Grand Master and Blackout, home position and default values. No invert. (Q11)
- The options of a fixture with pan and tilt have the fields "Minimum pan", "Maximum pan", "Minimum tilt" and "Maximum tilt", in degrees. At first they show the full travel of the fixture type. A pan or tilt outside the limits gives the limit at the output. (A 10)
- The options of a fixture have the choice "Dimmer curve", with "Linear" and "Square law", and the field "Maximum intensity" in percent. At first they are Linear and 100. The output gives the curve of the intensity, times the maximum. Square law gives the square, so 50% gives 25%. MagicQ has a curve and a maximum level for each channel in the patch. (A 12)
- Each group is a grid. A list is a grid with one row. (Q12)
- A new group is a list in the order of selection, as a MagicQ group keeps the order of its heads. The programmer shows the grid of the last group button that you press. A press on the cell of a fixture selects that fixture. A press on a free cell selects the cell, and "Move fixture" moves the selected fixture there, as on the universe grid. "Columns" and "Rows" set the size of the grid, and each fixture keeps its cell. The desk refuses a size that leaves a fixture outside the grid. (A 13)
- The patch has the button "Add pixel panel", as "Add RGB Panel" in QLC+. The fields "Columns" and "Rows" set the size of the panel. The desk patches the panel at the Universe and Address fields as one fixture with the name "Pixel panel". Each pixel is a head with a red, a green and a blue channel. QLC+ makes one fixture for each row. (A 14)
- The desk makes the group when you add the pixel panel, as "Add RGB Panel" in QLC+ makes a fixture group with the grid of the panel. The group has the name of the panel and one pixel on each cell, row by row. When a group has that name, the new group gets the first free name of "Pixel panel 2", "Pixel panel 3" and so on, so the desk keeps each group. The programmer puts its fixture buttons in the group "Fixtures" and its group buttons in the group "Groups", so a fixture and a group can have the same name. (A 16)
- A colour on a fixture with a colour wheel: the desk selects the nearest colour of the wheel. (Q13)
- The nearest colour of a wheel is the slot with one colour that has the smallest distance in red, green and blue. A slot with two colours or a rotation is not a choice. The output sends the slot byte, as the colour picker of MagicQ selects the nearest colour of a wheel. (A 20)
- A fixture that you add in the patch gets the model of its fixture type as its name, as in MagicQ. (A 3)

## The model

- The model is a graph of references. The nodes are head, group, palette, cue, FX, cue stack and playback. When you change a node, each node that refers to it changes too. (M1)
- Each node shows a Used by list. (M1)
- The Why view shows the chain that gives one channel its value: playback, cue stack, cue, palette. (M1)
- Press the toggle button "Why" in the Patch: the Why view of the selected channel shows the channel and its fixture. It also shows the playback, the cue stack and the cue that give the channel its value at the output. When two cue stacks set the channel, the view shows the cue stack that has control at the output (M15, M17). A press on a cell of a fixture also selects the channel of that cell, because the grid has one cell for each channel. The view follows the output live. When the programmer or no cue stack controls the channel, the view says so. (A 28)
- The Why view has the line "Palette" after the line "Cue" only when the cue refers to a palette for the channel. Its text is the name of the palette, for example "Orange". When the cue holds its own value for the channel, the view has no line "Palette". (A 29)
- The programmer has the toggle button "Used by", as "Cue stack options" (A 27). Press it, then a palette button: the Used by list of that palette shows, with the name "Used by" and the name of the palette, for example "Used by Orange". This press does not apply the palette. The list has one line for each cue that refers to the palette, with its cue stack and the cue, for example "Cue stack 5, Cue 1", in the order of the cue stacks. The programmer is not in the list. The list follows the show live: Record and Remove change it at once. A press on another palette button shows the list of that palette. Press "Used by" again to close the list. MagicQ and QLC+ have no such list. (A 30)
- The desk has no node editor. (M1)
- A cue stack is one kind of list with a timing setting. Chase timing runs on time. Cue timing waits for Go. You can change the setting. The show file stores the setting for each cue. (M3)
- A cue holds its own values, or it refers to a cue stack or to an FX. The engine refuses a loop of references. (M4)
- A cue stores a value by attribute, in real units: intensity in percent, colour, pan and tilt in degrees, zoom, gobo by name. Each other channel stores its DMX value. (M5)
- An entry of a cue is a group or a head. A head entry has priority over a group entry in the same cue. (M6)
- A palette holds one general value, or one value for each head. A colour palette is general by default. A position palette holds each head. A head that is not in the palette does not change. (M8)
- Beam palettes and intensity palettes are not in version 1. (M8)
- A Wave that refers to a cue takes the colour of each entry of the cue as a swatch, in the order of the entries. An entry with no colour gives no swatch. A Wave has at most 4 swatches, so the desk refuses a cue with more colours. (A 21)

## Programming

- You build a cue in the programmer: select fixtures, set values live, press Record. (Q14)
- You select fixtures with group buttons and with a tap in a list or a grid. (Q15)
- A tap on a fixture adds it to the selection, and a second tap removes it. After you set a value, the next tap starts a new selection, as in MagicQ. A group button selects the fixtures of the group, and the programmer sets the values on the group. (A 7)
- One cue holds many fixtures and groups, each with all its attributes. (Q16)
- Record stores only the attributes that you changed. Record has two options: all attributes of the fixtures that you touched, and the full output. (M7)
- When all heads of a group get the same value, Record stores one group entry. (M6)
- After Record, the programmer releases the values and the new cue stack starts. The DMX output does not change. (M12)
- After Record the programmer also clears the selection, as CLEAR in MagicQ deselects the heads. Each fixture button and group button is then not pressed. (A 17)
- Record gives the new cue stack the first free number, as MagicQ numbers its cue stacks. Its name is "Cue stack" and the number, for example "Cue stack 1". (A 18)
- The programmer has a Pan and a Tilt fader for the selected fixture, as the Pan and Tilt encoders of MagicQ. Each fader goes from 0 to the travel of the fixture type in degrees (M5). The fader shows the value that the programmer holds, also when the output gives a limit. (A 9)
- The engine keeps pan and tilt as one position. A Pan or Tilt fader sends the two together. When the programmer holds no position, the other value is 0. MagicQ keeps the two apart. (A 11)
- The programmer has a Red, a Green and a Blue fader for a selected fixture with colour mixing, as the colour encoders of MagicQ. Each fader goes from 0 to 100%. At the output, 100% gives 255 and 50% gives 128. The engine keeps the colour as one value, so a fader sends the three parts together, as in (A 11). (A 15)
- On a fixture with colour mixing and no dimmer channel, the intensity scales the colour, as the virtual dimmer of MagicQ. For example, intensity 50% and Blue 100% give 128. The programmer and a cue give the same value, so the output does not change at Record (M12). With no intensity, the colour goes to the output unchanged. (A 19)
- Palettes for position and colour. A cue refers to the palette. (Q21)
- The programmer has the field "Palette name" and the button "Store colour palette", as "Group name" and "Store group". The button of each colour palette shows in "Colour palettes" in the programmer, with the name of the palette, as a palette in the Colour window of MagicQ. "Store colour palette" stores the colour of the selected fixture. The programmer keeps its values, as Record of a palette in MagicQ, so the output does not change. (A 24)
- "Store colour palette" with the name of a colour palette that exists stores the new colour on that palette, as Record on a palette that exists in MagicQ. The desk makes no second palette with that name. (A 25)
- The programmer has the button "Store position palette" next to "Store colour palette". It stores the pan and tilt of each selected fixture, as Record of a position palette in MagicQ stores each head. The button of each position palette shows in "Position palettes" in the programmer. A press on it gives each selected fixture that is in the palette its own position. "Store position palette" with the name of a position palette that exists stores the new positions on that palette, as in (A 25). (A 26)
- Edits during a show: Record, Update, Undo. (Q22)
- Update stores each value back to its source: the cue or the palette that controls the channel below the programmer. The desk shows the list first. For a palette you select: change the palette, or only this cue. (M13)
- The programmer has a Fade field. The default is 0 s. The time applies to Release and to each palette that you apply. (M22)
- The field "Fade" of the programmer holds a time in seconds. Type a time, for example 1.5, then press Enter or leave the field, as for "Fade in" (A 39). The fade of a palette starts at the frame of the press. There each fade channel has its value at the output. (A 64)
- A Release with a Fade time starts its fade at the frame of the press. There each fade channel of the programmer has its value at the output. Then it goes in a straight line to the value below (M20). Wheels, shutter and macro channels jump at the frame of the press. A new value on a channel stops the fade of that channel at once, and the fades of the other channels go on. Release all stops each fade at once. (A 65)
- The Fixture selection of the Programmer shows the groups, then the fixtures, and a search by name. The Programmer shows a small 2D preview of the rig with a mark on each selected fixture. (owner, 2026-12-14)
- The attribute Channels of the Programmer takes more than one channel at a time. A press on the number of a channel selects it, the field "Channels" takes a range, and the field "Value" takes a number. A selected fader moves each selected channel. (owner, 2026-12-14)

## Times

- Times are in seconds or in beats, selected for each cue stack. (Q17)
- Each cue has a Fade in time. Each cue stack has a Fade out time. (M9)
- No delay and no separate times for each attribute in version 1. (M9)
- The options of a cue stack have the field "Fade in" after "Rows", as the Fade in time of a cue in the Cue Stack window of MagicQ. It holds the Fade in of the cue of the cue stack, in seconds. A new cue has 0 s, so Record does not change the output (M12). Type a time, for example 1.5, then press Enter or leave the field, as for "Columns". The fade starts at the frame of the start: there the fade channels have the value below. (A 39)
- The options of a cue stack have the field "Fade out" after "Fade in", as the Release time of a MagicQ cue stack. It holds the Fade out of the cue stack, in seconds. Type a time, then press Enter or leave the field, as for "Fade in". A press on the button stops the cue stack at once, and the button shows it stopped during the Fade out. The Fade out starts at the frame of the stop. There the fade channels have the values of the cue, and wheels, shutter and macro channels have the value below. (A 40)
- Execute has the field "Default Fade out" next to the button "Cue stack options", as the default options of new cue stacks in MagicQ. It holds the Fade out of each new cue stack, in seconds. Its first value is 0 s. Type a time, then press Enter or leave the field, as for "Fade out". A change does not change the cue stacks that exist. The show file keeps it. (A 41)
- Chase timing: order loop, one time, ping-pong, random. A fade time and a hold time for each cue. (Q19)
- The options of a cue stack have one group for each cue after "Rows", as the cue list of the Cue Stack window of MagicQ. The groups have the names "Cue 1", "Cue 2" and more. Each group has the field "Fade in" (A 39) and then the field "Hold", in seconds: type a time, then press Enter or leave the field. The button "Record" after the last cue stores the values of the programmer as a new cue after the last cue, as RECORD in the Cue Stack window of MagicQ. Then the programmer releases its values and the selection clears, as after Record in the programmer (M12), and the cue stack does not start or stop. A new cue has the Fade in 0 s and the Hold 1 s, so a new chase goes to the next cue each second and not at each frame. (A 49)
- A cue stack with chase timing starts with Cue 1, and its fade channels start from the value below (A 39). Each cue fades in its Fade in time, stays for its Hold time, and then the next cue starts. After the last cue, Cue 1 starts again. In the Fade in of each later cue, each fade channel goes in a straight line from the value of the cue before it. Wheels, shutter and macro channels jump at the start of each cue (M20). Thus a cue stack with one cue keeps its values. (A 50)
- The show holds at most 1024 cues in all its cue stacks, as it held at most 1024 cue stacks with one cue. Record and Record in the options of a cue stack refuse a cue after this number. (A 51)
- The options of a cue stack have the setting "Order": Loop, One time, Ping-pong or Random, as the chase direction and Run once in MagicQ and the run order of a QLC+ chaser. A new cue stack has Loop (A 50). One time plays Cue 1 to the last cue once. After the Hold of the last cue the cue stack stops with its Fade out, as a QLC+ chaser with Single Shot. Ping-pong plays Cue 1 to the last cue and then back to Cue 1, again and again, and the first and the last cue play once at each turn. Random starts with Cue 1 (A 50), and then each next cue is a random cue that is not the cue before it. Each cue keeps its own Fade in and Hold. The show file keeps the order. (A 52)
- The random cues of Random come from the number of the cue stack. Thus a cue stack plays the same random cues at each start, and a reopened show file gives the same frames. After 16 random cues for each cue, the same random cues come again. (A 53)
- Cue timing: Go, Back, a fade time and a note for each cue. No tracking. (Q20)
- The options of a cue stack have the choice "Timing" with "Chase timing" and "Cue timing", before "Order", as the chase setting of a cue stack in MagicQ. A new cue stack has Chase timing. With Cue timing, the cell of the button of the cue stack in Execute also has the buttons "Go" and "Back", as the GO and BACK keys of a playback in MagicQ. With Chase timing, the cell has no Go and no Back. A change of the timing does not start or stop the cue stack, and each cue keeps its Fade in and its Hold. The show file keeps the timing. (A 54)
- A cue stack with cue timing starts with Cue 1, as with chase timing (A 50), and stays on its cue until a press on Go or Back. Go starts the next cue, and Back starts the cue before. The fade starts at the frame of the press. In the Fade in of the new cue, each fade channel goes in a straight line from its value at the output to the value of the new cue. A fade channel that the new cue does not hold goes to the value below in the same time, because the cue stack does not track (Q20). Wheels, shutter and macro channels jump at the press (M20). (A 55)
- With cue timing, Go after the last cue starts Cue 1, as a cue stack in MagicQ goes round to its first cue. Back on Cue 1 starts the last cue. Go on a cue stack that is stopped starts it with Cue 1, as GO on a playback in MagicQ. Back on a cue stack that is stopped does nothing. Only Go makes the cue stack the latest (M17). (A 56)
- Go does not stop a cue stack that you started by hand, also when a cue of the cue stack with cue timing refers to it. Only the cue stacks that Go started stop at the next Go. The desk has no setting "Loop" for Go after the last cue. (owner, 2026-12-11)
- The group of each cue in the options of a cue stack has the text field "Note" after "Hold", as the cue name of the Cue Stack window of MagicQ. Type a note, then press Enter or leave the field, as for "Hold". A new cue has an empty note, also a cue that Record stores, and an empty note is valid. The show file keeps the note of each cue. A show file with no note gives an empty note. (A 57)
- With Cue timing, the cell of the button of the cue stack in Execute also has the group "Active cue", after "Go" and "Back", while the cue stack runs, as the playback status of MagicQ shows the current cue with its name. The text of the group is the cue and its note, for example "Cue 2: Chorus". A cue with an empty note gives the text "Cue 2". The group shows the cue that the last Go or Back started, also in the Fade in of that cue. A cue stack that is stopped and a cue stack with Chase timing have no group "Active cue". (A 58)
- The options of a cue stack have the list "Refer to cue stack" after the button "Record". It is as "Add" in the chaser editor of QLC+, where a step refers to a function. The list has the name of each other cue stack of the show, in the order of the cue stacks. A pick of a name adds a cue after the last cue, and this cue refers to that cue stack. The new cue has the Fade in 0 s, the Hold 1 s and an empty note, as after "Record" (A 49, A 57). The cue stack does not start or stop. The group of the cue also shows the name of the cue stack that it refers to, for example "Cue stack 3". MagicQ has no cue that refers to a cue stack. (A 59)
- A cue that refers to a cue stack plays that cue stack, as a step of a QLC+ chaser plays the function that it refers to. The cue stack starts with Cue 1 at the frame of the start of the cue. Until the cue ends, it runs from cue to cue on time. Each of its cues keeps its Fade in and its Hold, and the cue stack keeps its Order (A 50, A 52). In the Fade in of the cue, each fade channel goes in a straight line from its output value to the value of the cue stack. A change of the cue stack changes each cue that refers to it (M1). The show file keeps each reference. (A 60)
- The engine refuses a cue that makes a loop of references, also a loop through 3 or more cue stacks. Then the desk shows "A loop of cue stacks is not possible." and the cue stack does not change. The engine also refuses Remove of a cue stack that a cue refers to. Then the desk shows the cue stack of that cue, for example "Cue stack 4 refers to Cue stack 3.". The cue stack stays, and when it runs, it keeps on. After the press, Remove is not pressed (A 31). (A 61)
- Execute has the toggle button "Used by" after "Remove", as "Used by" in the programmer (A 30). Press it, then the button of a cue stack: the Used by list of that cue stack shows, for example "Used by Cue stack 3". This press does not start or stop the cue stack. The list has one line for each cue that refers to the cue stack, for example "Cue stack 4, Cue 2", in the order of the cue stacks. The list follows the show live: a new reference and Remove change it at once. Press "Used by" again to close the list. Move, "Cue stack options", Remove and "Used by" are not on at the same time. (A 62)
- A cue of a cue stack that starts in the Fade in of a cue that refers to it has no Fade in of its own. Thus in this Fade in, each fade channel goes in one straight line to the value of the cue stack (A 60). Each later cue of the cue stack fades in its own Fade in from the cue before it (A 50). (A 63)
- Each button has a start setting: Now, Beat or Bar. The default is Now. (M10)

## FX

- The first FX are 2D FX: the HUE Matrix scripts of the owner's QLC+ fork, ported 1 to 1, audio reactive. They run on all heads whose hue converts to RGB or RGBW. 2D includes 1D. (Q18)
- 2D colour FX write their own values. Movement FX and intensity FX change the values below them, the base values. (M11)
- A JavaScript engine in the Rust engine runs the scripts and their library with no change. The folder has 70 FX scripts and 1 shared library. (M24)
- The scripts run on their own thread. The DMX output uses the last complete picture. (M24)
- The desk loads the scripts from a folder. You can add a script without a build. (M24)
- Ported for version 1: RGB and RGBW output, rotation and mirror, beat transforms. (M25)
- Not in version 1: RGBW Brighter, dimmer output, the outputs for shutter, white, amber and UV, the 61 old RGB scripts of QLC+. (M25)

## Priority and release

- Priority: the levels stay. On one level, HTP for intensity and LTP for the other channels. (Q24)
- A fixture with no dimmer follows the same rule: its intensity is HTP and its colour is LTP. The engine mixes them before it scales the colour channels. (owner, 2026-12-12; Q24)
- A cue stack has one of three priority levels: Low, Normal or High. The default is Normal. The programmer is above High. (M14)
- The higher level has control of each channel that it sets, also when its intensity is lower. HTP applies only between cue stacks on the same level. (M15)
- You set the priority level on the cue stack. (M16)
- A cue stack becomes the latest when it starts, at each Go, and when its fader leaves zero. A new cue in chase timing does not make it the latest. (M17)
- A fader at zero stops its cue stack. The cue stack starts again when the fader leaves zero. (M18)
- The fader of a channel group acts as a cue stack on the level High. Above zero it has control of its channels. At zero it releases them. The programmer has priority over it. (M19)
- When a cue stack stops, all its channels fade to the value below in its Fade out time. The value below comes from the next cue stack that controls the channel, or it is the home value. (M20)
- Wheels, shutter and macro channels always jump. A Fade out of 0 s is a jump. (M20)
- You set the Fade out time on each cue stack. A desk setting gives the default for new cue stacks. Its first value is 0 s. (M21)
- Each button has a setting for a hold: at once, or with the fade times of the cue stack. The default is at once. (M23)

## Live playback

- No modes. The desk is always live. One Lock control protects the layout. (Q23)
- Blackout: a tap latches, a hold is momentary. It changes the intensity only. (Q25)
- One Grand Master, and group masters for sets of fixtures. (Q26)
- Each button has a setting: Toggle, Flash or Hybrid. The default is Hybrid. (Q27)
- Solo groups that you define: a new cue stack stops the other cue stacks of its group. (Q28)
- A Running list with Stop for each cue stack, plus Release all. (Q29)
- One global tempo. A speed multiplier for each cue stack. A speed fader and a size fader for the selected FX. (Q30)
- Strobe, fog and haze have no special controls. A fader controls a group of channels. (Q31)
- Execute is a grid with pages. A control fills one or more cells. A page can mirror the controller. (Q32)
- A page of Execute is a grid of 8 columns and 8 rows, as the 64 pads of the APC mini mk2, so that a page can mirror the controller (Q32, Q37). Each cell has the name "Column 3, row 2", as in the group grid, and a control is in its cell. The next free cell is the first cell with no control, row by row. Record puts the button of the new cue stack in that cell in the same change, so a show file that holds a cue stack also holds the cell of its button. When no cell is free, the desk refuses Record. (A 22)
- Move a control as with the MOVE key of MagicQ: press Move in Execute, press the control, then press a free cell. The desk stays live (Q23), but the press on a button after Move only selects its cell: its cue stack does not start or stop. After the move, Move is not pressed and no cell is selected. (A 23)
- Execute has the toggle button "Cue stack options", as SET and the button of a playback in MagicQ. Press it, then the button of a cue stack: the options of that cue stack show. This press does not start or stop the cue stack. The options have the choice "Priority level" with Low, Normal and High. A press on a level sets it at once, also on a cue stack that runs. Press "Cue stack options" again to close the options. Move and "Cue stack options" are not on at the same time. (A 27)
- Execute has the toggle button "Remove", as the REMOVE key of MagicQ. Press Remove, then the button of a cue stack: the desk removes the cue stack and its cue, and the cell of the button is free. When the cue stack runs, its channels go to the value below at once. After the press, Remove is not pressed. Remove, Move and "Cue stack options" are not on at the same time. (A 31)
- Execute has the tabs "Page", one tab for each page with the name "Page 1", "Page 2", and the button "Add page" after the last tab, as the pages of the Execute window of MagicQ. "Add page" adds an empty page after the last page and shows it. A press on a tab shows that page. Only the controls of the page that shows are on the grid, and each cue stack keeps its output on each page. The show file keeps each page, also an empty page. When the desk opens a show file, Page 1 shows. Record puts the button of a new cue stack on the first free cell of Page 1, then of Page 2, and so on. (A 32)
- The options of a cue stack have the fields "Columns" and "Rows" for the size of its button, as the size of an item in the Execute window of MagicQ. A new button has 1 column and 1 row. The button fills its cell and the cells to its right and below it, and a press on each of these cells hits it. A filled cell is not free for Record or Move. The desk refuses a size or a move that covers another control, with "The button covers another control.", and one that goes past column 8 or row 8, with "The button goes past the edge of the page." After a refusal the button keeps its cell and its size, and the fields show its size. A move that the desk refuses also ends Move. (A 33)
- Move a button to another page as with MOVE in MagicQ: press Move and the button, press the tab of the other page, then a free cell. A press on a tab does not end Move. The button keeps its size on the new page. (A 34)
- The options of a cue stack have the choice "Press" with Hybrid, Toggle and Flash, after "Priority level", as the button setting of an item in the Execute window of MagicQ. A press on a setting sets it on the button at once. A new button has Hybrid. A tap is a press shorter than 350 ms, and a long press is a press of 350 ms or more. Hybrid: a tap starts or stops the cue stack, and a long press plays it only while you hold the button. Toggle: each press starts or stops the cue stack. Flash: each press plays it only while you hold the button. The show file keeps the setting of each button. A show file with no setting gives Hybrid. (A 35)
- The options of a cue stack have the choice "Held press" with "At once" and "Fade times", after "Press". "Hold" is the hold time of chase timing, so the choice has another name. A press on a setting sets it on the button at once. A new button has At once. The setting applies to each press on a Flash button and to a long press on a Hybrid button. At once: the output shows the full values of the cue at the first frame of the hold. At the release each channel has the value below at once. Fade times: the cue stack starts with its Fade in and stops with its Fade out, as after a tap. A press on a Hybrid button starts its cue stack with its Fade in, because the desk knows only at 350 ms that the press is a long press. With At once, the output shows the full values of the cue from the time that the press becomes a long press. A tap and a Toggle press always use the Fade in and the Fade out. The show file keeps the setting of each button. A show file with no setting gives At once. (A 42)
- While Lock is on, the desk also refuses a change of the setting "Held press" with "Execute is locked.", as a change of "Press" (A 36). The button keeps its setting. (A 43)
- The options of a cue stack have the choice "Playback" with "Button" and "Fader", after "Held press". It is the type of an item in the Execute window of MagicQ. A new cue stack has Button. A press on Fader puts a fader with the name of the cue stack in the cell of its button, at 0%. The show file keeps the choice, and the fader opens at 0%. (A 44)
- When the fader of a cue stack leaves 0%, the cue stack starts as the latest (M17). The percent of the fader scales the intensity of the cue stack, as the Grand Master does: 50% is 128. On a fixture with no dimmer channel, it scales the colour (A 19). At 0% the cue stack stops with its Fade out (M18). (A 45)
- While Lock is on, the desk also refuses a change of the setting "Playback" with "Execute is locked.", as a change of "Press" (A 36). The cue stack keeps its button or its fader. (A 46)
- The desk has the list "Running", as the Playback status window of MagicQ. It has one item for each cue stack that plays, from each page of Execute. Each item shows the name of the cue stack and the button "Stop". A press on Stop stops that cue stack with its Fade out, as a press on its button. The item goes from the list at once, as the button shows the stop at once (A 40). (A 47)
- The options of a cue stack have the text field "Solo group" after "Fade out". MagicQ has Solo only for one row of Execute, so the desk uses the solo groups of QLC+ with a name. Type a name, then press Enter or leave the field, as for "Fade out". The cue stacks with the same name are in one solo group, also on different pages. A new cue stack has an empty field: it is in no solo group. When a cue stack of a solo group starts with its button or when its fader leaves 0%, each other cue stack of the group stops in the same frame with its Fade out, as with Stop in Running (A 47). Its button shows the stop at once, and its fader goes to 0%. The cue stacks out of the group and the programmer keep their output. The show file keeps the solo group of each cue stack. (A 48)
- Execute has the toggle button "Lock", as the lock of the Execute window in MagicQ. While Lock is on, the desk refuses each change of the layout with "Execute is locked.": a press on Move or Add page, a change of Columns or Rows, and a change of the setting "Press". After the refusal Move is not on, and the button keeps its page, cell, size and setting. A press on a button, on a tab of a page and on "Cue stack options" still works. Press Lock again to end the lock. (A 36)
- Playback has the choice "Group" with each group, and the button "Add group master". Select a group, then press "Add group master": the fader "Group master of <group>" shows in Playback at 100%. The fader scales the intensity of each fixture of its group at the output, as the Grand Master does. Its percent gives the level as for the Grand Master: 50% is 128. On one fixture, its group masters and the Grand Master multiply: full intensity with three faders at 50% gives 32. The show file keeps each group master and its level. (A 37)
- The desk has at most 6 group masters: the engine has room for 6 beside the Grand Master and Blackout. The desk refuses a 7th with "The desk has at most 6 group masters." A group master goes with its group when the group is removed. A fixture excluded from the Grand Master still follows its group masters. (A 38)
- Controls in Execute: button for a cue stack, fader for the intensity of a cue stack, Go and Back, tap tempo and speed, XY pad, colour picker. (Q33)
- No keyboard keys and no second window. (Q34)
- The bar stays on the screen in each layout. It holds Blackout, the group "Layouts" with the layout buttons, Release and the Grand Master. The line under the bar holds the tools of the layout: Arrange, Undo, Lock, the field "Layout name" and "Store layout". The desk starts in Show. The page does not scroll: the desk fills the window. (owner, 2026-12-14; A 66)
- A layout is data: its columns and rows, then one region for each view. A region is a column, a row, columns and rows, as a control on a page of Execute (A 33). A view fills one region, and a view shows one time in a layout at most. A layout shows only its views. The size of the region gives how much the view shows: a region with 1 row shows a strip. The show file keeps each stored layout as this data. A press on a layout button keeps the selection, the values of the programmer, the Fade and the Debug mode of each output. (owner, 2026-12-14; A 67)
- Release in the bar does what Release in the Programmer does, in each layout: it removes the values of the selection from the programmer, with the Fade of the programmer. (A 68)
- The bar is at the bottom of the window, as the layout buttons in MagicQ. The status line with the connection and the engine address is under it. A layout that is taller than the window scrolls in its own area. (A 69)
- Options never open on the grid. One fixed region at the right edge of the desk shows the options of the tool that is on, in each layout: the Layout options, the Cue stack options or the Page options. The grid of the layout gets narrower while the region shows, and no view is covered. Running is a view of its own. (owner, 2026-12-14; A 70)
- When the window is lower than Execute, the left column of Show scrolls, and the controls of Execute (Move, Cue stack options, Default Fade out, Remove and Used by) stay at its bottom. A press on a control does not move the grid. (A 71)
- "Store layout" stores the layout that shows, with its regions, under the name of the field "Layout name". A new name adds a layout button after the last layout button. The name of a stored layout stores it again. A press on a layout button shows the layout as the show file holds it, as in MagicQ, so a change that is not stored goes. The lit layout button has a mark while its layout has a change that is not stored, and Undo gives the change back. A press on "Store layout" changes no value. The show file keeps each stored layout, with its name, in the order of storing. (owner, 2026-12-14; A 72)
- The desk stores at most 16 layouts. Over that, "Store layout" shows the refusal "The desk has at most 16 stored layouts." The button "Store layout" is off while the field "Layout name" is empty, as "Store group" is off while "Group name" is empty. (A 73)
- The operator changes each of the 6 layouts of the desk (Show, Programmer, Patch, Outputs, Stage and Why) in place, as each stored layout. "Reset layout" gives a layout of the desk its default regions again (`DESK_LAYOUTS` in `theorylab/src/round3/layouts.js`). "Store layout" stores the layout that shows, in place, with no name. "+" adds a new layout from the layout that shows, with the next free number as its name. "Rename" in the Layout options changes the name of a stored layout. The 6 layouts of the desk keep their names (assumed by the orchestrator, the owner can change it). The show file keeps each changed layout of the desk. This replaces the rule that the operator cannot change the 6 layouts of the desk, and A 72 and A 76. (owner, 2026-12-14)
- The Round 3 desk of the Lab (`theorylab/src/round3`) is the layout to build on the real desk. The regions of the 6 layouts of the desk are `DESK_LAYOUTS` in `theorylab/src/round3/layouts.js`. Show has Execute, the Visualizer in 2D and Running. Programmer has the Programmer, Attribute and the Fixture selection. Patch has Patch, Why and the DMX monitor. Outputs has Outputs, Show file and the DMX monitor. Stage has the Visualizer in 3D, Execute and Running. (owner, 2026-12-14)
- Why is the sixth layout of the desk: Why, the DMX monitor, Running and the Fixture selection. A press on a fixture of the Fixture selection or on a channel of the DMX monitor asks Why. Why stays in the layout Patch also. (owner, 2026-12-14)
- The operator changes a layout in the desk with the tool Arrange. While Arrange is on, a cover on each view takes the press: a press selects the view and starts no cue stack. Each view stays live and the output continues (Q23). (owner, 2026-12-14)
- The Layout options change the size of the region of the selected view with "Columns" and "Rows", 1 cell for each press. A view grows to the right or down, and at that edge of the desk to the left or up. The view at that side gives its cells. "Hide view" takes the selected view out of the layout that shows and makes free cells. A press on a free cell lists the views that do not show, and a press on one shows it there. The list "View in this region" puts another view in the region, and 2 views that show change places. (owner, 2026-12-14)
- Undo takes back the last change of the layout that shows. It also gives back a change that a press on a layout button removed. (owner, 2026-12-14)
- "Remove layout" takes a stored layout out of the show file. (owner, 2026-12-14)
- Each layout has its own grid, and each page of Execute has its own grid. The Layout options and the Page options have "Columns" and "Rows". A page of Execute has 4 to 12 columns and 4 to 12 rows, 8 by 8 at first: this replaces the fixed grid of A 22. Only a page of 8 by 8 mirrors the MIDI controller one to one. (owner, 2026-12-14)
- A cue stack whose cue refers to a cue stack gets 1 more row of Go and Back in its control for each level. The row shows while its cue is active. (owner, 2026-12-14)
- The design language of the Round 3 desk is final: its tokens, its components and its layout grammar of 8 rules (`theorylab/src/round3/RoundThree.jsx`). Each colour has one job: paper for the selection, the layout that shows and a tool that is on, pink for the programmer and a layout with a change that is not stored, red for Blackout, Remove and a refusal, green for an output that runs and for what the desk stored. A cue stack that plays fills its control with its own colour. The parts of the desk are components of the kit: the view head, the layout button, the selection button, the palette button and the cover of Arrange. (owner, 2026-12-14)

## Outputs, controllers and music

- Outputs: ENTTEC DMX USB Pro and DDP. No Art-Net, no sACN, no laser output in version 1. (Q35, Q42, follow-up)
- The UI calls the network address of a DDP output "IP address", with its port. "Address" stays the first channel of a fixture. (A 1)
- A DDP output that you add in the UI sends all 512 channels of its universe, as RGBW pixels. RGB pixels send only 510. (A 2)
- Output setup: the desk lists the interfaces that it finds. You select one and assign universes. (Q36)
- Output setup shows each DDP device that it finds as "DDP" and its IP address, for example "DDP 192.168.1.50:4048". The IP address is the address and port of the device reply. (A 5)
- Output setup has the fields "First universe" and "Number of universes", as the start universe and universe count of a DDP controller. The number is 1 at first. A DDP output sends its universes one after the other in one frame. A DMX USB Pro sends 1 universe. (A 6)
- MIDI: a built-in profile for the APC mini mk2 that mirrors a page, plus Learn. The engine reads MIDI. (Q37)
- A fader with no motor uses pickup, with the fader position on the pads. (Q38)
- LED feedback: the colour of the cue stack, bright for running and dim for ready, a blink for a cue stack that waits for the beat, the fader position. (Q39)
- Tempo sources: a BPM number, VirtualDJ over OS2L, and beat detection from audio. (Q40)
- You select the tempo source: Number, VirtualDJ or Audio. A tap on Tap tempo selects Number. (M29)
- The engine links the library aubio as it is. The owner's audio code is ported to Rust. (M26)
- Ported: capture, tempo and onset, mel banks, and the audio values for the scripts. (M28, follow-up)
- These parts stay in the fork: the OSC source for Synesthesia, the diagnostics, the upstream beat tracker, more than one audio profile, the audio triggers. (M28, follow-up)
- Audio comes from input devices only. A loopback driver such as BlackHole is an input device. The desk has no capture of its own for the sound of the laptop. (M27, note)
- While the layout Programmer shows, the APC mini mk2 is its control surface. Faders 1 to 8 set the linear values of the attribute that shows. In Colour, the pads are a field of hue and saturation. The eighth button at the right is Record. The 8 buttons below the pads select the fixtures, because a selection is the most frequent press. (owner, 2026-12-14)
- A layout button has no fixed place on the MIDI controller. Learn maps each layout button, with LED feedback, as each other control. (owner, 2026-12-14)

## Visualizer and show file

- The visualizer is a live monitor in the desk. It shows each patched fixture, and the engine sends DMX to it. (Q43)
- It shows beams, colours, gobos, prism, haze and pixels. Fixtures stand in rows by group with a general 3D model. No audience figures, no laser. (Q44)
- Show file: Open, New, recent files, automatic copies of the last 10 states, and the last file opens at start. (Q45)
- The view head of the Visualizer shows the frames per second and the time of one frame, in 2D and in 3D. (owner, 2026-12-14)

## Repository

- Theory Lab, the mockups and the APC prototypes leave now. Each view is built new in `ui/`. (Q46)
- These parts leave now: WASM engine, simulation crate, TLA+ model, contract suite, UI specification and catalog, beat tracker crate, experiments, mutation tests, scorecard, document generators, coverage file, all old documents. (Q47)
- Specification, plan and work items are lean Markdown files in the repository. No issues. (Q49)
- The branches stay for now. The worktrees go. (follow-up)
- The Art-Net and sACN code leaves. `PLAN.md` says where to find it. (follow-up)
- `research/rig-viz` moves to `visualizer/`. (follow-up)
- The 9 open GitHub issues get the state closed. No issue is deleted. (follow-up)
- Commit and push often. No worktrees. Each item of the plan is one commit on `main`, and the harness pushes it. (owner, 2026-12-09)
- Bossylights changes from the Apache-2.0 licence to the GPL-3.0 licence, because aubio has the GPL-3.0 licence. (M26)
- LedFx had the MIT licence until 2022-07-02 and has the GPL-3.0 licence after that date. Both licences are compatible with GPL-3.0-only. Thus the parts from LedFx in the audio code and the scripts can stay in Bossylights. (M26)
- Each file that has parts from LedFx keeps the LedFx copyright notice ("Copyright (c) 2018 Austin Hodges" and the LedFx contributors) and names its source. (M26)

## Harness

- An end-to-end test goes from a press in the real UI to the DMX values at the output. Each output has a debug mode that gives the values that it sends. (Q50)
- The first slice is the first DMX output: add an output, patch one dimmer, set it to full by hand, read the DMX values. (Q51)
- One list of operator workflows. Each workflow is one end-to-end test. A feature is done when its test passes. (Q52)
- Keep a Rust test when it checks DMX output or a file through a crate API. Remove the others. (Q53)
- The full suite runs before each push. It should take about 2 minutes. A longer run is not a failure. (Q54, owner 2026-12-11)
- Before a release, the owner does a rig check by hand with a real DMX interface and one fixture. (Q55)
- Agents work in parallel on `main`. The agent that writes a test does not write the implementation. (Q56)
- No CI. The local harness is the gate. (Q57)
- An agent harness builds the plan with no person in the loop. A script selects each step, checks the work, runs the gate, sets the checkbox, commits and pushes. The workers are Claude Desktop sessions, or headless calls. An agent does not start parallel agents, because they cost tokens (owner, 2026-12-11). The size of an item selects the model and the effort. (owner, 2026-12-09)
- The end-to-end tests in `e2e/` use the garage rig only. The Rust module tests in `crates/*/tests` keep their own small fixtures. (Q58, owner, 2026-12-10)
- A test run gives a page with a screenshot of each step, the DMX values of each step as a file, and a long run each night. (Q59)
- A step of the test report is one action of the operator in the UI, on any page of the test: a click, a key, a text, a page load, or a page script that sends an input and gives no value. The report keeps the picture of the page of the step and the DMX values at the next action, at the next page script, at the next command of the test, or at the end of the test. (A 4)
- A change in a locked test that touches only a locator or a helper, and keeps each check, needs no question to the owner. The orchestrator gives it to the test agent and tells the owner. (owner, 2026-12-10)
- An agent runs only the tests of its item. The script runs the full suite once for each item. (owner, 2026-12-10)
- A Sonnet agent works at the effort high or more. (owner, 2026-12-10)
- The scout runs once for each slice, with one exception: the first slice after a split uses the scout report of its parent when only `PLAN.md` changed since that scout started. (owner, 2026-12-11)
- A new scout session starts when the context of the scout passes about 300k tokens, after it writes its notes. This changes the decision of one long scout session. A skip of the scout for small slices is not needed, because the plan gives no size small. (owner, 2026-12-11)
- Reference files from the fork prove that the scripts and the audio code are ported 1 to 1. A tool in the fork plays fixed recordings. It writes the audio values of each block and the picture of each script. The new engine must give the same values in a tolerance. The owner supplies 2 or 3 short recordings. (M30)
- A re-implementation improves the design and keeps the behavior. It changes no test: each end-to-end test and each Rust test passes with no edit. It comes after TEST-QUALITY and before the next feature. (owner, 2026-12-12)
- A re-implementation takes the same path as each other item: scout, size-item, write-tests, write-code, review. Its write-tests step only adds checks with its tag: a check of the repair that fails before the change, or the tag on the existing tests that prove the behavior. Each existing test passes with no edit. Its write-code step decides to reuse and refactor the existing code or to write it again from zero, by the larger benefit, and records this decision in `decisions` of its answer. Reason: LOCK-STATE, NOTE-PLAN and REFER-SHARE repaired faults that no test showed, and only the review said that the repair works. (owner, 2026-12-13)
- Each plan, build and review step reads the axiomatic summary `harness/out/axiomatic/SUMMARY.md`. A change stays below the diagonal of the order of the design parameters: output and beat clock, rig model, modifiers, frame mixer, programmer, palettes, show content, playback, then monitoring and show file. (owner, 2026-12-12)
- A test of the repository checks code and the DMX values. It does not check the text of `DECISIONS.md`, `PLAN.md` or `PLAN-HISTORY.md`: a record or a handover entry is not a behaviour of the desk. A Rust check of a Rust test file is in the test target that compiles the file. A scan of a folder of tests is a module in each test target of the folder. So the gate runs a check when its file changes. A check of a product file (a source file, a manifest or an example) is a file read in a workflow spec, with no `cargo`: the gate runs a Rust test only when a test file of its target changes. (A 75)
- The orchestrator hands over at an item boundary when its context is above 300k tokens, not above 150k. The owner set this limit on 2026-12-13, as the global rule "about 30% context" says. The old limit of 150k came from an estimate of cost with no measurement. (owner, 2026-12-13)
- The fixed reserve of the programmer, a palette store and Record comes out of the work limit of 65,536 for each frame. It is sized to the patched rig, with a cap on very large test rigs, so the cue stacks that play still fit. The work limit does not grow. WORK-RESERVE may change the locked tests `sequence_admission.rs`, `plays.rs`, `benchmark.rs` and `loop_budget.rs`, because they expect one shared budget. (owner, 2026-12-13; `loop_budget.rs`, owner, 2026-12-14)
- The tests of WORK-RESERVE assume no size of the reserve: each test measures the room of the cue stacks until the engine refuses a start. The test of direct grabs fills the reserve beside such a Wave with holds of many lights until the engine refuses a grab with WorkLimit: single-light grabs get GrabFull first. (A 77)
- Standing rule: a re-implementation that must change a test, because its item text gives a decided value, loses the mark "(re-implementation)". (owner, 2026-12-12)
- Standing rule: a test that failed and passed again gets a repair slice before the next re-implementation. (owner, 2026-12-12)

## Not decided

- None.
