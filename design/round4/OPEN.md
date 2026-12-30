# What is open (30 December 2026, 13:15)

**In the new window (`/desk.html`) on `main`:** all layouts of the mockup, the Engine page with Doctor, the menu File, Tours, Undo and Redo, several MIDI controllers with functions and live LED colours, WLED on the network, outputs with a name. Each has a browser test down to the DMX values, `e2e/workflows/*-desk.spec.ts`, `patch.spec.ts`, `window.spec.ts`, `files.spec.ts`, `programmer.spec.ts`.

**Not on GitHub:** all commits since 30 December, 5:58. The check before a push stops at clippy and cargo fmt (`harness/out/b4/push.log`).

The owner, 30 December 2026: "main, finish all work and make it one coherent product".

**The fixed limits are gone** (f3eea988). Before a push: a lost DMX USB Pro must come back (`engine-desk.spec.ts:20`), a press during a long edit must be in the next frame (`front_on_the_wire`), and `scripts/pre-push` must be green.

**In work** (agents of the lead in TUIOS tabs, orders in `harness/out/lead/order-*.md`, the rules for all in `rules.md`):
- Checks: the check for a push, the red tests, the hang of `scenarios`.
- Stage: Place all, Space evenly, Point and Fan, a new show with 1 truss.
- Values: values that mean the same on each fixture type, groups with no fixtures, palettes, Record on a cell, Edit cue, Highlight.
- FX: FX in the Programmer, the shapes, drives, stored FX with layers.
- Page: New cue stack that waits for Go, Waiting, Flash, copies, names.
- I/O and Song: Find, the data of network devices, Art-Net, the start view in the show.
- Types: numbers of fixtures, own fixture types.
- Undo: the list of changes stays after a restart, each level is a step of Undo.

The differences from the mockup: `harness/out/compare/differences.md`. Open points for the lead: `harness/out/lead/todo.md`.

**At the end:**
1. All tests. Known red or never run: 1 FX test ("a script that does not answer"), `scenarios` and `admit` of `engine-server`, `deck_shows`, `exec-grid.spec.ts`, `show-file.spec.ts`, the app (`npm run test:app`), the file selectors in the real app, a real WLED, a real controller.
2. Fresh operators use the desk: `design/round4/verify.js`.
3. The new window replaces the old one, and the old window, its commands and its tests go.
4. The old marks in the comments of the code go, for example "(D3)" and "(Q 50)".

**A desk to try** runs at `http://127.0.0.1:5174/desk.html?engine=ws://127.0.0.1:7755/api` (state of 10:05, folder `harness/out/b4/try`). It belongs to the session "OLD BUILD 3" and stops with it.
