# Desk evidence: QLC+ 5 (and QLC+ 4.x)

| Item | QLC+ answer | Key number |
|---|---|---|
| #3.R1 | Partial: Simple Desk moves a channel with no project | none published |
| #3.R2 | Partial: title, Blackout button, running count, button states | no output fault list |
| #3.R3 | Partial: dialogs for file, address, mode switch | 8 file error texts |
| #3.R4 | Yes: New clears all, universes go to 0 | Master back to 255 |
| #3.R5 | Partial: open clears the old show first | old show is lost on failure |
| #3.R6 | Yes: Save As writes a temp file, then renames | name set only on success |
| #3.R7 | No equivalent: the show name is the file name | none |
| #3.R8 | Partial: autosave copy, Design mode only | 30 s after a change |
| #3.R9 | Partial: reopen file, autostart function | live state not restored |
| #3.R10 | v5 yes (Tardis), v4 no | 100 actions, 150 ms batch |
| #3.R11 | v5 yes (Tardis), v4 no | same stack |
| #4.R1 | Yes: manufacturer list and search | 1782 definitions, search from 3 characters |
| #4.R2 | Yes: mode list; v5 refuses an overlap | atomic pre-check |
| #4.R3 | v5 Highlight button, v4 no | colour and dimmer to 255 |
| #4.R4 | Yes: first free address is suggested | address 1 to 512 |
| #4.R5 | Yes: fixture groups | a fixture can be in many groups |
| #4.R6 | Yes: head grid, drag to swap | saved in the project |
| #5.R1 | No soak figure published | 50 Hz core, 44 Hz DMX USB |
| #5.R2 | Partial: timer and universes are threads in one process | no second process |
| #5.R3 | Partial: USB hotplug rescan and reopen | 1 ms grace, forum says not reliable |
| #5.R4 | Yes: Blackout, HTP channels only | LTP values stay |
| #5.R5 | Yes with Grand Master in Reduce mode | 179 x 128/255 = 90 (35.3%) |
| #5.R5f | Yes: Grand Master, applied once after the merge | Reduce or Limit, Intensity or All |
| #5.R6 | Partial: Stop All Functions; output frames continue | fades 1, 5, 10, 30 s |
| #6.R1 | Yes: 10 function types | "practically unlimited" |
| #6.R2 | Yes: editors, Live Edit, functions used by reference | none |
| #6.R3 | Yes: HTP and LTP per channel, plus priority layers | 4 fader priorities |
| #6.R4 | Partial: beat tempo type; no "next bar" start for a button | default 120 BPM, late window 25% |
| #6.R5 | Yes: toggle off, flash release, Solo Frame | fade out moves HTP only |
| #8.R1 | Yes: auto detect; no conflict refusal | one input can drive many widgets |
| #8.R2 | Yes: detach input or key | none |
| #8.R3 | Partial: add and remove widgets; no "each action stays reachable" rule | 14 widget types |
| #8.R4 | Yes: drag, resize, snap | v4 grid 5 px |
| #8.R5 | Yes: "Catch up" option on a slider, off by default | window +/- 4 of 255 |

## Sources and versions

- Docs: `https://docs.qlcplus.org/v5/...` and `https://docs.qlcplus.org/v4/...`. Text read from `github.com/mcallegari/qlcplus-docs` at `4d15be7` (2026-11-08).
- Code: `github.com/mcallegari/qlcplus` at `4d906416edb0900c458182e8745c4b6a4c5b8e84` (2026-12-07). Versions in `variables.cmake:59,63`: 5.4.0 and 4.14.5.
- `qlc:path:line` means `https://github.com/mcallegari/qlcplus/blob/4d906416edb0900c458182e8745c4b6a4c5b8e84/<path>#L<line>`.
- `ui/` is the QLC+ 4 interface. `qmlui/` is the QLC+ 5 interface. `engine/` is common to the two.
- We read the code to confirm the behaviour. This file copies no code (GPL). It quotes only short identifiers and message strings.
- Forum: `https://www.qlcplus.org/forum/viewtopic.php?t=<n>`. We use the forum only where the docs and the code give no answer.
- A value with the mark "computed" comes from the formula in the code. We measured no value in this file on a rig.

## #3.R1 Change one light after the application starts

What QLC+ does:
- Simple Desk gives one fader per DMX channel. It works with no project and no patched fixture.
- QLC+ keeps the output patch between sessions as a fallback. Thus one fader move can reach the rig after start.
- QLC+ publishes no time from start to first light.

Source:
- https://docs.qlcplus.org/v4/simple-desk "If channels are controlled with no project loaded, users have a completely manual control of them."
- https://docs.qlcplus.org/v5/input-output "If no project is loaded, QLC+ keeps the mapping as a "fallback" configuration."
- `qlc:ui/src/app.cpp:551-552` starts the universes and the master timer at the end of `initDoc`.

Numbers:
- Start-up time: none found. We searched the docs for "startup", "start-up", "seconds". The code has only a `DEBUG_SPEED` log (`qlc:ui/src/app.cpp:547-549`).
- First frame after a change: at most 1 tick of 20 ms (50 Hz), `qlc:engine/src/mastertimer.cpp:44-45`.

## #3.R2 Show the current show state

What QLC+ does:
- Show name: the window title shows the file path, with `*` when the project has changes.
- Content that runs: the v5 top bar shows the count of functions that run. A VC button shows On or Monitoring.
- Blackout: a toggle button that follows the engine state. Master: a Grand Master slider widget.
- Output fault: no list. A plugin line shows "Status: Open" or "Status: Not open" in the Input/Output panel.

Source:
- `qlc:ui/src/app.cpp:555-568` builds the title: name, or " - New Workspace", plus " *".
- https://docs.qlcplus.org/v5/main-window "Show the running function number and allow to stop them all at once"
- https://docs.qlcplus.org/v4/virtual-console/button "Monitoring* | Orange Border | The function is running (but activated by another widget)"
- `qlc:ui/src/app.cpp:306` and `1157-1160`: the Blackout action follows `blackoutChanged`.
- `qlc:plugins/artnet/src/artnetplugin.cpp:148-151` "Status: Not open", "Status: Open".
- https://docs.qlcplus.org/v4/main-window/dmx-monitor "The DMX Monitor is a useful tool to track the values that are being sent to the output universes."

Numbers:
- Button states: 3 (Off, On, Monitoring).
- Output fault display: none found. For a late DMX USB frame, QLC+ writes only a log line: "DMX output is running late!" `qlc:plugins/dmxusb/src/enttecdmxusbpro.cpp:1010`.
- Held control list, connection state: No equivalent. We searched the docs for "status", "error", "disconnect", "unplug".

## #3.R3 Show the reason for each refusal

What QLC+ does:
- A file error opens a "File error" dialog with one of 8 fixed texts.
- A used DMX address shows a red label (v4) or a popup (v5).
- v4 refuses to close in Operate mode and gives the reason.
- Many refusals are silent: v5 `setFixtureModeIndex` returns false with no text.

Source:
- `qlc:ui/src/app.cpp:847-873`: "Unable to read from file", "Unable to write to file", "A fatal error occurred", "Unable to access resource", "Unable to open file for reading or writing", "Operation was aborted", "Operation timed out", "An unspecified error has occurred. Nice."
- `qlc:ui/src/addfixture.ui:180` "ERROR: Address already used!"
- `qlc:qmlui/qml/fixturesfunctions/FixtureBrowser.qml:74` "Address overlapping detected.\nPlease set another DMX address."
- `qlc:qmlui/qml/fixturesfunctions/UniverseGridView.qml:48` "Unable to perform the operation.\nThere is either not enough space or the target universe is invalid"
- `qlc:ui/src/app.cpp:404-407` "Cannot exit in Operate mode", "You must switch back to Design mode to close the application."
- `qlc:ui/src/app.cpp:1496-1500` "Some errors occurred while loading the project:" plus the error log.

Numbers:
- File error texts: 8. Load error log entries: 4 fixture texts (`qlc:engine/src/fixture.cpp:1388,1399,1412,1421`).
- The error text does not name the failed action. The dialog title is "File error" for open and for save.

## #3.R4 Create a new show

What QLC+ does:
- New asks to save a changed project, then clears fixtures, functions, Virtual Console and Simple Desk.
- All universes reset to 0. The Grand Master returns to 255, Reduce, Intensity.
- The output patch stays as it was.

Source:
- https://docs.qlcplus.org/v5/main-window "Create a blank new project (CTRL+N)"
- `qlc:ui/src/app.cpp:966-977` `slotFileNew`; "Do you wish to save the current workspace?\nChanges will be lost if you don't save them."
- `qlc:ui/src/app.cpp:480-494` `clearDocument`: timer stop, clear, `resetUniverses`, timer start.
- `qlc:engine/src/inputoutputmap.cpp:307-318` resets the universes and the Grand Master.

Numbers:
- Default universes: 4 (`qlc:engine/src/doc.h:71`). Channels per universe: 512 (`qlc:engine/src/universe.h:49`).
- Start state: all channels 0. The operator cannot select a start state.

## #3.R5 Open a selected show

What QLC+ does:
- Open clears the current project before it reads the file.
- If the read fails, the result is an empty project. The previous show is lost.
- A fixture with a missing definition or mode loads as a generic dimmer, with a warning list after the load.

Source:
- `qlc:ui/src/app.cpp:1027-1037`: `clearDocument()` then `loadXML(fn)`.
- `qlc:qmlui/app.cpp:1007-1015`: same order in v5.
- `qlc:ui/src/app.cpp:1043-1044` comment: "Update these in any case, since they are at least emptied now as a result of calling clearDocument() a few lines ago."
- `qlc:engine/src/fixture.cpp:1397-1405` "Fixture mode <b>%1</b> not found for <b>%2</b> <b>%3</b>", then the fall-back to a generic dimmer.
- https://docs.qlcplus.org/v5/input-output "The input/output mapping is saved inside the current project, so you can move a project to another computer or operating system without reconfiguring it."
- Forum, GGGss, 2023-07-12, https://www.qlcplus.org/forum/viewtopic.php?t=16529 "We all assume that opening a QLC+ show file would retain its connection status - but it doesn't... with multiple interfaces connected. So you have to reselect and rearrange the universes."

Numbers:
- Address check on load: address 0 to 511, else QLC+ sets it to 0 (`qlc:engine/src/fixture.cpp:1419-1424`).
- Atomic open (keep the old show on failure): No equivalent.

## #3.R6 Save a copy of the current show in a selected location

What QLC+ does:
- Save As writes `<name>.temp`, then removes the old file and renames the temp file.
- The project takes the new file name only after a good write.
- A failed write shows the file error dialog. The project in memory stays as it is.

Source:
- https://docs.qlcplus.org/v5/main-window "Save the current project with a new name"
- `qlc:ui/src/app.cpp:1514-1585` `saveXML`: temp file (1516-1520), remove and rename (1563-1574), `setFileName` only when the save is not an autosave (1576-1582).
- `qlc:ui/src/app.cpp:1079-1135` `slotFileSaveAs`: adds the `.qxw` suffix, then saves.

Numbers:
- File suffix: `.qxw`. Temp suffix: `.temp`.
- Gap: QLC+ removes the old file before the rename (`1565-1570`). A failed rename leaves only the temp file.

## #3.R7 Name the current show

What QLC+ does:
- No equivalent. A project has no name field. The file name is the name.
- Fixtures and functions have names. A name is not an identity. Thus a rename does not change a value.

Source:
- `qlc:ui/src/app.cpp:559-562`: title from `fileName()`, else " - New Workspace".
- https://docs.qlcplus.org/v5/basics/glossary-and-concepts "Each function can be named and, although the name is not used to uniquely identify individual functions, users are encouraged to name their functions in some systematic and concise way"
- Same page: "Each fixture can be named, but the name is not used internally by QLC+ to identify individual fixture instances."

Numbers:
- None. We searched the code for a project name key in `App::saveXML` (`qlc:ui/src/app.cpp:1529-1554`). It has only Creator name, version and author.

## #3.R8 Save show changes automatically

What QLC+ does:
- Partial. A timer starts on each project change and writes a side copy `<name>.autosave.qxw`.
- The timer stops in Operate mode. The main file changes only when the operator saves.
- QLC+ removes the copy after a good save and at normal exit. No code opens it again at start.

Source:
- `qlc:engine/src/doc.cpp:61` `#define AUTOSAVE_TIMEOUT    30 // seconds`
- `qlc:engine/src/doc.cpp:344-349` `setModified` starts the timer. `qlc:engine/src/doc.cpp:370-373` stops it in Operate mode.
- `qlc:ui/src/app.cpp:1368-1381` file name: "NewProject.autosave.qxw" or `<name>.autosave.qxw`.
- `qlc:ui/src/app.cpp:1070-1075` and `qlc:qmlui/app.cpp:160-163` remove the copy.
- Docs: none found. We searched the docs for "autosave" and "auto-save".

Numbers:
- Autosave delay: 30 s after the last change, single shot (`qlc:engine/src/doc.cpp:93-94`).
- Autosave during a show (Operate mode): 0.

## #3.R9 Restore the saved show after a restart

What QLC+ does:
- A command line flag opens a file at start. v5 has "open last". v4 has "start in Operate mode".
- One function can start automatically.
- QLC+ does not restore the functions that run, Blackout, Grand Master level or time position. A level slider keeps its saved value.

Source:
- https://docs.qlcplus.org/v5/advanced/command-line-parameters "-9 or --openlast" "Open the project file from last session"
- https://docs.qlcplus.org/v4/advanced/kiosk-mode `qlcplus -k -f -o workspace.qxw -p -c 500,10,32,32`
- https://docs.qlcplus.org/v5/fixtures-and-functions "Marks the selected function to start automatically when the project is loaded (or removes that mark)."
- https://docs.qlcplus.org/v4/function-manager "The selected function will be started every time QLC+ switches to operate mode."
- `qlc:engine/src/inputoutputmap.cpp:48` `m_blackout(false)`; `:316` sets the Grand Master to 255 on reset.
- `qlc:ui/src/virtualconsole/vcslider.cpp:1911` writes the slider level value to the project.

Numbers:
- Autostart functions per project: 1 (`qlc:engine/src/doc.cpp:376`, one `m_startupFunctionId`).
- Live items that QLC+ restores: 0 of these: functions that run, Blackout, Master, beat position. Slider level: QLC+ restores it from the last save.

## #3.R10 Undo the latest show change

What QLC+ does:
- v5: Undo in the global menu and Ctrl+Z, by a history named Tardis.
- Actions inside 150 ms of each other, or with the same group id, undo as one item.
- v4: no undo for the project. Only the script text editor has undo.

Source:
- https://docs.qlcplus.org/v5/main-window "Undo the last operation"
- `qlc:qmlui/tardis/tardis.cpp:63-67` `TARDIS_ACTION_INTERTIME 150`, `TARDIS_MAX_ACTIONS_NUMBER 100`.
- `qlc:qmlui/tardis/tardis.cpp:163-172` `isSameBatch`; `:184-205` `undoAction` takes the whole batch.
- https://docs.qlcplus.org/v5/fixtures-and-functions/show-wizard "created in one go and is **fully undoable with Ctrl+Z**, just like any other change"
- v4: `grep -il undo ui/src/*.cpp` gives only `scripteditor.cpp` (text undo) and one code comment.
- https://docs.qlcplus.org/v5/input-output "this can affect fixtures patched to it and cannot be undone." (Remove the selected universe)

Numbers:
- Undo depth: 100 actions (batches). QLC+ drops the oldest batch (`qlc:qmlui/tardis/tardis.cpp:404-410`).
- Batch window: 150 ms.
- Undo does not cover remove universe (doc). A fixture mode change has no Tardis call (`qlc:qmlui/fixturemanager.cpp:1089-1162`).

## #3.R11 Redo the latest undone show change

What QLC+ does:
- v5: Redo in the global menu, same Tardis history. A new action after an undo drops the redo part.
- v4: No equivalent.

Source:
- https://docs.qlcplus.org/v5/main-window "Redo the last operation undone"
- `qlc:qmlui/tardis/tardis.cpp:234-249` redo takes the next batch; `:355-358` removes later actions when a new action arrives.

Numbers:
- Same limits as #3.R10: 100 actions, 150 ms batch window.

## #4.R1 Find a fixture definition

What QLC+ does:
- v5 Fixture Browser: a manufacturer list, then models. A search box filters manufacturers and models.
- v4 Add Fixture dialog: a tree with a search field.
- The operator makes a missing fixture with the Fixture Definition Editor.

Source:
- https://docs.qlcplus.org/v5/fixtures-and-functions/fixture-browser "type at least three characters in the search box at the top. The list switches to a search result tree, grouped by manufacturer, matching your text against manufacturers and models."
- `qlc:qmlui/treemodel.h:30` `SEARCH_MIN_CHARS 3`; `qlc:qmlui/fixturebrowser.cpp:382-403`.
- `qlc:ui/src/addfixture.cpp:89-90,246,551` search field and filter.
- https://docs.qlcplus.org/v4/fixture-manager/add-edit-fixtures "If you don't see your favorite fixture definition on the list, you can create one yourself with the accompanying, easy to use **QLC+ Fixture Editor**."

Numbers:
- Fixture library: 1782 `.qxf` files, 143 manufacturers (`find resources/fixtures -name '*.qxf' | wc -l`; `grep -c "<M " resources/fixtures/FixturesMap.xml`).
- Search starts at 3 characters (v5).
- Input profiles in the library: 41 `.qxi` files.

## #4.R2 Select a fixture mode

What QLC+ does:
- The mode is a drop-down in the fixture properties. It sets the channel count.
- v5 change of mode on a patched fixture: QLC+ first examines all target fixtures. An overlap refuses the full change.
- v4 edit dialog: a used address gives "Please enter a valid address" and nothing changes.

Source:
- https://docs.qlcplus.org/v5/fixtures-and-functions/fixture-browser "Selecting a mode updates the **Channels** count."
- `qlc:qmlui/fixturemanager.cpp:1128-1141` comment "Pre-check all candidate fixtures first, so this operation is atomic." then `return false` on an overlap.
- `qlc:ui/src/fixturemanager.cpp:1665,1718-1722` "Please enter a valid address".
- https://docs.qlcplus.org/v4/fixture-manager/add-edit-fixtures "if the channel counts don't match, you might end up having fixtures with overlapping channels, which results also to unwanted behavior."
- https://docs.qlcplus.org/v5/basics/glossary-and-concepts "Other desks or formats call this "personality"."

Numbers:
- Generic dimmer channel count: 1 to 512 (v5 doc, Channels row).
- v5 refusal gives no message from this function (returns false only).

## #4.R3 Identify the physical fixture

What QLC+ does:
- v5: a Highlight button sets the selected fixtures to full: red, green, blue and intensity to 255, shutter open, lamp on.
- The values go through the normal manual value path. We found no separate identify layer.
- v4: No equivalent. The operator moves channels by hand in Simple Desk or the fixture console.

Source:
- https://docs.qlcplus.org/v5/fixtures-and-functions "Temporarily highlights the currently selected fixtures so you can see which ones they are. The number shows how many fixtures are selected."
- `qlc:qmlui/contextmanager.cpp:1821-1855` `highlightFixtureSelection`.
- `qlc:qmlui/qml/fixturesfunctions/LeftPanel.qml:387-394` button with tooltip "Highlight".
- v4 search: `grep -il "identify\|locate\|highlight" ui/src/*.cpp` gives only palette colours and comments.

Numbers:
- Highlight value: 255 on Red, Green, Blue, Intensity. The White line is only a code comment (`contextmanager.cpp:1826`).
- Timeout or auto-release: none found in the function.

## #4.R4 Place a fixture in a free output slot

What QLC+ does:
- The browser suggests the first free address that fits the mode, quantity and gap.
- v5: the operator drags the fixture on the universe grid. The grid shows if the target is free.
- QLC+ refuses an overlap. An add shows an error text. A moved fixture returns to its old place.

Source:
- https://docs.qlcplus.org/v5/fixtures-and-functions/fixture-browser "The browser suggests the first free address that fits; it is recalculated whenever you change the mode, quantity or the number of fixtures already patched."
- Same page: "If the chosen address overlaps an existing fixture, an **"Address overlapping"** error is shown and you should pick another DMX address."
- https://docs.qlcplus.org/v5/fixtures-and-functions/universe-view "If the new position would overlap another fixture, the move is rejected and the fixture stays where it was."
- `qlc:engine/src/doc.cpp:453-460` the engine refuses `addFixture` on an address overlap.
- `qlc:ui/src/addfixture.cpp:357-388` `findAddress`; `:704-721` `checkOverlapping`.
- https://docs.qlcplus.org/v4/fixture-manager (import of a fixture list) "Please note that fixture addresses conflicts are not handled, so it is suggested to use this functionality on an empty project."

Numbers:
- Address 1 to 512. Quantity 1 to 512. Gap 0 to 511 (v5 Fixture Browser table).
- Paste with too little space: "an error is shown and nothing is pasted" (v5 universe-view).

## #4.R5 Group fixtures

What QLC+ does:
- v5: the operator adds a group, then drags fixtures on the group node.
- v4: "assign" and "resign" buttons. A fixture can be in more than one group. There is no "move" action.
- A removed fixture leaves all its groups.

Source:
- https://docs.qlcplus.org/v5/fixtures-and-functions/fixture-group-manager "Drag fixtures (or whole selections) onto a group node to add them to that group."
- https://docs.qlcplus.org/v4/fixture-manager "Also, removal from one group will not affect the fixtures' memberships to other groups."
- Same page: "Remove the selected fixtures from the workspace. This also removes the fixtures from ALL groups they have been assigned to."
- `qlc:engine/src/fixturegroup.cpp:108-137` `assignFixture` adds each head of the fixture; `:256` `slotFixtureRemoved`.

Numbers:
- Group count limit: none found. Group grid: "unlimited [X,Y] grid" (v4 fixture-group-editor).
- "Move to a different group" as one action: No equivalent. It is 1 remove plus 1 add.

## #4.R6 Order fixtures in a group

What QLC+ does:
- A group is a grid of heads. The operator drags a head on another head to swap the two.
- The grid is saved in the project and gives the pixel order of an RGB Matrix.
- An EFX does not use the group order. It has its own head list with an index.

Source:
- https://docs.qlcplus.org/v4/fixture-manager/fixture-group-editor "You can switch places between two heads as well as fill up spaces or create empty spaces between heads simply by dragging the heads on top of each other in the grid."
- https://docs.qlcplus.org/v5/function-manager/rgb-matrix-editor "The group's layout (rows × columns) defines the pixel grid"
- https://docs.qlcplus.org/v5/function-manager/efx-editor "The head's index in the effect"
- `qlc:engine/src/fixturegroup.cpp:205` `swap`; `:303` `loadXML`; `:361` `saveXML`.

Numbers:
- Order unit: one head, not one fixture. Position is an X,Y cell.
- Grid size: the operator sets the width and the height. We found no limit.

## #5.R1 Send fixture values to the selected outputs for one full evening on one real rig

What QLC+ does:
- A core timer makes one frame each tick for all universes. Each output plugin sends at its own rate.
- QLC+ publishes no soak result and no frame-loss limit.

Source:
- https://docs.qlcplus.org/v4/advanced/parameters-tuning "Set the QLC+ core timer frequency in Hertz" "**Default:** 50"
- https://docs.qlcplus.org/v4/plugins/art-net "_Full_ means that all the 512 DMX channels of a universe are transmitted at the speed rate of the QLC+ internal clock (50Hz), producing a fixed bitrate of about 250kbps."
- Same page: "_Standard_ means that DMX universes are transmitted only when at least one DMX channel changes or every 2 seconds to refresh receiver's values."
- https://docs.qlcplus.org/v5/basics/questions-and-answers "Please consider that a good DMX refresh rate should be around 44Hz."
- https://docs.qlcplus.org/v4/plugins/dmx-usb "On Windows, Enttec open DMX clones might flicker at 44Hz. You can try and decrease the output frequency until the issue is resolved."
- Forum, zl2max, 2024-08-25, https://www.qlcplus.org/forum/viewtopic.php?t=17664 "Exiting QLC (4.13.1) and restarting it and control is back."

Numbers:
- Core timer: 50 Hz, tick 20 ms (`qlc:engine/src/mastertimer.cpp:44-45`), key `mastertimer/frequency`.
- DMX USB output: 44 Hz default (`qlc:plugins/dmxusb/src/dmxusbwidget.h:48`). Open DMX: 30 Hz (`qlc:plugins/dmxusb/src/enttecdmxusbopen.cpp:30`). uDMX: 30 Hz (parameters-tuning).
- Art-Net Standard refresh: 2000 ms (`qlc:plugins/artnet/src/artnetcontroller.cpp:28`). Art-Net Full: about 250 kbps. E1.31 Full: about 200 kbps (v4 plugins/e1-31-sacn).
- Soak duration, frame loss: none found. We searched the docs for "hours", "stability", "long". We searched the forum for "QLC+ crash lights go out".

## #5.R2 Keep light output active when the operator cannot control the show

What QLC+ does:
- Partial. The engine and the window are one process. The master timer and each universe run in their own threads.
- A frozen window does not stop those threads. A crashed or closed application stops the source of frames.
- Some hardware holds the last frame. v5 can serve a remote client and a web interface from the same process.

Source:
- `qlc:engine/src/mastertimer-unix.h:38` `class MasterTimerPrivate final : public QThread`.
- `qlc:engine/src/universe.cpp:364-394` `Universe::run`, one thread per universe.
- https://docs.qlcplus.org/v5/main-window "Configure client and server network settings (either native or web interface)"
- Forum, GGGss, 2023-06-14, https://www.qlcplus.org/forum/viewtopic.php?t=16471 "DMX frames are sent whatever you do in QLC+ (whatever mode). DMX frames are being sent even when you close QLC+." (Enttec USB Pro)

Numbers:
- Processes: 1. Separate engine process: No equivalent. We searched `main/` and `launcher/` for "daemon", "headless", `QCoreApplication`: no match.
- Universe thread wait: 2 ticks, 40 ms at 50 Hz (`qlc:engine/src/universe.cpp:367`).

## #5.R3 Restore light output when the selected light output works again

What QLC+ does:
- DMX USB: a hotplug event starts a device rescan. A changed line count makes the engine close and open each output patch of that plugin.
- Art-Net and sACN are UDP. Frames continue, and the node receives them when the link returns.
- The forum reports cases where the operator must restart QLC+ or set the output again.

Source:
- `qlc:plugins/dmxusb/src/dmxusb.cpp:353-375` `slotDeviceAdded`, `slotDeviceRemoved` call `rescanWidgets`; `:82-83` emits `configurationChanged`.
- `qlc:engine/src/inputoutputmap.cpp:785-800` `slotPluginConfigurationChanged` calls `op->reconnect()`.
- `qlc:engine/src/outputpatch.cpp:87-107` `reconnect`: close, wait, open, set the cached parameters again.
- Forum, zl2max, 2024-08-30, https://www.qlcplus.org/forum/viewtopic.php?t=17664 "pull USB out of USB/DMX interface nothing restart QLC+ finally back in control"
- Forum, GGGss, 2023-07-12, https://www.qlcplus.org/forum/viewtopic.php?t=16529 "When the interface(s) has(ve) been disconnected and the Windows USB enumeration restarts you aren't sure."

Numbers:
- Reconnect wait: `GRACE_MS 1` ms (`qlc:engine/src/outputpatch.cpp:30`).
- Retry count, health timeout, "output works again" signal to the operator: none found.

## #5.R4 Turn off selected light output on request (Blackout)

What QLC+ does:
- Blackout sends 0 on all HTP (intensity) channels of all universes. Non-HTP channels keep their values.
- Functions continue to run. Blackout off restores the live values at once.
- Blackout is global. The operator cannot select one output or one fixture.

Source:
- https://docs.qlcplus.org/v5/basics/glossary-and-concepts "Blackout is a special QLC+ function used to set all HTP channels in all universes to zero." "When the Blackout is switched off, all the channels will go back to being controlled by functions or their manually set value."
- `qlc:engine/src/inputoutputmap.cpp:87-112` `setBlackout` sets a flag on each output patch and sends one frame at once.
- `qlc:engine/src/universe.cpp:732-735` a patch in blackout sends `m_blackoutValues`.
- `qlc:engine/src/universe.cpp:976-980` comment "preserve non HTP channels for blackout".

Numbers:
- Blackout value: 0 on HTP channels. Fade time: 0 (no fade parameter).
- Scope: all universes. Colour channels of an LED fixture are in the Intensity group, so they go to 0 too (glossary, HTP entry).

## #5.R5 Dimmer 70%, level control 50%, result 35%, applied once

What QLC+ does:
- The Grand Master in Reduce mode multiplies each Intensity channel one time, after the HTP/LTP merge and before modifiers.
- Values are 8 bit: 70% is 179, 50% is 128. Result 90, which is 35.3%. (computed)

Source:
- https://docs.qlcplus.org/v5/basics/glossary-and-concepts "Reduce: Affected channels' values are reduced by a percentage set with the Grand Master slider. For example, Grand Master at 50% will result in all affected channels being reduced to 50% of their **current** values."
- `qlc:engine/src/universe.cpp:527-539` `applyGM`: Reduce is `floor(value * fraction + 0.5)`, Limit is `MIN(value, gm)`.
- `qlc:engine/src/universe.cpp:563-574` `updatePostGMValue`: pre-GM value, then GM, then modifier, then passthrough.
- `qlc:engine/src/grandmaster.cpp:148` fraction = value / 255.

Numbers:
- 179 x (128/255) = 89.85, rounded 90 = 35.3%. With master 127: 179 x (127/255) = 89.15, rounded 89 = 34.9%. (computed)
- Resolution: 1/255 = 0.39%. An exact 35.0% (89.25) is not a DMX value.
- A value of 0 skips the Grand Master (`universe.cpp:567`).

## #5.R5f Scale the final intensity of the selected lights by the level control (Master)

What QLC+ does:
- The Grand Master is the last master before output. Default scope: Intensity channels. Option: all channels.
- Two value modes: Reduce (scale) and Limit (cap).
- A Submaster slider scales the widgets in its frame. That is a second, earlier scale on function intensity.

Source:
- https://docs.qlcplus.org/v5/basics/glossary-and-concepts "The Grand Master is used as the final master slider before values are written to the actual physical DMX hardware. Usually, the Grand Master affects only **Intensity** channels, but can also be changed to effect the values of **all** channels."
- Same page: "Limit: Affected channels cannot get larger values than the value set with the Grand Master slider."
- https://docs.qlcplus.org/v5/virtual-console/slider "the slider acts as a submaster, scaling the level of the widgets within its frame."
- `qlc:engine/src/grandmaster.h:52-53,61-62` enums Limit, Reduce, Intensity, AllChannels.

Numbers:
- Range 0 to 255. Default 255, Reduce, Intensity (`qlc:engine/src/grandmaster.cpp:36-37`, `qlc:engine/src/inputoutputmap.cpp:316-318`).
- Grand Masters per project: 1 global. Per-group master: Submaster per frame.

## #5.R6 Stop light output on request

What QLC+ does:
- Partial. "Stop All Functions" stops each running function. The call returns only when the list of functions that run is empty.
- The outputs stay open and continue to send frames (0 on HTP channels, last value on LTP channels).
- No "stop output" action. To stop frames, the operator removes the output patch or closes the application.

Source:
- https://docs.qlcplus.org/v4/main-window "Stop All Functions (CTRL+Shift+ESC)"
- https://docs.qlcplus.org/v4/virtual-console/button "**Stop All Functions**: When you click the button, all the Functions that are running in QLC+ will be stopped immediately. It is possible to specify a fade out time to wait for all the intensity channels to reach a zero level"
- `qlc:engine/src/mastertimer.cpp:187-202` `stopAllFunctions` sets a flag and waits while `runningFunctions() > 0`.
- `qlc:ui/src/app.cpp:743-762` menu: "Fade 1 second and stop", "Fade 5 seconds and stop", "Fade 10 second and stop", "Fade 30 second and stop".
- Forum, GGGss, 2023-06-14, https://www.qlcplus.org/forum/viewtopic.php?t=16471 "DMX frames are being sent even when you close QLC+." (the Enttec USB Pro holds the last frame)

Numbers:
- Wait poll: 10 ms (`mastertimer.cpp:194-198`). Timeout: none. The loop has no exit other than an empty list.
- Fade presets: 1, 5, 10, 30 s.
- "Stop complete only after every output stops": No equivalent. We searched the code for an output stop acknowledge: `closeOutput` returns no result to the UI.

## #6.R1 Create reusable visual content

What QLC+ does:
- All content is a "function" in the Function Manager. The project saves each function.
- Types: Scene, Chaser, Sequence, EFX, Collection, RGB Matrix, Show, Script, Audio, Video.
- DMX Dump makes a Scene from the current output values.

Source:
- https://docs.qlcplus.org/v5/function-manager "The **Function Manager** is the list of all the **functions** in your project"
- https://docs.qlcplus.org/v5/basics/glossary-and-concepts "The number of functions is practically unlimited."
- https://docs.qlcplus.org/v5/main-window "Open the DMX Dump popup to quickly create Scenes"

Numbers:
- Function types: 10 (v5 Function Manager filter list).
- Function count limit: "practically unlimited".

## #6.R2 Edit reusable visual content

What QLC+ does:
- Each type has its own editor. A Chaser, Collection, Show or button holds a reference to a function, not a copy.
- Thus each Chaser, Collection and button that uses a Scene shows an edit of that Scene.
- v4 Live Edit changes a function in Operate mode. A Scene that does not run opens in Blind mode.

Source:
- https://docs.qlcplus.org/v5/function-manager "Each function type has its own editor"
- https://docs.qlcplus.org/v5/basics/glossary-and-concepts "The scenes inside a chaser are not duplicated when a chaser is copied." and "The functions contained in a collection are not duplicated; only the list of functions is copied."
- https://docs.qlcplus.org/v4/main-window/live-edit "Starting from version 4.5.0, QLC+ offers a functionality which allows the adjustment of your Functions while in Operate Mode."
- Same page: "Note that if another function is running when performing a live edit, HTP channels in the other function may prevent some adjustments from being seen on the stage."

Numbers:
- Live Edit types: 4 (Scene, Chaser, EFX, RGB Matrix).
- A Sequence is the exception: "a Sequence step cannot include other Functions, unlike a Chaser step." (glossary, Sequence)

## #6.R3 Choose one value for each light setting

What QLC+ does:
- Each channel is HTP or LTP. Intensity channels are HTP: the highest request wins. Other channels are LTP: the latest request wins.
- The operator can force HTP or LTP per channel in Channel Properties.
- Above that are priority layers: a flash can override, and Simple Desk overrides all functions.
- With no request, a channel is 0.

Source:
- https://docs.qlcplus.org/v5/basics/glossary-and-concepts "The HTP rule is simple: the highest level (nearer 100%) that is currently being sent to a channel is the one that gets sent out to the DMX universe."
- Same page: "The LTP rule is simple: the latest level that has been set by a function or a Virtual Console widget gets sent out to the DMX universe."
- https://docs.qlcplus.org/v4/fixture-manager/channel-properties "Force the channel behaviour according to the HTP and LTP rules."
- `qlc:engine/src/universe.cpp:960-987` `write`: an HTP channel drops a lower value unless `forceLTP`.
- `qlc:engine/src/universe.h:341-347` `FaderPriority`: Auto, Override, Flashing, SimpleDesk.
- https://docs.qlcplus.org/v4/simple-desk "moving a Simple desk channel will override any other QLC+ function trying to control that channel."
- Forum, GGGss, 2024-08-31, https://www.qlcplus.org/forum/viewtopic.php?t=17664 "Simple Desk has the utmost priority and oversees everything else. (Even zero will output zero regardless of what function is running.)"

Numbers:
- Merge rules: 2 (HTP, LTP). Priority layers: 4.
- The rule is in more than one place: channel type, channel override, fader priority, button "Force LTP", Simple Desk.

## #6.R4 Start visual content at a selected musical time

What QLC+ does:
- Partial. A button starts its function at the next timer tick. There is no "start at next beat" or "start at next bar" option on a button.
- A function can use tempo type Beats. A Beats chaser extends its first step to the next beat. A Beats scene shortens its fade to end on the beat.
- Bars exist only as display markers in the Show Manager timeline (4/4, 3/4, 2/4).

Source:
- https://docs.qlcplus.org/v5/function-manager/chaser-editor "**Beats** | Step times are given in beats, synced to the global tempo."
- `qlc:engine/src/chaserrunner.cpp:536-551` `alignedBeatStart`: comment "chaser start: extend the first step until the next beat".
- `qlc:engine/src/scene.cpp:798-806` fade time less `nextBeatTimeOffset()`.
- `qlc:engine/src/mastertimer.cpp:406-421` `nextBeatTimeOffset`, with `LATE_TO_BEAT_THRESHOLD 25` (`:41`).
- `qlc:engine/src/inputoutputmap.h:588-594` beat sources: Disabled, Internal, Plugin, Audio.
- https://docs.qlcplus.org/v5/show-manager "The time division shown on the header: **Time**, or beats at **BPM 4/4**, **3/4** or **2/4**."
- https://docs.qlcplus.org/v4/virtual-console/speed-dial "The **tap** button **(3)** can be used to match the time to a beat."
- We searched the code for "quantiz", "startOnBeat", "next bar". We found no function start option.

Numbers:
- Default tempo: 120 BPM (`qlc:engine/src/mastertimer.cpp:65`). Tap tempo cap: 1000 BPM (`qlc:qmlui/qml/BeatGeneratorsPanel.qml:173`).
- Show Manager BPM: "This ranges from 20 to 240." (https://docs.qlcplus.org/v4/show-manager)
- Late window: a start inside the first 25% of a beat counts as on that beat.
- Beat check resolution: 1 tick, 20 ms. Stated drift: "a time drift of maximum 1ms per beat" (`mastertimer.cpp:366`).

## #6.R5 End selected visual content

What QLC+ does:
- Toggle button: second press stops the function. Flash button: release stops it. Solo Frame: a start stops the other functions of the frame.
- On stop, HTP channels fade to the next highest request or to 0. LTP channels keep the last value.
- Each start has a source id. A stop from a function or automatic source removes only that source. A manual widget stop clears all sources.

Source:
- https://docs.qlcplus.org/v4/virtual-console/button "When you click the button a second time, the Function is stopped, unless it has already stopped by itself."
- https://docs.qlcplus.org/v5/virtual-console/solo-frame "Starting a function automatically stops any other function running from a widget in the same frame."
- https://docs.qlcplus.org/v5/basics/glossary-and-concepts "**Fade Out:** The time used to fade HTP/intensity channels back to zero. Note that ONLY HTP channels are affected by this setting."
- `qlc:engine/src/function.cpp:1187-1209` `stop(source)`: `removeAll(source)`, stop only when the source list is empty; Master and ManualVCWidget clear the list.
- `qlc:engine/src/functionparent.h:48-58` source types: Function, AutoVCWidget, ManualVCWidget, Master.
- https://docs.qlcplus.org/v4/virtual-console/button "Pressing a Button while it is in the "monitoring" state will take control of the running Function and the Button border will turn to green. Another press and the attached Function will be stopped."

Numbers:
- Source types: 4.
- "A late end changes nothing": partial. A stop from an old chaser step does not stop a function that a newer source holds. A late manual button press does stop it.
- A function is one instance. A second start of a running function does not restart it (`function.cpp:1153-1157`).

## #8.R1 Map a physical control to a show action

What QLC+ does:
- Each Virtual Console widget has an external input (universe and channel) and a key combination.
- Auto Detect takes the next input that arrives. Manual choice uses the input profile channel names.
- No conflict check. One input can be mapped to many widgets, and all of them react.

Source:
- https://docs.qlcplus.org/v4/virtual-console/button "**Auto Detect**: When toggled, you can just press a button on your external input hardware and it will be automatically assigned to the button."
- https://docs.qlcplus.org/v4/virtual-console/select-input-channel "All Virtual Console widgets that have been made _external-input-aware_, provide an option for automatically detecting the input channel as well, so that you don't need do this selection manually."
- `qlc:qmlui/virtualconsole/vcpage.h:98,131` input sources and key sequences are in a `QMultiHash`.
- `qlc:qmlui/virtualconsole/virtualconsole.cpp:1179-1192`: comment "Do not allow multiple detections at once!" is the only guard.
- We searched `qmlui/virtualconsole` and `ui/src/virtualconsole` for "conflict", "already", "duplicate". We found only a widget id check on load.

Numbers:
- Input kinds per widget: 2 (external input, key). Detections at one time: 1.
- Refusal of a conflicting map: No equivalent.

## #8.R2 Remove a physical control map

What QLC+ does:
- The widget properties have a detach action for the key and for the input source.
- v5 removes the source from each page map and from the widget.

Source:
- https://docs.qlcplus.org/v4/virtual-console/button "Detach the current key combination from the button"
- `qlc:qmlui/virtualconsole/virtualconsole.cpp:1243-1255` `deleteInputSource`: stops a running detection, unmaps on all pages, deletes from the widget.
- `qlc:qmlui/virtualconsole/virtualconsole.cpp:1522` `deleteKeySequence`.

Numbers:
- None. The removal does not write a channel value (the function touches only the maps).

## #8.R3 Choose controls for the show

What QLC+ does:
- The operator drags a widget type from a list on a page to add it, and removes selected widgets with one button.
- Pages and frames hold the widgets.
- No rule keeps each action reachable. The operator can remove the last button of a function.

Source:
- https://docs.qlcplus.org/v5/virtual-console "**Drag** a widget type from the list onto the page to add it. Some widgets (Button Matrix, Slider Matrix) ask for a number of rows and columns first."
- Same page: "**Remove the selected widgets** | Deletes the selected widgets."
- Same page, widget table: Button, Button Matrix, Slider, Slider Matrix, Knob, Animation, Speed Dial, XY Pad, Cue List, Frame, Solo Frame, Label, Audio Triggers, Clock.

Numbers:
- Widget types: 14 (v5 table).
- "Each approved action stays available from one control": No equivalent. We searched the v5 virtual-console page and the `virtualconsole.cpp` delete path for a guard. We found none.

## #8.R4 Arrange the selected controls

What QLC+ does:
- In edit mode the operator drags a widget to move it and uses a handle to resize it.
- v5 has a snap toggle, zoom, alignment of several widgets and a Z-index.
- v4 places each widget on a fixed grid.

Source:
- https://docs.qlcplus.org/v4/virtual-console/styling-and-placement "Widgets can be moved simply by dragging them as if you were dragging any icon on your desktop."
- Same page: "Each widget has a special resize handle on their lower right hand corner that you can grab and then resize the widget as appropriate simply by dragging the handle."
- https://docs.qlcplus.org/v5/virtual-console "In edit mode, **click** a widget to select it (Ctrl-click for several), **drag** to move, and use the handles to resize."
- `qlc:ui/src/virtualconsole/vcwidget.cpp:53` `GRID_RESOLUTION 5`; `:1265-1277` rounds size and position down to the grid.
- `qlc:qmlui/virtualconsole/virtualconsole.cpp:195-198` snap size = pixel density x 3.

Numbers:
- v4 grid: 5 px. v5 snap: 3 x pixel density (about 3 mm).
- QLC+ permits an overlap. Z-index sets the order (v5 Basic properties).

## #8.R5 Pick up a show value with a physical control

What QLC+ does:
- A slider has the option "Catch up with the external controller input value". It is off by default.
- With the option on, the slider ignores the fader until the fader comes inside a small window of the slider value, or crosses it.
- Other modes: Relative input in the input profile, and feedback to a motor fader.

Source:
- https://docs.qlcplus.org/v4/virtual-console/slider "When this option is enabled, an external controller fader should enter a certain threshold before the slider cursor starts to move, to guarantee a sync state and avoid undesired slider jumps."
- https://docs.qlcplus.org/v5/virtual-console/slider "the slider only starts moving once the hardware fader passes the current value, preventing jumps ("pickup"/"soft takeover")."
- `qlc:ui/src/virtualconsole/vcslider.cpp:56-58` `VALUE_CATCHING_THRESHOLD 4`; `:1577-1586` the filter; `:88` default `m_catchValues(false)`.
- `qlc:qmlui/virtualconsole/vcslider.cpp:76` same threshold in v5.
- https://docs.qlcplus.org/v4/input-output/input-profiles "Values received from an external controller are treated as relative movement starting from the current position of a Virtual Console widget."

Numbers:
- Catch window: +/- 4 of 255 (1.6%).
- Pick-up modes: 3 (Absolute jump, Catch up, Relative). Default: Absolute jump.
- Scope: slider widget only (a knob is a slider style). We searched `ui/src/virtualconsole` and `qmlui/virtualconsole` for "catch". We found only `vcslider`.
