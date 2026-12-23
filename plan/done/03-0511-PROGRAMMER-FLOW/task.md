Record, store, update, release and remove in the Programmer. (one work item)

Use `@PROGRAMMER-FLOW` on each test. Add the tag of each part that the test covers.

Build the parts in this order. After each part, run only the tests that this part changes. Extend the existing workflows and share their steps, so that one test proves more than one part where the actions follow each other. The full check runs one time, at the end.

`@RELEASE-NOTHING` With no fixture selected, Release releases each value of the programmer with its Fade, and the cue stacks that run continue. With a selection, it releases only the selection, as now. While the programmer holds a value, the button Release is filled in the pink of the programmer in each layout, so the operator sees why a light does not follow a cue stack. This changes the agent decision A 68. After PROGRAMMER-LAYOUT. (owner, 2026-12-22; product audit, selected from the list)

Extend `e2e/workflows/palettes.spec.ts`. Start a cue stack with a colour, press a palette in a cell of Execute with no fixture selected, then press Release. The DMX colour goes back to the colour of the cue stack, which is still in Running, and the button is not filled any more.

`@RECORD-RESULT` After Record, one line beside the button shows the new cue stack: its name, its page and its place, with the field Name and the button Stop. In the Cue stack options, Record says which cue it makes, for example "Record Cue 4". The line goes at the next change in the programmer. After PROGRAMMER-LAYOUT. (owner, 2026-12-22; product audit, selected from the list)

`@STORE-REPLACES` Store palette, Store position palette and Store group clear the name after a store that works. When the name is in use, the button says what it replaces and how many cues use it, for example "Replace Red, in 6 cues". Store on an existing name still replaces it. While the programmer holds no colour, Store colour palette is off and says why, so it never stores black by accident. Store group on an existing name keeps the grid of the group for the fixtures that stay. (owner, 2026-12-22; product audit, selected from the list)

Extend `e2e/workflows/cue-record.spec.ts` and `palettes.spec.ts`. Press Record, type a name in the line and press Stop with no change of layout: the DMX output goes to rest, and Execute shows the name. Store Orange again with a new colour: the button names it with its cues, and those cues give the new colour. With no held colour the button is off, and a cue with Orange keeps its DMX values.

`@UPDATE-ADD` When the programmer holds a value that no cue controls, Update offers the cues that are active now, and the operator selects one to take the value. So a fixture or an attribute goes into a cue that exists, with no new cue stack. The values that a cue already controls work as now. The other cues of the cue stack do not change. The engine command UpdateCue already takes any target. After PROGRAMMER-LAYOUT. (owner, 2026-12-22; product audit, selected from the list)

Extend `e2e/workflows/cue-record.spec.ts`. Run a cue that has only a dimmer, set the colour of another fixture, press Update, select the cue and press Confirm. Release the programmer: the DMX output keeps both, also after Stop, a new start, save and open.

`@GROUP-REMOVE` The operator can remove and rename a group. The engine has RemoveGroup, which also removes its group master, but the UI does not send it. (owner, 2026-12-22; product audit, selected from the list)

`@MASTER-REMOVE` The operator can remove a group master and keep its group, so that there is room for another one. A group at 0% goes back to 100% when its group master goes, and the desk says this before the second press. (owner, 2026-12-22; product audit, selected from the list)

`@PALETTE-REMOVE` The operator can remove and rename a colour palette and a position palette. (owner, 2026-12-22; product audit, selected from the list)

Each Remove needs a second press, and the first press says how many cues use it. A cue that uses a removed group or palette keeps the values that it had, so that no light changes. A new name changes each place that shows it, and no DMX value. The show file keeps all of it.

Extend `e2e/workflows/palettes.spec.ts` and `masters.spec.ts`. Remove a palette that a running cue uses: the DMX values stay, also after a new start, save and open. Rename a group: its cues and its group master work as before.

The tests of the 4 parts are written and red: the tag `programmer-rest-tests` (commit 05881a27), and as a patch in `harness/out/packages/PROGRAMMER-REST-tests.patch`. PROGRAMMER-LAYOUT is on `main`. (2026-12-23)
