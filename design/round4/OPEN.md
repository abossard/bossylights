# What is open (30 December 2026, 13:15)

**In the new window (`/desk.html`) on `main`:** all layouts of the mockup, the Engine page with Doctor, the menu File, Tours, Undo and Redo, several MIDI controllers with functions and live LED colours, WLED on the network, outputs with a name. Each has a browser test down to the DMX values, `e2e/workflows/*-desk.spec.ts`, `patch.spec.ts`, `window.spec.ts`, `files.spec.ts`, `programmer.spec.ts`.

**Not on GitHub:** all commits since 30 December, 5:58. The check before a push stops at clippy and cargo fmt (`harness/out/b4/push.log`).

The owner, 30 December 2026: "main, finish all work and make it one coherent product".

**The fixed limits are gone** (f3eea988). Before a push: a lost DMX USB Pro must come back (`engine-desk.spec.ts:20`), a press during a long edit must be in the next frame (`front_on_the_wire`), and `scripts/pre-push` must be green.

**The plan** (the owner, 30 December 2026): 1 item for all changes of the engine, 1 item for the fundamental parts of the UI, and 1 item for each screen. An item is finished when its screen works in the real desk like in the mockup. The goals of `GOAL.md` are the test for it.

| Item | Card | Goals |
|---|---|---|
| ENGINE: all changes that the new UX still needs | t71 | Values with a meaning, used by all screens |
| UI FUNDAMENTALS: layout, selection, dock, words | t72 | Widgets on a grid; Library left; 1 selection; Safe editing; The words |
| SCREEN Programmer | t73 | No fixed order; Select by name or by picture; Everything for a task is in view; The Programmer |
| SCREEN Show | t74 | 1 selection; You see the light before it goes to the stage |
| SCREEN I/O, with the controllers | t75 | Each layout has its own job; MIDI controllers under Found |
| SCREEN Stage | t76 | The screen shows the real thing |
| SCREEN Start: starter guide, Tours, the menu File | t77 | Tours; Files and folders |
| SCREEN FX | t78 | You see the light before it goes to the stage |
| SCREEN Patch | t79 | Each layout has its own job; No fixed limits |
| SCREEN Song | t80 | No fixed order; Everything for a task is in view |
| SCREEN Engine | t81 | The Engine page; No fixed limits |
| Full review of the complete desk, as an operator | t44 | All |
| Large check | t34 | All |

A step is finished when the operator can do it in `/desk.html`. The owner: "if the code runs and looks fine and a smoked test confirms it or a visual check, than it's good to go".

**Checks** (the owner, 30 December 2026: "the checks need to be very quick, and then we do a large check, once the work is generally finished"): a step has only 1 smoke test or 1 look at the desk. When both lines are finished, a fresh agent reviews the complete desk 1 time, as a light desk operator. Then comes the large check with all tests, 1 time.

The differences from the mockup: `harness/out/compare/differences.md`. Open points for the lead: `harness/out/lead/todo.md`.

**At the end:**
1. All tests. Known red or never run: 1 FX test ("a script that does not answer"), `scenarios` and `admit` of `engine-server`, `deck_shows`, `exec-grid.spec.ts`, `show-file.spec.ts`, the app (`npm run test:app`), the file selectors in the real app, a real WLED, a real controller.
2. Fresh operators use the desk: `design/round4/verify.js`.
3. The new window replaces the old one, and the old window, its commands and its tests go.
4. The old marks in the comments of the code go, for example "(D3)" and "(Q 50)".

**A desk to try** runs at `http://127.0.0.1:5174/desk.html?engine=ws://127.0.0.1:7755/api` (state of 10:05, folder `harness/out/b4/try`). It belongs to the session "OLD BUILD 3" and stops with it.
