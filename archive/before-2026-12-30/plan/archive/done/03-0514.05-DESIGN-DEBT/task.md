The design findings that nobody repaired are closed. (part of ONE-PLACE)

`findings.txt` in this folder has the 38 findings with the mark "later" from the reviews of 16 packages. DESIGN-FACTS checks each one against the code of today. A finding that still stands is repaired here, if PLAY-ANSWERS or INTENT-ONLY did not repair it. The 4 state machines of the UI with no user go: tempo, indicator, surface and addLights.

Verify: each of the 38 lines has a result: repaired with its commit, already gone, or refused with the reason. All tests pass with no change. There are fewer lines of product code than before.

Also here: 2 comments name `docs/design/port.md`, which is gone (`scripts/layers.mjs`, `ui/src/port.ts`). The 25 lines of `differences.md` in the folder of DESIGN-FACTS each get a repair with a test that fails today, or a reason.

Also here: the rule "the engine is not ready, so this control is off with ENGINE_GONE" is in `Learn.tsx`, `SearchAll.tsx`, `Bar.tsx`, `Arrange.tsx` and `PlaybackControls.tsx`, beside `main.tsx` and `selection.ts`. Each control of the kit already asks the desk (`inDesk`). (merge of UI-EXECUTE, 2026-12-25)

Also here, 2 faults of `design/check.mjs` that an attack in a second project found (2026-12-25, both tested on our version):
- `allowed` compares a part of a word: the name MOST also permits MOST_FRAMES. It must compare the full name.
- The full file of an owner is free, so a new second place in that file is not found. Only the named function, type or constant must be free, with the `impl` of a type. On 2026-12-25 this hides 36 places here: 17 in `playback.rs`, which PLAY-ANSWERS closes, and 19 refusal texts in `PlaybackControls.tsx`.

Plant a fault for each one. A pattern that ran in the second project is in `harness/out/design-kit/owner-item.diff`, against an older version of the check: it finds the range of the named item with ast-grep and frees only this range. It does not free the `impl` of a type yet. The same project measured the check: it sees 19 % of the second places that its review found, and 2 of 24 new faults that an attacker wrote in a hurry. A closed state did more: 23 silent places for a new state before it, and 0 after it. So a closed type comes first, and the check is the second line.

Also here: "the take of the song has this cue stack on" is combined with the play in `controller.rs` (`stack_shows`, `level_of`) and in `Execute.tsx` (`levelOf`). One answer of the engine removes the second place. (merge of PLAY-ANSWERS, 2026-12-25)

**Built on 2026-12-25**, in the package INTENT-ONLY. Of the 38 findings, 25 are repaired, 9 were already gone and 4 are refused with a reason. Of the 25 differences, 19 are repaired, 1 was already gone and 5 are refused with a reason. Each result is in `findings.txt`. The 2 faults of `design/check.mjs` are repaired: it frees only the named item of an owner and the full name of an allowed place.

Proof: `npm run test:checks` and `npm run test:tools`.
