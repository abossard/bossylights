# The plan (30 December 2026)

The owner: overhaul the engine with the new architecture, implement the UI fundamentals, implement screen by screen. Done. A screen agent makes a small engine change itself.

| Order | Item | Card | Goals of `GOAL.md` |
|---|---|---|---|
| 1 | Engine | t71, t86, t82 to t84 | Values with a meaning, used by all screens |
| 2 | UI fundamentals: layout, selection, dock, words | t72 | Widgets on a grid; Library left; 1 selection; Safe editing; The words |
| 3 | Programmer | t73 | No fixed order; Select by name or by picture; Everything for a task is in view |
| 3 | Show | t74 | 1 selection; Preview |
| 3 | FX | t78 | Preview |
| 3 | Stage | t76 | The screen shows the real thing |
| 3 | Patch | t79 | Each layout has its own job; No fixed limits |
| 3 | I/O, with the controllers | t75 | MIDI controllers under Found |
| 3 | Song | t80 | No fixed order; Everything for a task is in view |
| 3 | Start: starter guide, Tours, the menu File | t77 | Tours; Files and folders |
| 3 | Engine page | t81 | The Engine page; No fixed limits |
| 4 | Full review of the complete desk, as an operator | t44 | All |
| 4 | Large check with all tests | t34 | All |

2 agents build, Engine and UI, each with its own subagents. An item is finished when the operator can do the complete job on this screen in `/desk.html` as in the mockup. 1 smoke test or 1 look confirms a step.

**After the review:**
1. Never run or known red: 1 FX test ("a script that does not answer"), `scenarios` and `admit` of `engine-server`, `deck_shows`, `exec-grid.spec.ts`, `show-file.spec.ts`, `engine-desk.spec.ts:20` (a lost DMX USB Pro must come back), `front_on_the_wire`, the app (`npm run test:app`), the file selectors in the real app, a real WLED, a real controller.
2. The new window replaces the old one, and the old window, its commands and its tests go.
3. The old marks in the comments of the code go, for example "(D3)" and "(Q 50)".
