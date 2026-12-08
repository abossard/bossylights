# Evidence for issue #3 Manage shows

Repo state: `main` at d3472e86. Item ids from `docs/design/axiomatic/items.json`.

Note on sources: the archive work (#670) removed every label. It also replaced each issue body with "Archive record #N". The issue quotes below come from the first revision of the body in the GitHub edit history (GraphQL `userContentEdits`). The comment quotes come from the current comments. All issues that this file quotes are closed. `gh api repos/abossard/bossylights/pulls/N/comments` gave 0 review comments on pull requests.

Summary of the product for the range:

| Item | In the engine today |
|---|---|
| R1 first light | yes, through the API. No measured time from the app start to the first light |
| R2 show state | partly. No show name. The UI does not show Master |
| R3 refusal reason | yes |
| R4 new show | only at start (a missing file gives an empty show) |
| R5 open show | only at start (`--show`, `--show-locator`) |
| R6 save as | yes |
| R7 name show | no (spec only) |
| R8 autosave | yes, on each change, no timer |
| R9 restore after restart | only patch, looks, rules and outputs. The live state starts idle |
| R10 undo | no (only in the spec and the UI catalog) |
| R11 redo | no (only in the spec and the UI catalog) |

`ui/src/controls/commands.ts:31-38`: Undo, Redo, RenameShow, NewShow and OpenShow have no engine command. Only SaveShowAs has one:

```
  Undo: command("Take back the last change to the show file"),
  Redo: command("Put back the last change Undo took away"),
  RenameShow: command("Another name for the show and its file", "name"),
  NewShow: command("An empty show file. The open one is saved first"),
  OpenShow: command("Open another show file. The open one is saved first", "file"),
  SaveShowAs: command("Save the show to a new file and keep saving there", "path", "SaveShowAs"),
```

## #3.R1 Change one light after the application starts

### Symptoms: closed issues and review comments
- #507 "Today the engine starts with no output, and only an API client can set one." (https://github.com/abossard/bossylights/issues/507)  -> the rig shows no light change after the first action
- #116 "A show that sets its outputs before the adapter is plugged in gets no output." (https://github.com/abossard/bossylights/issues/116)  -> no light change after start
- #398 "Launches `bossylights-engine` with only `--listen`, omitting `--fixtures`; a new user has zero fixtures to patch" (https://github.com/abossard/bossylights/issues/398)  -> no first light after start
- #364 "A launch at 1280×800 and 1024×768 has **0 buttons, 0 tabbable controls, and Tab remains on BODY**." (https://github.com/abossard/bossylights/issues/364#issuecomment-7257289447)  -> no first supported action after start
- #129 "a stop in the middle of a write leaves half a message | the next session loses its first frame" (https://github.com/abossard/bossylights/issues/129)  -> the first change does not reach the rig
- `d3472e86:docs/history/process/research/ux-review/BRIEF.md:27` "| A1 | First five minutes: from install to the first light on the real rig. What a newcomer sees, understands, gets stuck on |"  -> the review subject for this item

### Theory Lab
- H11, `simulation/TRACEABILITY.md:131`:
  `| H11 | First-use flow | D/R | Reduced | load a synthetic example rig with nothing playing; press a documented look and assert the first eligible simulated output changes. No current 60-second deadline should be inferred. [#76](https://github.com/abossard/bossylights/issues/76) [#89](https://github.com/abossard/bossylights/issues/89) [#201](https://github.com/abossard/bossylights/issues/201) [#202](https://github.com/abossard/bossylights/issues/202) [#275](https://github.com/abossard/bossylights/issues/275) |`
- Related: F08 `simulation/TRACEABILITY.md:101` ("A simulated clock cannot establish actual press-to-light time."), A07 `:21` ("report measured limits rather than inventing a fixed target").
- lab code: `simulation/src/engine/defaults.js:24` createInitialState, `simulation/src/engine/demo-show.js:210` createDemoState, `simulation/src/engine/commands.js:46` StartLook
- lab test: `simulation/e2e/theory-lab.spec.js:31` "pads, channel holds, packet bytes and proof links are interactive" (a click on pad-1, one step forward, the packet value is not "0")
- lab test: `simulation/tests/commands.test.js:29` "StartLook accepts a known look and starts it on the requested rank"

### Product today
- code path: the shell starts the engine and waits for `/version`: `shell/src/main.rs:428-442` `fn answered`
- test that proves it: `e2e/shell.spec.ts:343` "the engine the shell starts reads the fixtures shipped with the app, has universe 5 and keeps the show". It sets a DDP output and one channel. Then it examines the packet. It does not measure time.
- on the wire: `e2e/shell.spec.ts:352-358`
  ```
  expect(await send(ADDRESS, { SetOutput: { output: 16, kind, universes: { first: 5, count: 1 }, rate: "30" } })).toBe(
  expect(await send(ADDRESS, { SetChannel: { channel: at, value: 200 } })).toBe("Accepted");
  expect(bytes).toEqual([200, 0, 0, 0]);
  ```
  (`bytes` is `packet.subarray(10, 14)`, after the ten-byte DDP header, `:346`)
- on the wire, the first frame of a show that opens at start: `e2e/shell.spec.ts:335-337`
  ```
  expect(packet.length).toBe(10 + 510);
  expect(packet[0]).toBe(0x41);
  expect([...packet.subarray(2, 11)]).toEqual([0x0b, 1, 0, 0, 0, 0, 0x01, 0xfe, 0x80]);
  ```
- measured time of the app from start to the first light: none found. Searches: "first light", "first frame", "start up", "cold start", "time to first", "startup time", "ready in" in `docs/history`, `docs/`, `e2e/`, `crates/engine-server/src`, `shell/src`. `proof/` does not exist on `main`.
- measured engine start (we ran it for this file: debug build `target/debug/bossylights-engine`, no show, no outputs, the time from the process start to the first `GET /version` answer):
  ```
  python3 -I /private/tmp/claude-501/s/164762473638/scratchpad/start.py
  run 1: 1247 ms to /version
  run 2: 282 ms to /version
  run 3: 100 ms to /version
  run 4: 85 ms to /version
  run 5: 123 ms to /version
  ```
  Run 1 had a cold file cache. This time does not include the UI, the read of the fixture library or the open of the outputs.

### Facts for the range
- Issue body: "less than 60 seconds after the application starts".
- `shell/src/main.rs:30-32`: "How long an engine this shell started may take to answer, or to end." `const START: Duration = Duration::from_secs(5);`
- `crates/engine-server/src/main.rs:31-32`: a new engine waits `FREED = 3 s` for the lock of an engine that stops.
- Time from the engine start to the first API answer: 85 to 282 ms warm, 1247 ms cold (debug build, above).
- `d3472e86:docs/history/gate-2.md:71`: "Send to frame p95 | 22.0 ms | 21.8 ms, after `take` | 21.7 ms".
- `d3472e86:docs/history/gate-2.md:69`: "Tick lateness p99, 60 s | 0.2 ms".
- `e2e/shell.spec.ts:22`: the time limit for an e2e test that does not end is `HANG_MS = 600_000` (not a product limit).
- H11 row: "No current 60-second deadline should be inferred."

## #3.R2 Show the current show state

### Symptoms: closed issues and review comments
- #158 "49 of 673 pictures show `state.outputs[0]` Running and `project.outputs[0]` null." (https://github.com/abossard/bossylights/issues/158)  -> the display can differ from the rig
- #634 "The picture must show the bytes that go out, so that the window never tells a person something other than the lights get." (https://github.com/abossard/bossylights/issues/634)  -> the display can differ from the rig
- #403 "Raw channel holds are omitted from the held count (`1 held` instead of 4)" / "A failed USB DMX or DDP output does not surface clearly on Console" (https://github.com/abossard/bossylights/issues/403)  -> held controls and output faults
- #399 "Engine reports `ShowFile::{Saved, LeftAlone, NotSaved, None}`, yet the UI drops the field and never renders save trouble" (https://github.com/abossard/bossylights/issues/399)  -> the UI does not show the show state
- #120 "It cannot know | whether that is a WLED device, at which address, or a DMX adapter, and which one" (https://github.com/abossard/bossylights/issues/120)  -> the connection state is not complete

### Theory Lab
- H03, `simulation/TRACEABILITY.md:123`:
  `| H03 | Shared visible state | B partial/E | Exact | two views subscribe to one model; a pad press updates both and the Running/Now view without shifting the reserved hold-notice line. [#17](https://github.com/abossard/bossylights/issues/17) [#97](https://github.com/abossard/bossylights/issues/97) [#194](https://github.com/abossard/bossylights/issues/194) [#207](https://github.com/abossard/bossylights/issues/207) [#230](https://github.com/abossard/bossylights/issues/230) |`
- Related rows: A08 `:22`, D04 `:66`, D05 `:67`, D06 `:68`, D07 `:69`, F08 `:101`, H09 `:129`.
- lab code: `simulation/src/App.jsx:63-72` BenchStatus (running or paused, tick); `simulation/src/components/RunPanel.jsx:98` lanes that run, `:184-193` Master, `:206-247` Blackout holders; `simulation/src/components/WirePanel.jsx:55-65` output health
- lab test: `simulation/e2e/theory-lab.spec.js:31` (the pad gets the class `is-active`), `:84` "clock, recording, effects, scripts and cutover expose their controls"
- The lab shows no show name (the components do not use `project.name`).

### Product today
- code path: `Reply::Picture` `crates/wire/src/lib.rs:129-145` (state, project, library, patch, groups, looks, show, universes, lights, health); `Reply::Changed` `:154-170`
- code path: `State` `crates/engine-core/src/lib.rs:86-126` (blackout, blackout_hold, master, outputs, plays, rules, clock); `State::new` `:130-148`
- code path: `ShowFile` `crates/engine-core/src/show.rs:17-27` (`None | Kept | NotSaved | LeftAlone { why }`); output `Status` `crates/engine-core/src/model/output.rs:71-81` (`NotFound | Connecting | Running | Reconnecting { failures }`); health `crates/wire/src/health.rs:11-39`
- UI: `ui/src/main.tsx:21-31` (show-file region, playback, connection status `data-testid="status"`, one line per output); connection states `ui/src/connection.ts:4-10`; `ui/src/picture.ts:140-147` showTrouble, `:191-215` output lines; `ui/src/ShowFileControls.tsx:71` "Autosave on"; `ui/src/PlaybackControls.tsx:113-118` Blackout, `:128-131` pads that run
- Show name: none found. There is no name field in `Picture`, `ShowFile` or the show-file crate. Searches: `name` in `crates/engine-core/src/show.rs`, `crates/wire/src/lib.rs`, `crates/show-file/src/lib.rs`; `show name|RenameShow` in `crates/`. Only in the spec: `docs/design/controls.md:818-819`, `ui/src/controls/rows/top.ts:345,361`.
- Master in the UI: none found. `state.master` is only in the generated file `ui/src/engine-api.ts:129`.
- test that proves it: `crates/engine-server/tests/api.rs:658-659`
  ```
  assert_eq!(state["blackout"], json!(false));
  assert_eq!(state["master"], json!(255), "Master full at start");
  ```
- test: `e2e/status.spec.ts:19-39` (text "DDP to ..., running, 30 a second"), `:54,61,83` (connected, disconnected, "unreadable reply")
- test: `e2e/shell.spec.ts:180` "save trouble and recovery follow the running show in both windows" (`:205,224,235,239-240`)
- test: `ui/src/picture.test.mjs:125-135` showTrouble rows, `:189,199,202` output lines
- on the wire: not an item on the wire. The tests above examine the picture state.

### Facts for the range
- `crates/engine-core/src/playback.rs:26,29`: `PLAYS = 32`, `LOOKS = 1024`.
- `crates/engine-core/src/channel.rs:12`: `MAX_UNIVERSES = 64`.
- `crates/engine-server/src/lib.rs:571,585`: at most 64 connections (`PLACES`, `FULL`).
- `crates/engine-server/src/lib.rs:1733`: the engine sends health at most every `MOST_OFTEN = 500 ms`.
- Lab A08 row: 63 usual clients and 1 place that the engine keeps for the app.
- The issue body lists 8 fields. The product shows 6 of them in the UI (no show name, no Master).

## #3.R3 Show the reason for each refusal

### Symptoms: closed issues and review comments
- #190 "A scripted bulk client is refused often, and the reason `WorkLimit` is misleading (it reads as "look too big")." (https://github.com/abossard/bossylights/issues/190)  -> the reason for a failure is wrong
- #515 "When a DMX USB Pro output cannot open, the window says "not found" or "reconnecting". It does not say why." / "The owner then examines the cable, but the cable is not the problem." (https://github.com/abossard/bossylights/issues/515)  -> the reason for an output failure is wrong
- #587 "Today: the window loses the engine and gives no reason." (https://github.com/abossard/bossylights/issues/587)  -> no reason for a failure
- #579 "The reason says why, but not which output. With two or more outputs, the operator cannot see which output to corre[ct]" (https://github.com/abossard/bossylights/issues/579)  -> the refusal does not name the failed item
- #368 "Any reachable peer can open a control channel without proof of authority." (https://github.com/abossard/bossylights/issues/368)  -> a request without permission changes the active show
- #363 "Read the full project/output state, mutate or stop the live rig, redirect DDP frames, and drive show-file autosave" (https://github.com/abossard/bossylights/issues/363#issuecomment-7257256294)  -> a request without permission changes the active show

### Theory Lab
- A02, `simulation/TRACEABILITY.md:16`:
  `| A02 | Admission and refusal | B/E | Exact | submit an invalid address, unknown field and full queue; assert the reason, project and next frame. [#118](https://github.com/abossard/bossylights/issues/118) [#153](https://github.com/abossard/bossylights/issues/153) [#181](https://github.com/abossard/bossylights/issues/181) [#190](https://github.com/abossard/bossylights/issues/190) [#312](https://github.com/abossard/bossylights/issues/312) [#524](https://github.com/abossard/bossylights/issues/524) |`
- Also H09 `simulation/TRACEABILITY.md:129` ("assert accessible name/state and disabled reason") and `:163` "6. Export and import a state. Refuse bad data and keep the active state unchanged."
- lab code: `simulation/src/engine/commands.js:888-890` `refused(state, reason)` returns the same state object; `:50-867` hold about 50 reason strings; `simulation/src/state/store.js:29-31` shows the reason and commits nothing; `simulation/src/App.jsx:129-137` toast
- lab test: `simulation/tests/commands.test.js:42` "an invalid look command is refused without state change"; `:163` "the project accepts sixteen output slots and refuses a seventeenth"; `:250` "a command with an invalid byte value is refused"; `simulation/tests/store.test.js:41` "a broken imported state is refused without replacing the lab"
- The lab does not model a full queue (the word "queue" is not in `simulation/src/engine`, `simulation/src/state`).

### Product today
- code path: `Refusal` enum `crates/engine-core/src/model/failure.rs:23-150` (`NotACommand`, `QueueFull`, `CannotOpen{why}`, `ShowFileFull{most}`, `LookInUse{look}`, `TooManyLooks{most}`, `PlayFull`, `Stale`, `TooManyEdits{most}`, `TooManyWaiting{most}` and more)
- code path: `crates/wire/src/lib.rs:125-126` "The command was not taken. Nothing changed." `Refused { reason: Refusal },`
- code path: `SaveFailure` `crates/wire/src/lib.rs:102-107` (`ChooseFile | InvalidPath | AlreadyExists | CannotWrite`)
- UI: `ui/src/PlaybackControls.tsx:56-67` commandError, with the default text "The engine refused this command (...)", which the UI shows as `<p class="refusal" role="alert">` (`:122,190`); `ui/src/picture.ts:149-154` SAVE_FAILURE texts, `:130-137` unopenedReason
- test that proves it: `crates/engine-server/tests/show.rs:651` `a_change_that_would_take_the_file_over_the_most_is_refused_and_the_file_kept` (`:674-675` asserts `{"Refused":{"reason":{"ShowFileFull":{"most":most}}}}`, `:682` file length kept)
- test: `crates/engine-server/tests/show.rs:939` `a_refused_edit_after_a_save_that_failed_leaves_the_file_as_it_was` (`:985-987` `assert!(std::fs::read_to_string(&file).unwrap() == saved, "saved by a refusal or a press");`)
- test: `crates/engine-server/tests/scenarios/wire/show_outputs.rs:86` `a_show_opens_its_outputs_whole_or_not_at_all` (`:226` reason, `:233` a refusal sends 0 chunks, `:236` `assert_eq!(sender.project(), before, "{row}");`)
- test: `e2e/live-press.spec.ts:384` "a refused press is shown..." (`:420` `toHaveText("The engine's command queue is full.")`)
- test: `e2e/shell.spec.ts:222` `toHaveText("A file already exists there. Choose a new name.")`, `:225` the file bytes are unchanged
- on the wire: `show_outputs.rs:233` asserts that 0 chunks go out after a refusal. No test file examines the frame bytes after a refusal.

### Facts for the range
- `crates/engine-server/src/lib.rs:656`: each connection can have `EDITS = 32` edits or saves in progress. After that, the reply is `TooManyEdits`.
- `crates/engine-server/src/lib.rs:660`: `SLOTS = 4096`. After that, the reply is `TooManyWaiting`.
- `crates/engine-server/src/lib.rs:646`: `MOST_MESSAGE = 1_048_576` bytes.
- `crates/engine/src/lib.rs:106`: `QUEUE = 256`.
- A refusal in the product is a typed enum. Each reply has one reason. The issue body asks for "one reason" and "name the failed action".

## #3.R4 Create a new show

### Symptoms: closed issues and review comments
- no bug or finding found. Searches: titles, bodies and comments for "new show|NewShow|empty show". Only rows in plans (#205, #228, #242).
- The words of the ticket, only the expected result: #276 "Show menu, New | an empty show; the lights go to rest" (https://github.com/abossard/bossylights/issues/276)

### Theory Lab
- No row for this item. The nearest row is G04, `simulation/TRACEABILITY.md:113`:
  `| G04 | First start and resume | B locator/D resume/R | Reduced | Reopen saved project data. Check fixture, look, and output references. Do not assume a policy for restarting performance. [#31](https://github.com/abossard/bossylights/issues/31) [#76](https://github.com/abossard/bossylights/issues/76) [#202](https://github.com/abossard/bossylights/issues/202) [#275](https://github.com/abossard/bossylights/issues/275) |`
- Also H11 `:131` (the row is under #3.R1).
- lab code: `simulation/src/state/store.js:102-110` reset() (new timeline, "Lab reset."); `simulation/src/components/HistoryPanel.jsx:141` "Reset lab"
- lab test: no test asserts the behaviour of a new show. `simulation/tests/store.test.js:5,22,41` call `store.reset()` only to prepare the test.

### Product today
- code path: no command at runtime. Searches: `NewShow|new_show|NewProject|new_project` in `crates/`, `ui/src`. Only in the spec: `ui/src/controls/commands.ts:36`, `ui/src/controls/rows/top.ts:374-381`, `docs/design/controls.md:820`.
- At start: `show::open` `crates/engine-server/src/show.rs:119-139`. A missing file (`NotFound && !is_symlink`, `:126-128`) opens an empty patch with the status `Kept`. The first change makes the file. The default name is `DEFAULT = "Show.bossylights"` (`:27,72-73`).
- test: `crates/engine-server/tests/show.rs:1378` `a_new_show_can_retry_after_its_missing_folder_is_created`; `:1332` `a_new_show_stays_in_the_folder_selected_at_startup_or_save_as`; `e2e/shell.spec.ts:343` (`show == "Kept"`, `Show.bossylights` is a file)
- on the wire: none found for a new show. The engine starts with no output (`State::new`, `crates/engine-core/src/lib.rs:130-148`).

### Facts for the range
- The state of a new engine at start: `master: u8::MAX`, `blackout: false`, `plays: Plays::NONE` (`crates/engine-core/src/lib.rs:130-148`).
- `docs/design/controls.md:820` (spec): NewShow saves the open show first.

## #3.R5 Open a selected show

### Symptoms: closed issues and review comments
- #182 "a valid Gate 2 show with an ADJ Ultra Bar 6 (6 channel) now opens `LeftAlone` with an empty patch, losing every other fixture." (https://github.com/abossard/bossylights/issues/182)  -> the saved show can fail to open again
- #153 "the engine takes the patch, the save answers `NotSaved` ... The project lives only in memory: an invalid state, allowed and flagged" (https://github.com/abossard/bossylights/issues/153)  -> part of the show changes
- #181 "The extra byte makes saving fail after the rule takes effect. Restart restores `Latest`." (https://github.com/abossard/bossylights/issues/181)  -> part of the show changes, and the saved show is different
- #352 "opens a show whose head index 3 is outside a 3-channel mode" (https://github.com/abossard/bossylights/issues/352)  -> an invalid show opens
- `d3472e86:docs/history/process/research/ux-review/angles/A1.md:68` "A user whose show file fails to parse ... receives an empty show with autosave turned off, sees no warning"  -> a failed open replaces the show

### Theory Lab
- G01, `simulation/TRACEABILITY.md:110`:
  `| G01 | Show representation | B current shape/E | Exact | serialize outputs, pinned fixture modes, groups, looks and rules; reopen without the fixture library and assert equivalent project data. The proposed future shape is not the current file shape. [#139](https://github.com/abossard/bossylights/issues/139) [#199](https://github.com/abossard/bossylights/issues/199) [#253](https://github.com/abossard/bossylights/issues/253) [#454](https://github.com/abossard/bossylights/issues/454) [#507](https://github.com/abossard/bossylights/issues/507) |`
- G02, `simulation/TRACEABILITY.md:111`:
  `| G02 | Save/open recovery | B partial/R | Reduced | inject broken data, a refused output and a failed save; assert the previous show remains intact, a reason is visible and retry/Save as can recover. Browser storage cannot prove filesystem sync. [#152](https://github.com/abossard/bossylights/issues/152) [#205](https://github.com/abossard/bossylights/issues/205) [#276](https://github.com/abossard/bossylights/issues/276) [#354](https://github.com/abossard/bossylights/issues/354) [#399](https://github.com/abossard/bossylights/issues/399) [#579](https://github.com/abossard/bossylights/issues/579) |`
- G06, `simulation/TRACEABILITY.md:115`:
  `| G06 | Native file dialogs and durability | B partial/H | Hardware / external | use the desktop picker, induce an actual write failure and reopen the saved show. [#236](https://github.com/abossard/bossylights/issues/236) [#276](https://github.com/abossard/bossylights/issues/276) [#399](https://github.com/abossard/bossylights/issues/399) |`
- lab code: `simulation/src/state/store.js:112-175` importState (it makes sure that the data is valid with isLabState `:134-166` and commits one snapshot; if this fails, `:167-174` sets a refusal notice and keeps the timeline)
- lab test: `simulation/tests/store.test.js:41` "a broken imported state is refused without replacing the lab"; `simulation/e2e/theory-lab.spec.js:31` (export, import, toast "Lab snapshot imported.")
- No lab test opens a show without the fixture library (G01) or with a refused output (G02).

### Product today
- code path: no OpenShow at runtime. The show opens only at start: `--show <file>` or `--show-locator <file>` (`crates/engine-server/src/main.rs:29,179-183`). Only in the spec: `ui/src/controls/commands.ts:37`, `docs/design/controls.md:821`.
- code path: `show::open` `crates/engine-server/src/show.rs:119`; `begin_and_open` `:160-184` (a check on a copy `:167`, the outputs begin `:171`, the devices open `:182`, one `sender.open(...)` `:183`); file check `show_file::read` `crates/show-file/src/lib.rs:310`
- code path: the engine never writes a failed open: `crates/engine-server/src/lib.rs:151-153,159`. The state table is at `docs/engine.md:459-473`.
- test that proves it: `crates/engine-server/tests/show.rs:1124` `a_show_opens_whole_or_not_at_all` (`:1252-1260`); `:1043` `a_show_open_is_atomic_if_admission_runs_out_of_room`; `:320` `a_file_the_engine_cannot_open_is_left_alone_and_the_picture_says_why` (`:352` the patch is `[]`, `:360` the file text does not change); `:632` `a_file_of_a_terabyte_is_not_read_whole_and_left_alone`
- test: `crates/show-file/tests/file.rs:484` `a_file_that_fails_a_check_of_the_commands_is_not_read`
- test: `crates/engine-server/tests/scenarios/wire/show_outputs.rs:86` `a_show_opens_its_outputs_whole_or_not_at_all`, `:327` `a_show_with_an_output_that_cannot_open_attaches_no_output`
- on the wire: `crates/engine-server/tests/scenarios/wire/show_outputs.rs:261-262,292` (the DMX USB Pro message of an open show at rest)
  ```
  frame[..6].copy_from_slice(&[0x7E, 6, 0x01, 0x02, 0, 0x80]);  frame[MESSAGE - 1] = 0xE7;
  assert_eq!(read_message(&mut end), at_rest(), "frame {frame}");
  ```
- on the wire: `e2e/shell.spec.ts:309` "the app opens a show file with a DDP output: its packets carry the patch with no SetOutput" (`:335-337`, the bytes are under #3.R1)

### Facts for the range
- `crates/show-file/src/lib.rs:94`: `MOST_BYTES = 64 * 1024 * 1024`. The reader reads at most one byte more than this (`crates/engine-server/src/show.rs:121-123`).
- `crates/show-file/src/lib.rs:101-122`: `LIMIT.most = MOST_BYTES - LOOKS_ROOM - OUTPUTS_ROOM`, `STEP_MOST = 2048`, `RULES_MOST = 128`, `OUTPUT_MOST = 128`.
- `crates/engine-server/src/show.rs:31`: `MOST_PATH_BYTES = 128 * 1024`.
- `docs/engine.md:437`: an open uses 2 places in the queue and 1 more place for each output.
- Today an open is atomic, but only at start. At that time, no earlier show runs. Thus no test examines "keep the previous complete show" at runtime.

## #3.R6 Save a copy of the current show in a selected location

### Symptoms: closed issues and review comments
- #399 "Once `ShowFile` enters `LeftAlone` or `NotSaved`, autosave stops for the rest of the process lifetime with no retry or Save As command" (https://github.com/abossard/bossylights/issues/399)  -> no Save as to recover the show
- #372 "Save temp | predictable path can follow a pre-existing link" (https://github.com/abossard/bossylights/issues/372)  -> the save can change a location that the user did not select
- PR #460 "Save as `p`, and the engine cannot write L | removes `p` and returns `SaveFailed`. The Save as has no effect" (https://github.com/abossard/bossylights/pull/460)  -> a failed save does not change the location (a row of the fix)
- PR #418 "Save as never overwrites a file, a refused one keeps the status and the old destination" (https://github.com/abossard/bossylights/pull/418)  -> a failed save keeps the active show (the text of the fix)

### Theory Lab
- G02 `simulation/TRACEABILITY.md:111` and G06 `:115` (the rows are under #3.R5).
- lab code: `simulation/src/components/HistoryPanel.jsx:39-55` exportState (the payload has `schemaVersion: 1`, the download is `bossylights-tick-${tick}.json`; the browser selects the location)
- lab test: `simulation/e2e/theory-lab.spec.js:31` (waits for the download of "Export state")
- The lab does not model a failed save or a selected location. Searches: "save", "saveAs", "save as", "write fail".

### Product today
- code path: `Request::SaveShowAs { path }` `crates/wire/src/lib.rs:80`, the engine queues it at `crates/engine-server/src/lib.rs:1103-1104`
- code path: `Destination::try_from` `crates/engine-server/src/show.rs:251-261` (absolute path, ends `.bossylights`, no `\0`, at most `MOST_PATH_BYTES`, if not `InvalidPath`)
- code path: keeper `keep` `crates/engine-server/src/show.rs:288-351`. The path changes only if the save is successful (`:323-327`). A failed Save as keeps the status (`:328`).
- code path: atomic write `write_file` `crates/engine-server/src/show.rs:424-450` (first write to `<name>.saving`, `sync_all`, `persist_noclobber`, folder sync; `F_FULLFSYNC` on macOS `:458-475`)
- UI: `ui/src/ShowFileControls.tsx:22-66`; desktop picker `shell/src/main.rs:321`
- test that proves it: `crates/engine-server/tests/show.rs:413` `save_recovery_keeps_the_original_and_flushes_the_selected_copy` (`:430` `AlreadyExists`, `:431-432` `InvalidPath`, `:445` `Accepted`, `:492` the original bytes do not change)
- test: `crates/engine-server/tests/show.rs:502` `a_failed_save_as_preserves_each_state_and_the_next_edits_destination`; `:1616` `a_save_as_names_its_file_in_the_locator_or_does_not_happen`; `:1727` `a_show_saved_as_opens_from_the_locator_and_lights_up`
- test: `crates/engine-server/tests/api.rs:83` `save_replies_and_subscriptions_stay_current_while_the_tick_is_held` (two clients, same file: one `Accepted`, one `AlreadyExists`, `:139-146`)
- test: `e2e/shell.spec.ts:180` (`:219-235,251-258`)
- on the wire: `crates/engine-server/tests/show.rs:1767` `until_ddp(&udp, &[255, 0, 0]).await;` after the saved copy opens from the locator (helper `:191-210` compares `packet[10 + 36..]`)

### Facts for the range
- `crates/engine-server/src/show.rs:31`: `MOST_PATH_BYTES = 131072`.
- `crates/engine-server/src/lib.rs:646-647`: `MOST_MESSAGE = 1 MiB`, const assert `6 * MOST_PATH_BYTES + 96 <= MOST_MESSAGE`.
- `crates/engine-server/tests/scenarios/wire/message_size.rs:148`: the longest Save as message is 786,528 bytes.
- Save as never overwrites a file (`persist_noclobber`).

## #3.R7 Name the current show

### Symptoms: closed issues and review comments
- no bug found for a show rename. Searches: "RenameShow|rename the show|show name|name of the show" in bodies and comments.
- The nearest item is a fixture rename: #159 "60 MiB show, rename one fixture: the front lock is held 61 to 140 ms (another client's set channel waits), then a second full write" (https://github.com/abossard/bossylights/issues/159)  -> a rename delays a light change
- Spec: #205 "`RenameShow { name }` | the file is renamed. One Undo step. Refused: `NotACommand` for an empty name" (https://github.com/abossard/bossylights/issues/205)

### Theory Lab
- No row for a show rename. Related rows: G03 `simulation/TRACEABILITY.md:112` (a fixture rename, the row is under #3.R10) and B10 `:37`:
  `| B10 | Song/show identity | D/R | Reduced | two songs with the same title retain separate associations; an unchanged renamed file retains its association. Tag-edit and loss policies remain open. [#96](https://github.com/abossard/bossylights/issues/96) [#644](https://github.com/abossard/bossylights/issues/644) |`
- lab code: `project.name` is fixed ("Neon Yard" `simulation/src/engine/defaults.js:28`, "Garage Demo" `simulation/src/engine/demo-show.js:246`). `commands.js` has no rename command.
- An empty name gets a default name. The lab does not refuse it: `simulation/src/engine/commands.js:196` `command.name?.trim() || \`Level ${n}\``, `:724` `command.name?.trim() || \`Output ${n}\``
- lab test: none found. Searches: rename, showName, project.name, "name" in `simulation/tests`, `simulation/e2e`.

### Product today
- code path: none for the show. Only in the spec: `ui/src/controls/commands.ts:35`, `ui/src/controls/rows/top.ts:361-366`, `docs/design/controls.md:819`. The show file has no name field; the name is the file name (`docs/design/controls.md:818-819`).
- The nearest item is the fixture rename `Command::Rename { fixture, name: Text }` `crates/engine-core/src/lib.rs:400`. The engine applies it at `crates/rig/src/patch.rs:348-351`. An empty `""` is a valid `Text` (`crates/engine-core/src/model/text.rs:75`). There is no check for an empty name.
- test: `crates/engine-core/src/model/text.rs:71` `a_text_keeps_up_to_most_bytes` (`""` ok, 128 ok, 129 None); `crates/show-file/tests/file.rs:490` (`Text::MOST + 1` in a file is not read)
- on the wire: none found. No test asserts that a rename leaves frame bytes unchanged.

### Facts for the range
- `crates/engine-core/src/model/text.rs:18`: `Text::MOST = 128` bytes. The engine cannot read a longer text: `NotACommand`.
- `crates/engine-server/src/show.rs:31`: a path is at most 131072 bytes and must end with `.bossylights` (`:251-261`). The show name is the file name in the spec.
- #159: a fixture rename in a 60 MiB show held the front lock 61 to 140 ms (now corrected, `d3472e86:docs/history/gate-2.md:31`).

## #3.R8 Save show changes automatically

### Symptoms: closed issues and review comments
- #399 "A lighting operator can build an entire show for an hour after a transient permission error ... stop the engine after being told the file saved automatically, and lose every look and patch." (https://github.com/abossard/bossylights/issues/399)  -> autosave stops and gives no notice
- `d3472e86:docs/history/process/research/ux-review/angles/A1.md:65` "Saves retry only on the next edit. Closing the app after a failed write silently drops the last edit."  -> the engine does not save an accepted change
- #152 "a power cut right after a save can bring back the old file, or none on some file systems" (https://github.com/abossard/bossylights/issues/152)  -> the file loses a saved change
- #181 "`SetMixRules` accepts a revision the show-file writer cannot encode within the 64 MiB cap" (https://github.com/abossard/bossylights/issues/181)  -> the engine cannot save an accepted change

### Theory Lab
- No row for autosave. G02 `simulation/TRACEABILITY.md:111` says "Browser storage cannot prove filesystem sync."
- lab code: none found. The lab has only a history in memory and a manual Export. Searches: autosave, localStorage, sessionStorage, IndexedDB, setTimeout, setInterval in `simulation/src`. The only timers: `simulation/src/App.jsx:85` auto tick, `:93` toast 1_600 ms.
- lab test: none found.

### Product today
- code path: after each edit `self.patch.send_if_modified(|kept| kept.follow(sender))` `crates/engine-server/src/lib.rs:1602`; `Kept::follow` / `same` `crates/engine-server/src/show.rs:217-232`
- code path: keeper `crates/engine-server/src/show.rs:303-347` writes on each change (`:333-342`). `:286` "An edit during I/O wakes it again with the latest show." At stop, the keeper writes the last admitted edit to the file (`:343-344`).
- code path: status `ShowFile::saved` / `saves` `crates/engine-core/src/show.rs:49-63`
- Plays, presses, grabs and SetChannel do not cause a save.
- test that proves it: `crates/engine-core/src/show.rs:71` `a_save_moves_a_kept_file_between_kept_and_not_saved_and_nothing_else`
- test: `crates/engine-server/tests/show.rs:367` `a_save_that_cannot_be_written_leaves_the_file_as_it_was_until_the_next_save`; `:595` `a_save_whose_folder_cannot_be_synced_is_not_saved_until_the_next_save`; `:1010` `an_edit_admitted_before_the_keeper_first_looks_is_saved_on_stop`; `:939` (a press does not cause a save, `:984` the test waits 1 s)
- test: `e2e/shell.spec.ts:180` ("Autosave on", "Changes are unsaved", Retry save)
- on the wire: not an item for frames. The tests above examine the file bytes.

### Facts for the range
- There is no timer, interval or debounce. The debounce is 0. Only one save is in progress at a time. Edits during a write become one later save.
- `crates/engine-server/tests/show.rs:984`: the test waits 1 s, "a save would be on disk well within this".
- `crates/engine-server/src/lib.rs:656`: each connection can have `EDITS = 32` edits in progress.
- A show file is at most 64 MiB (`crates/show-file/src/lib.rs:94`).

## #3.R9 Restore the saved show after a restart

### Symptoms: closed issues and review comments
- #398 "Omits `--show`; all patching and looks vanish silently when the engine stops" (https://github.com/abossard/bossylights/issues/398)  -> the engine loses the show at restart
- #401 "if the UI crashes, refreshes, or disconnects during a latched blackout, the engine snaps every light back on" (https://github.com/abossard/bossylights/issues/401)  -> the engine does not keep the Blackout state
- #182 "a controller's pending finger-up for slot 0 generation 1 ends another operator's first Manual flash of the new session" (https://github.com/abossard/bossylights/issues/182)  -> held controls are wrong after a restart
- `d3472e86:docs/history/process/research/ux-review/angles/A1.md:65` "show file v7 ... stores no `outputs` section ... so output setup resets on every restart"  -> the engine does not restore the output settings

### Theory Lab
- G04 `simulation/TRACEABILITY.md:113` (the row is under #3.R4).
- `simulation/TRACEABILITY.md:142`:
  `- **Restart:** the current show-file design says performance starts idle, while the later owner decision says resume looks, holds, Master and Blackout: [show-file-format.md:277-286](https://github.com/abossard/bossylights/blob/1a5b456/docs/design/show-file-format.md#L277-L286), [#31](https://github.com/abossard/bossylights/issues/31).`
- `simulation/TRACEABILITY.md:154`: "- The product has not proved recording, full screens, controller profiles, MCP, or performance resume."
- lab code: importState `simulation/src/state/store.js:112-175` restores the whole state (plays, manual offers, master, blackout, timeMs, beat, tick); `:127` sets `running` to false. Seek to a position: `simulation/src/engine/demo-show.js:320` seekDemo.
- lab test: `simulation/tests/demo-show.test.js:276` "scrubbing and replaying reach the same frame and stable cue play ids". No lab test asserts that looks, holds, Master or Blackout stay after a restore.

### Product today
- The show file keeps: patch, groups, looks, Mixer rules, modes, outputs (`crates/show-file/src/lib.rs:1-46`).
- The live state starts idle: `State::new` `crates/engine-core/src/lib.rs:130-148` (`blackout: false`, `master: u8::MAX`, `plays: Plays::NONE`, `clock: Clock::START`).
- `docs/engine.md:220` SetMaster: "Full at start, not saved." `docs/engine.md:235` SetInternalTempo: "124 at start, not saved".
- `docs/design/show-file-format.md:285-286` (design):
  ```
  | Plays, grabs, holds, Identify, tap tempo, Blackout | live state | idle |
  | Master and virtual dimmer levels | live state | full |
  ```
- The locator keeps the same show across restarts: `docs/engine.md:440-450`.
- test that proves it: `crates/engine-server/tests/scenarios/performance/whole_performance.rs:362` `the_night_and_its_replay_reach_each_outputs_first_due_frame` (leaves a tapped clock, an Autopilot play, full intensity and a raw hold `:329-345`; after the reopen: `:133-137`):
  ```
  assert_eq!(picture["state"]["plays"], json!([]));
  assert_eq!(picture["state"]["clock"]["source"], "Feed");
  assert_eq!(picture["lights"], json!([]));  assert_eq!(picture["universes"], json!([vec![0; 512]]));
  ```
- test: `crates/engine-server/tests/saved_step_at_manual.rs:123` `a_saved_red_step_plays_255_0_0_releases_and_replays_after_a_restart`; `crates/engine-server/tests/show.rs:213` `patch_stop_start_the_patch_and_groups_are_there_and_light_up_without_the_library`; `e2e/shell.spec.ts:343` (a restart keeps the patch, `:380` `back` equals `[{ name: "Wash", universe: 5, address: 1 }]`)
- No test asserts Master 255 or Blackout off after a restart. `crates/engine-server/tests/api.rs:658-659` examines them only at the first start.
- on the wire: `crates/engine-server/tests/saved_step_at_manual.rs:197` `until_dmx(&heard, [0, 0, 0]).await;` (idle after the restart), `:203` `until_dmx(&heard, [255, 0, 0]).await;` (helper `:51-64` compares `c[36..=38]`)
- on the wire: `crates/engine-server/tests/show.rs:266` `until_ddp(&udp, &[255, 0, 0, 0, 0, 0, 255, 0, 0]).await;`; `:314` warm and cold white light before and after the reopen, `white = [0, 0, 0, 255, 255, 0, 0]` (`:297`)

### Facts for the range
- The issue body asks to restore looks, holds, Master, Blackout and the position in time. Today the product restores none of these five. All of them start idle or full.
- The design doc (idle) and the owner decision #31 (resume) disagree (`simulation/TRACEABILITY.md:142`).
- Start values: Master 255, Blackout off, plays 0, internal tempo 124 BPM.
- Lab demo bounds: `DEMO_DURATION_MS 600_000`, `DEMO_BPM 120`, `BEATS_PER_BAR 4` (`simulation/src/engine/demo-show.js:5-7`).

## #3.R10 Undo the latest show change

### Symptoms: closed issues and review comments
- #405 "Binding a hardware note already mapped to another control overwrites the first mapping with no warning, and Undo does not restore the evicted target" (https://github.com/abossard/bossylights/issues/405)  -> one operator action is not one complete Undo item
- #406 "Remove `SetAudioInput` from the show Undo stack" (https://github.com/abossard/bossylights/issues/406)  -> a refused hardware step blocks Undo
- `d3472e86:docs/history/process/research/ux-review/angles/A6.md:119` "Unplugging a USB audio interface wedges show Undo behind a refused hardware step, blocking Undo for earlier patch or look edits."  -> Undo is not available for the latest change
- `d3472e86:docs/history/process/research/ux-review/angles/A6.md:119` "Pressing `Cmd+Z` right after a bad recording pass silently undoes an earlier look or patch edit instead."  -> Undo takes back the wrong item
- #402 "Clips `Undo`/`Redo` on every screen" (https://github.com/abossard/bossylights/issues/402)  -> the Undo action is not available

### Theory Lab
- G03, `simulation/TRACEABILITY.md:112`:
  `| G03 | Project undo/redo | D/E | Exact | rename a fixture, Undo and Redo; assert the project revisions change while a pad press is not placed in project history. Refused undo remains in history. [#40](https://github.com/abossard/bossylights/issues/40) [#206](https://github.com/abossard/bossylights/issues/206) [#253](https://github.com/abossard/bossylights/issues/253) [#275](https://github.com/abossard/bossylights/issues/275) [#406](https://github.com/abossard/bossylights/issues/406) |`
- H01, `simulation/TRACEABILITY.md:121`:
  `| H01 | Console layout | D/E | Exact | add, move and resize widgets on pages; assert one edit and Undo restores the layout. Editing cannot fire a pad. [#74](https://github.com/abossard/bossylights/issues/74) [#81](https://github.com/abossard/bossylights/issues/81) [#91](https://github.com/abossard/bossylights/issues/91) [#93](https://github.com/abossard/bossylights/issues/93) [#228](https://github.com/abossard/bossylights/issues/228) [#232](https://github.com/abossard/bossylights/issues/232) [#234](https://github.com/abossard/bossylights/issues/234) |`
- `simulation/TRACEABILITY.md:143`: "- **Lock, LIVE and audio Undo:** the docs disagree on look edits under Lock. The audio input is app-local, but the docs also describe it as an Undo step. [#406](https://github.com/abossard/bossylights/issues/406) records these conflicts."
- lab code: `simulation/src/state/store.js:60-65` stepBack; `simulation/src/engine/history.js:33-43` travelTo. The lab has one timeline for pad presses, edits and ticks. This is different from G03 ("a pad press is not placed in project history").
- lab test: `simulation/tests/history.test.js:9` "time travel points to an exact immutable snapshot"; `:34` "history limit keeps the current state available"; `simulation/tests/store.test.js:5` "global Zustand state moves backward and forward through exact ticks"; `simulation/e2e/theory-lab.spec.js:12` "a tick can move backward and forward without changing the snapshot"

### Product today
- code path: none in the engine or API. Searches: `undo|redo|history` in `crates/**/*.rs`. The search found the output cutover "undoes an opening" (`crates/engine/src/front.rs:1001,1641`) and `fn history()` (`crates/engine-server/src/lib.rs:1305`, a 64 MiB budget for the picture, not Undo).
- Spec: `ui/src/controls/spec.ts:329-334`
  ```
  play: no("Playing is not a change to the show file. Its opposite is at hand: stop, Release"),
  edit: yes("One step in Undo"),
  setting: yes("One step in Undo"),
  ```
- Spec: `docs/design/controls.md:189` "A pad press, a release and a blackout are not steps of Undo"; `:736` a drag is one step; `docs/design/effects.md:344` `SetEffect` is "no undo step"; `docs/design/tempo-feeds.md:157` a tap, beat, lock change or unplug is not a step.
- Plan: `docs/design/channel-model.md:421,481` (T7: "undo and redo with labels, new, open, save and rename a show").
- test: only in the UI catalog. Nothing goes to the engine: `ui/src/catalog/catalog.spec.ts:1073-1082` "UX-20 ControlOrMeta+z in a frame of top.undo sends Undo", `:1091` "... sends nothing"; `ui/src/catalog.test.mjs:372`; `ui/src/controls.test.mjs:42`
- on the wire: none found (no engine command).

### Facts for the range
- The depth of the product history: none found (no constant, no number in a doc). `docs/design/modules.md:102` lists only Project `undo` `redo` "history".
- The depth of the lab history: default 500 (`simulation/src/state/store.js:14`), minimum 20 in the store (`:88`), 2 in the engine (`simulation/src/engine/history.js:3`); the UI choices are 100, 250, 500, 1000 (`simulation/src/components/HistoryPanel.jsx:123-126`).
- The limit of the lab command log is 100 (`simulation/src/engine/commands.js:38`).

## #3.R11 Redo the latest undone show change

### Symptoms: closed issues and review comments
- #189 "| UX-20 | Cmd Z is not Redo, Cmd Shift Z is not Undo |" (https://github.com/abossard/bossylights/issues/189#issuecomment-7031422123)  -> the Redo key does nothing (in catalog frames)
- #402 "Clips `Undo`/`Redo` on every screen" (https://github.com/abossard/bossylights/issues/402)  -> the Redo action is not available
- No other Redo bug found. Searches: "\bredo\b" in bodies and comments.

### Theory Lab
- G03 `simulation/TRACEABILITY.md:112` and H01 `:121` (copied under #3.R10).
- lab code: `simulation/src/state/store.js:44-49` stepForward (moves forward while cursor < end); one accepted dispatch commits one snapshot (`:33-40`), a refused one commits none (`:29-31`); a new command after a step back removes the future (`simulation/src/engine/history.js:17`)
- lab test: `simulation/tests/history.test.js:20` "editing the past creates a new branch and drops the old future"; `simulation/tests/store.test.js:22` "a command after time travel branches global history"
- No lab test groups several commands of one gesture into one item. No lab test examines "refused undo remains in history" (G03).

### Product today
- code path: none in the engine or API (the searches are under #3.R10).
- Spec: `docs/design/controls.md:812,817` "Redo ... A new change empties it".
- test: `ui/src/catalog/catalog.spec.ts:1099` "UX-20 Redo with nothing to redo sends nothing" (only in the UI catalog)
- on the wire: none found.

### Facts for the range
- Same as #3.R10: the product has no depth; the lab default is 500.
- Spec and lab agree: a new change empties Redo.
