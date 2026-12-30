# What is open (30 December 2026, 13:15)

**In the new window (`/desk.html`) on `main`:** all layouts of the mockup, the Engine page with Doctor, the menu File, Tours, Undo and Redo, several MIDI controllers with functions and live LED colours, WLED on the network, outputs with a name. Each has a browser test down to the DMX values, `e2e/workflows/*-desk.spec.ts`, `patch.spec.ts`, `window.spec.ts`, `files.spec.ts`, `programmer.spec.ts`.

**Not on GitHub:** all commits since 30 December, 5:58. The check before a push stops at clippy and cargo fmt (`harness/out/b4/push.log`).

The owner, 30 December 2026: "main, finish all work and make it one coherent product".

**First: the merge of the limits.** The agent for the limits of the session "OLD BUILD 3" brings its copy (`harness/out/limits`) to `main` as 1 commit. Until then nobody else changes the engine crates, and nobody pushes. Also open before a push: after a restart of the engine, a DMX USB Pro gets no DMX data in 1 of 3 test runs.

**In work** (agents of the lead in TUIOS tabs, orders in `harness/out/lead/order-*.md`, the rules for all in `rules.md`):
- Stage: surfaces, Place all, Space evenly, Point and Fan. Trusses are committed.
- Compare: the differences between the mockup and the real desk, `harness/out/compare/differences.md`.
- Checks: the check for a push. The Engine page is repaired.
- Values: values that mean the same on each fixture type, groups with no fixtures, palettes, Edit cue, Highlight.
- FX: FX in the Programmer, the shapes, drives, stored FX with layers.
- Page: the differences in Page and Patch.

**Not started:** own fixture types, numbers of fixtures, more stories for `crates/output-orders`. The tests that must run after the merge: `harness/out/lead/todo.md`.

**At the end:**
1. All tests. Known red or never run: 1 FX test ("a script that does not answer"), `scenarios` and `admit` of `engine-server`, `deck_shows`, `exec-grid.spec.ts`, `show-file.spec.ts`, the app (`npm run test:app`), the file selectors in the real app, a real WLED, a real controller.
2. Fresh operators use the desk: `design/round4/verify.js`.
3. The new window replaces the old one, and the old window, its commands and its tests go.
4. The old marks in the comments of the code go, for example "(D3)" and "(Q 50)".

**A desk to try** runs at `http://127.0.0.1:5174/desk.html?engine=ws://127.0.0.1:7755/api` (state of 10:05, folder `harness/out/b4/try`). It belongs to the session "OLD BUILD 3" and stops with it.
