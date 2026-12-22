Change the cues of a cue stack, and the cells and pages of Execute. (one work item)

Use `@STACK-EDIT` on each test. Add the tag of each part that the test covers.

Build the parts in this order. After each part, run only the tests that this part changes. Extend the existing workflows and share their steps, so that one test proves more than one part where the actions follow each other. The full check runs one time, at the end.

`@CUE-REMOVE` Each cue in the Cue stack options has Remove, with a second press as Remove layout has. The cues after it move up and keep their Fade in, Hold and Note. When the removed cue plays, the cue stack goes to the next cue with the Fade in of that cue. A cue that refers to the removed cue keeps its values. The last cue of a cue stack cannot go: use Remove in Execute for the full cue stack. While Lock is on, the desk refuses it. (owner, 2026-12-22; product audit)

`@CUE-ORDER` Each cue has Earlier and Later. A press moves the cue by one place. The cue that plays stays the active cue at its new place, and its light does not change. The first cue has no Earlier, and the last cue has no Later. (owner, 2026-12-22; product audit)

The engine has no command for this today: add one to remove a cue and one to move it, beside RecordCue and UpdateCue. DECISIONS.md asks for cue stacks with an editor (Q2). SONG-SHOW-CUES edits only the cues of a song.

Extend `e2e/workflows/chase.spec.ts`. Remove Cue 2 of 3 with 2 presses: the DMX output goes from the values of Cue 1 to the values of Cue 3, also after save and open. Do it also while Cue 2 plays. Press Earlier: the order of the DMX values changes.

`@CELL-SPEED` The list "Control in this cell" has the speed of a cue stack: one cell with Half, Normal and Double. A press changes the cue stack also while it runs, and the lit button shows the speed. Q33 names this control. (owner, 2026-12-22; product audit, selected from the list)

`@CELL-REMOVE` The operator can take a control (XY pad, Tap, palettes, group master, speed) off its cell, and can remove a page. Remove in Execute does this for a control as it does for a cue stack. A page with something on it needs a second press that says what goes with it. The last page cannot go. Lock refuses both. (owner, 2026-12-22; product audit, selected from the list)

`@PAGE-NAMES` The Page options have the field Name. The tab shows it, and an empty name shows "Page 2" as now. The show file keeps it. Use the pattern of STACK-NAME. (owner, 2026-12-22; product audit, selected from the list)

Extend `e2e/workflows/exec-grid.spec.ts` and `e2e/workflows/chase.spec.ts`. Put the speed of a chase in a cell and press Half: the time between two changes of the DMX values is 2 times the time before. Remove a control: its cell is free and takes a cue stack that gives its DMX values. Name a page, save and open: the tab has the name, and a press on it and on its cue stack gives the DMX values of the cue.
