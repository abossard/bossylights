# What is open (30 December 2026, 12:35)

**In the new window (`/desk.html`) on `main`:** all layouts of the mockup, the Engine page with Doctor, the menu File, Tours, Undo and Redo, several MIDI controllers, WLED on the network. Each has a browser test down to the DMX values, `e2e/workflows/*-desk.spec.ts`, `patch.spec.ts`, `window.spec.ts`, `files.spec.ts`, `programmer.spec.ts`.

**Not on GitHub:** all commits since 1:30 of this night. The push check needs a state that compiles. `harness/out/b4/checkpoint.sh` commits everything as soon as it compiles.

**In work** (agents of the session "OLD BUILD 3", which sends their results by mail):
- Go or a wait time for each cue, Record as 1 command, Go to a cue. FX without a limit are committed (7dc2d1c2, repair 8c3066e6), and their full tests did not run yet.
- No fixed limits: values, cues and groups are in the files, universes, lights and outputs are in a copy at `harness/out/limits/snap`.
- 1 cue stack on several buttons, with palettes and FX on the page.
- Copy of fixtures with their light in the cues, members of groups, Go, Back and Stop all as requests.
- An output as a thing of the show, with a name, and 1 device for 1 output.
- More functions for the controls of a MIDI controller, and the live LED colours in I/O.
- Undo live, and the list of changes with Accept and Reject.
- The faults of the previews, "Engine not connected" by mistake, Record live after a crash.
- The tests of the output threads (`crates/output-orders`).

**Free to start:** FX in the Programmer, values that work on each fixture type, trusses, own fixture types, numbers of fixtures. What the window still misses: `harness/out/b4/missing-*.md`.

**At the end:**
1. All tests. Known red or never run: 1 FX test ("a script that does not answer"), `scenarios` and `admit` of `engine-server`, `deck_shows`, `exec-grid.spec.ts`, `show-file.spec.ts`, the app (`npm run test:app`), the file selectors in the real app, a real WLED, a real controller.
2. Fresh operators use the desk: `design/round4/verify.js`.
3. The new window replaces the old one, and the old window, its commands and its tests go.
4. The old marks in the comments of the code go, for example "(D3)" and "(Q 50)".

**A desk to try** runs at `http://127.0.0.1:5174/desk.html?engine=ws://127.0.0.1:7755/api` (state of 10:05, folder `harness/out/b4/try`). It belongs to the session "OLD BUILD 3" and stops with it.
