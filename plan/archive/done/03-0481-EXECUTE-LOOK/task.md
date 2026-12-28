Execute shows what runs, what waits and what is safe to press. (one work item)

Use `@EXECUTE-LOOK` on each test. Add the tag of each part that the test covers.

Build the parts in this order. After each part, run only the tests that this part changes. Extend the existing workflows and share their steps, so that one test proves more than one part where the actions follow each other. The full check runs one time, at the end.

`@LOCK-REMOVE` While Lock is on, the desk refuses to remove a cue stack, with the same text as for Move: "Execute is locked." The engine refuses the command too, as it does for each other change of the buttons (`crates/engine/src/front.rs`, `unlocked()`), so no other client can remove a cue stack. With Lock off, Remove works as now. (owner, 2026-12-22; product audit)

Extend the table of controls that Lock refuses in `e2e/workflows/exec-grid.spec.ts`. With Lock on, press Remove and then a cue stack: the refusal shows, the button stays, and its press gives the same DMX values as before. Say in the term Lock in `GLOSSARY.md` that it refuses Remove.

`@RELEASE-PLACE` Release all is in a line at the top of Running, above the list, as in the approved Lab (`theorylab/src/round2/views.jsx`). It does not move when a cue stack starts or stops, or when the list scrolls. No Stop button ever shows at a place where Release all was. The Stop buttons are as high as the other buttons that the operator presses in a show. Release all does the same as now. (owner, 2026-12-22; product audit)

Extend `e2e/workflows/solo-release.spec.ts`. Compare the place of Release all with 0, 1, 2 and many cue stacks in the list: it is the same. A press at the place of the first Stop after the list gets empty changes no DMX value.

`@WAIT-LOOK` While a cue stack waits for its beat or its bar, the edge of its button blinks on the beat and the button is not filled. The button fills when the cue stack starts. Running shows the same difference and says that the cue stack waits. A second press still cancels the start. The engine already reports the state Waiting with its beat (`ui/src/engine-api.ts`, PlayState), so the engine does not change. The pad of the APC mini mk2 uses the same rule: Q39 asks for this blink, and APC-MINI builds it. (owner, 2026-12-22; product audit)

Extend the test of Start in `e2e/workflows/exec-grid.spec.ts`. Press a button with Start Bar between two bars: the button shows that it waits, and the DMX values do not change. At the frame of the bar, the DMX values change and the button is filled. Cancel one start with a second press.

`@STACK-COLOUR` A cue stack has a colour. Its first value comes from the colour in Cue 1, so the operator does nothing. The Cue stack options can change it. While the cue stack is off, its button has an edge in this colour. While it runs, the button is filled with it, and the text on it stays easy to read on each colour. Running and a playback fader use the same colour. The show file keeps it, and an old show gets its colours when it opens. DECISIONS.md already says that a cue stack that plays fills its control with its own colour. APC-MINI uses the same colour for its LEDs, so build this first. (owner, 2026-12-22; product audit, selected from the list)

Extend `e2e/workflows/exec-grid.spec.ts`. Record a cue with Red: its button has a red edge. Press it: the button is filled with red, and the DMX output sends the red of the cue. The colour is the same after save and open.

`@EXECUTE-FILL` The columns and rows of a page share the free space of the view, so a cell grows with the display and all rows show with no scroll in the layout Show. The tools Move, Cue stack options, Page options, Remove and Used by are in one line at the top, as in the approved Lab. The controls of the tempo are in one place of their own and do not take space from the grid. Each target stays at least as large as now. (owner, 2026-12-22; product audit, selected from the list)

`@GO-LARGE` Go and Back take the extra height of a larger button. Go gets two thirds of the width and is filled, so a small miss does not press Back. (owner, 2026-12-22; product audit, selected from the list)

Extend `e2e/workflows/exec-grid.spec.ts` and `cue-timing.spec.ts`. All 8 rows show with no scroll, and a press on a cue stack in row 8 gives its DMX values. Give a button 2 rows: Go is higher than before, and a press in the lower half of the button gives the DMX values of the next cue. The owner allows changes to the locators and places in the locked layout tests for this item. Keep each DMX check.
