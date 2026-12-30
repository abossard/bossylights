# What is open (30 December 2026, 13:15)

**In the new window (`/desk.html`) on `main`:** all layouts of the mockup, the Engine page with Doctor, the menu File, Tours, Undo and Redo, several MIDI controllers with functions and live LED colours, WLED on the network, outputs with a name. Each has a browser test down to the DMX values, `e2e/workflows/*-desk.spec.ts`, `patch.spec.ts`, `window.spec.ts`, `files.spec.ts`, `programmer.spec.ts`.

**Not on GitHub:** all commits since 30 December, 5:58. The check before a push stops at clippy and cargo fmt (`harness/out/b4/push.log`).

**In work** (agents of the lead, orders in `harness/out/lead/order-*.md`):
- Stage: trusses, surfaces, Place all, Space evenly, Point and Fan.
- The comparison of each layout with the mockup: `harness/out/compare/differences.md`.
- The Engine page (no names of the show in the session log) and the check for a push.

**In work** (agents of the session "OLD BUILD 3", which sends their results by mail):
- FX, Go, Record: the full tests.
- No fixed limits: universes, lights, plays and outputs are in a copy at `harness/out/limits`. The previews still have a limit of 8 threads.
- 1 cue stack on several buttons, with palettes and FX on the page.
- Copy of fixtures, members of groups, Go, Back and Stop all as requests.
- Undo live, and the list of changes with Accept and Reject.
- The tests of outputs as things, and of the output threads (`crates/output-orders`).

**Free to start:** FX in the Programmer, values that work on each fixture type and for a group with no fixtures, own fixture types, numbers of fixtures. What the window still misses: `harness/out/b4/missing-*.md`.

**At the end:**
1. All tests. Known red or never run: 1 FX test ("a script that does not answer"), `scenarios` and `admit` of `engine-server`, `deck_shows`, `exec-grid.spec.ts`, `show-file.spec.ts`, the app (`npm run test:app`), the file selectors in the real app, a real WLED, a real controller.
2. Fresh operators use the desk: `design/round4/verify.js`.
3. The new window replaces the old one, and the old window, its commands and its tests go.
4. The old marks in the comments of the code go, for example "(D3)" and "(Q 50)".

**A desk to try** runs at `http://127.0.0.1:5174/desk.html?engine=ws://127.0.0.1:7755/api` (state of 10:05, folder `harness/out/b4/try`). It belongs to the session "OLD BUILD 3" and stops with it.
