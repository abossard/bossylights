The design findings that nobody repaired are closed. (part of ONE-PLACE)

`findings.txt` in this folder has the 38 findings with the mark "later" from the reviews of 16 packages. DESIGN-FACTS checks each one against the code of today. A finding that still stands is repaired here, if PLAY-ANSWERS or INTENT-ONLY did not repair it. The 4 state machines of the UI with no user go: tempo, indicator, surface and addLights.

Verify: each of the 38 lines has a result: repaired with its commit, already gone, or refused with the reason. All tests pass with no change. There are fewer lines of product code than before.

Also here: 2 comments name `docs/design/port.md`, which is gone (`scripts/layers.mjs`, `ui/src/port.ts`). The 25 lines of `differences.md` in the folder of DESIGN-FACTS each get a repair with a test that fails today, or a reason.

Also here: the rule "the engine is not ready, so this control is off with ENGINE_GONE" is in `Learn.tsx`, `SearchAll.tsx`, `Bar.tsx`, `Arrange.tsx` and `PlaybackControls.tsx`, beside `main.tsx` and `selection.ts`. Each control of the kit already asks the desk (`inDesk`). (merge of UI-EXECUTE, 2026-12-25)
