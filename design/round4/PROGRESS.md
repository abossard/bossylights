# Progress of the build of round 4

This file is the only state of the build. The order is `PROMPT.md`. The orders below are newer than the prompt, and they win over it.

## Orders of the owner after the prompt

- **Context (30 December 2026):** "dont forget to do handover when a session has more then aroudn 30% of theor context filled, use long context seession only." At about 30 %, a session updates this file, commits, and starts the next session. It uses only sessions with the long context.
  - Start the next session with `tuios start-agent "claude --model opus[1m] --effort high"`. Opus 5.6 has the window of 1 million tokens (code.claude.com, model-config), so 30 % is about 300,000 tokens.
- **Verification (30 December 2026):** "also it's fine to fully verify everythign ones all work is done. and until then to only do small verifications." This replaces "the full test before each push is the gate" and the operators after each layout. Until the end, run only the tests of the changed part. Run the full test, `compare` on both rigs, the 3 window sizes and `verify.js` when all the work is done.

## State

- 30 December, 01:35: nothing of the build is on `main` yet. A push of c9f92157 by the lead session runs its full test. Until its mail comes, nobody changes `crates/`, `ui/`, `shell/`, `e2e/`, `harness/` or `scripts/`.
- `theorylab/src/round4` belongs to the lead session until its mail comes.
- `package.json` and `package-lock.json` have open changes that are not from the build. The owner was asked on 30 December. Leave them out of each commit.
- Pictures of the locked mockup, empty and with the Garage example: `node harness/out/b4/mock.mjs`, into `harness/out/b4/mock`.

## Proven

Nothing yet.

## Light: contract

- **Data.** `Live` has all that a frame reads and changes: plays, levels, fades, the places of the FX, and the output at the last press. The stage has 1, and each preview has its own.
- **Calculation.** `light(plans, live, now, pictures, measure, out)` gives 1 frame. It has no clock, no thread and no file, and it allocates nothing. `Pictures` has 2 functions: ask for a picture of a script, and take the newest one. `Measure` has no return value.
- **What a client sees.** It sends the list of what is on its screen, `watch`, and gets the message `light` for each topic. A topic has an id. The same id with other values keeps its clock and its script.
- **What is refused.** A topic that names a thing that is not in the show. The answer names the thing.
- **What never happens.** A preview changes no byte of an output. A script that does not answer stops only its own picture.

| Slice | The operator or a client notices | Test at the border |
|---|---|---|
| Steady LED panel | A panel of 80 x 4 RGBW pixels stays lit at Red 62, Green 78, Blue 60, White 60 | The bytes of each pixel, calculated from the fixture file, in each frame. First show the fault in a test |
| Ask apart from take | Nothing. It makes the next slices possible | The tests of FX stay green |
| `Live` and `light` in `cue-stacks` | Nothing. The output loop calls the new calculation | The tests of `engine`, and `compare` on the garage rig 1 time |
| Preview of a cue | A client watches a cue, and gets its light. The output does not change | The light of the preview is the light at the output after the press |
| Preview of an FX with a script | Each setting changes the picture at once | The FX does not start again. A script that does not answer stops no other preview |

## Screens: contract

- **Data.** `Screen { id, name, data }`. `data` is text that the engine never reads. It is in the show, in the file and in Undo.
- **Commands,** until Changes brings the general edit: put a screen, and remove a screen. Put has `quiet`: then it makes no step of Undo, for example for a panel that the operator opens.
- **What a client sees.** All screens at the start, then only those that changed.
- **What is refused.** An id that is not there, and data above the limit that the engine gives to the client. No name is refused, and 2 screens can have the same name.

| Slice | The operator or a client notices | Test at the border |
|---|---|---|
| Keep a screen | A client stores a screen that the engine does not know | A screen of 48 x 2 with an unknown widget 2 times is equal after Save, Open and Undo |
| The open page | "Show this page" needs no layout. The controller shows the same page | The LEDs and the press of the controller follow the page |
| What the faders set | The faders of a controller set the colour or the position in each layout | A fader moves the correct DMX channel, with no layout named in the request |
| The old layouts go | An old show opens with its layouts in the new form | An old file with 1 layout. No name of a layout is in `crates/` |

## Next 3 slices

1. Steady LED panel.
2. Ask apart from take.
3. `Live` and `light` in `cue-stacks`.

## Decisions taken for now (D3)

| Decision | What proves it wrong |
|---|---|
| The fault of the LED panel is repaired before Light moves, so that the move does not carry it over | The cause is in a part that Light deletes |
| All open decisions in part 8 of `ARCHITECTURE.md` have the recommended option | The owner says another one |
| The commits stay on this computer until the owner says how to push with small checks, because the hook of the push runs the full test | The owner wants the pushes earlier |
