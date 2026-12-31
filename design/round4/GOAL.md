# The goal: the UX of the mockup

The owner, 30 December 2026, on the mockup: "The way the mockup is right now: lock it in." And: "This is the goal."

The mockup is `theorylab/src/round4` at the tag `mockup-locked-2026-12-30`. Run it: `cd theorylab && npx vite build -c vite.round4.config.js`, and serve the folder. The real desk looks like it, works like it and has its keys, with real light.

**Think from the user** (the owner, 30 December 2026: "The user is an entity, the user uses the buttons on the Programmer to do stuff"). The user does things. A screen is the place with the buttons for 1 purpose, and it does nothing by itself. The engine stores the values and sends the DMX.

| Screen | What the user does there |
|---|---|
| Programmer | Selects fixtures, sets their values, records cues |
| Show | Plays cue stacks during the show |
| Patch | Adds fixtures and sets their addresses |
| I/O | Connects outputs and controllers |
| Stage | Places the fixtures in the room and points them |
| Song | Assigns cue stacks to the parts of a song |
| FX | Builds an FX and plays it on fixtures |

- **No fixed order.** The operator can start with any part of the desk, also in an empty show, and finish real work there. A cue stack needs no page, and a group needs no fixture.
- **Widgets on a grid.** Every widget can be moved, resized, added and removed, also in the dock. A screen that nobody planned works too. Each widget fits its size, and no text is cut.
- **Library at the left, the work in the middle, narrow details at the right.** The sides collapse.
- **The window shows the real thing:** the gobo, the beam, the colour, the movement, the cable.
- **You select by name or by picture.** A fader is only for an amount.
- **1 selection, and 1 way to pick something up and put it down,** with the mouse and with the keys. A wrong place says why.
- **Everything for a task is in view.** No sudden change of the view, and no question before a simple change.
- **Each screen has its own job.** Patch shows the outputs, and I/O sets them.
- **The Programmer** is the place to select, set values, record cues and build cue stacks.
- **Safe editing.** Undo and Redo for everything. Accept and Reject only for changes that break something.
- **Preview:** the operator right-clicks a button, or selects a cue or an FX, and the widget Preview shows what it looks like. The DMX output does not change.
- **Files and folders** open with the selector of macOS.
- **The words are those of light operators.** `GLOSSARY.md` has them.
- **Guides** help with a new, empty show, and the operator can skip them.
- **MIDI controllers** show under "Found", and nothing uses one before the operator adds it.
- **The Engine screen** shows live how the desk works, and where latency and load come from.
- **No fixed limits.** The desk refuses nothing because there is too much of it.

`BEHAVIOR.md` describes how each part of the mockup works. `OWNER.md` has the words of the owner. When they disagree, the latest words of the owner win, then the mockup.
