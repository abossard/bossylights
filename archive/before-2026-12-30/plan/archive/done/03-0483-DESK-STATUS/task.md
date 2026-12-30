Each layout shows the outputs, the show and the masters that need attention. (one work item)

Use `@DESK-STATUS` on each test. Add the tag of each part that the test covers.

Build the parts in this order. After each part, run only the tests that this part changes. Extend the existing workflows and share their steps, so that one test proves more than one part where the actions follow each other. The full check runs one time, at the end.

`@FAULT-LINE` While an output has a fault, or the desk has no engine, one line shows it in each layout, also in a layout of the operator and in Arrange: for example "DMX USB Pro, reconnecting" or "Engine not connected". With more than one fault the line names each one. With no fault there is no line, and no control moves when the line comes or goes, because the operator can have a finger on a button. A press on the line shows the layout Outputs. The UI already gets this state in each picture (`ui/src/picture.ts`, `outputLine`), so the engine does not change. Use the look that a refusal has now, and give red no new job. (owner, 2026-12-22; product audit)

Extend `e2e/workflows/output-lamp.spec.ts`. In the layout Show, unplug the fake DMX USB Pro: the line shows its name and its state, and the DDP output keeps its DMX values. A press on a cue stack still works at the same place. Plug the adapter in again: the line goes. Then end the engine: the line says so.

`@OUTPUT-REMOVE` Each line in Outputs has Remove output, with a second press as Remove layout has. The engine already has the command RemoveOutput. The device goes dark in a safe way before it is let go, as at a normal end, and each other output keeps its frames with no gap. The line of each output names its universes, for example "universes 2 to 5". The show file no longer has the output after a save. (owner, 2026-12-22; product audit, selected from the list)

Extend `e2e/workflows/output-setup.spec.ts`. Remove one of 2 DDP outputs with 2 presses: its fake device gets no more frames, and the other device keeps its DMX values, also after save and open. The other line names its universes.

`@SHOW-NAME` The line at the bottom of the desk shows the name of the open show file and its state, for example "Saturday, saved" or "Saturday, changes are unsaved". A failed save shows there as a fault in each layout. Show file and the title of the window show the same name. A new show with no file says so. (owner, 2026-12-22; product audit, selected from the list)

Extend `e2e/workflows/show-file.spec.ts`. Open Saturday: each layout shows its name, and its cue gives its DMX values. Open the garage show: the name changes. Make a save fail: the layout Show says that changes are unsaved.

`@MASTERS-SEEN` Beside the Grand Master, one short text shows for each group master below 100%, for example "Stage 0%". A press on it sets it back to 100%. While all are at 100% there is no text. It shows in each layout, also after a show opens with a group master at 0%. (owner, 2026-12-22; product audit, selected from the list)

Extend `e2e/workflows/masters.spec.ts`. Set the group master of Stage to 0% and show another layout: the text "Stage 0%" shows. Press it: the DMX intensity of the group comes back, and the text goes. Save at 0% and open: the text shows again.

`@LOAD-WHOLE-PRESS` Load counts a press from its arrival at the engine to the frame. Today it leaves out the wait before the thread of the API takes it: 17.8 ms in Load for a press that took 391 ms at the client. (D3, lead 24, 2026-12-23)

`@LIBRARY-FAST` The fixture library is ready soon after the start, also under load. Today the engine reads 1,782 files one after the other, which took 7 to 24 s. (D3, lead 24, 2026-12-23)
