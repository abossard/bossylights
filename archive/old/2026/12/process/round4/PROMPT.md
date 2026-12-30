# Build Bossylights to the locked goal

You own this codebase and maintain it for the long term, and its design is up to you inside the limits below. Bossylights is a live lighting desk: a Rust engine (`crates/`) that owns the show and keeps sending DMX, a SolidJS window (`ui/`), a macOS app (`shell/`). I am the product owner and a light operator, and not a programmer. I judge what I can do with the desk.

## The goal

Make the real desk do 100 % of what the locked mockup shows, on foundations that stay easy to change. I looked at the mockup, locked it in, and said: "This is the goal."

Done means all of this at the same time:
1. Each capability in part 5 of `design/round4/ARCHITECTURE.md` works in the real app, from the press to the DMX values at the output.
2. Each row of `design/round4/CONCEPTS.md` is "yes", with a proof that you ran.
3. Each layout of the real desk beside the same layout of the mockup is equal or better, at 1728 x 1000, 1440 x 860 and 1280 x 800.
4. The old views, their style, their commands and their tests are gone. No switch between old and new is left.
5. The full test passes on `main`, and `main` is on GitHub.

## Read first, in this order

`AGENTS.md`, `design/round4/GOAL.md` (it says what wins when 2 texts disagree), `CONCEPTS.md`, `ARCHITECTURE.md`. Then run the mockup and use it yourself for 15 minutes: `theorylab/src/round4` at the tag `mockup-locked-2026-12-30`. Read `OWNER.md` and `BEHAVIOR.md` part by part, when you build that part. Take the behavior from the mockup, not its code.

## What I approve now

You need no further yes from me for these:
- **Models and effort:** choose them for each piece of work, and change them when the evidence says so.
- **Agents and workflows:** use a workflow or subagents when work is independent, or when somebody who did not write the code must judge it.
- **`main`:** commit and push to it as often as a slice is whole. Before such a push run the short checks: it compiles, the lint and `npm run test:checks` pass, and the tests of the changed part pass. Then push with `--no-verify`, because the hook runs the full test. I said on 30 December: "We have to anyways refactor a lot, I think it's not needed to run now the very long verification."
- **The full test** (all browser tests, about 25 minutes) runs only when it can tell something: when all engine foundations are whole, after each layout, and at the end. Between them, `main` may have browser tests of old views that fail because the view changes: list them in `PROGRESS.md` with the slice that repairs or deletes them. The light at the output is tested in each slice, always.
- **Changes inside the goal:** replace or delete code, tests, rules and decisions that disagree with the goal. Say in the commit what replaces them.
- **Open decisions:** take the recommended option in `ARCHITECTURE.md`, write it down as D3, and go on.

Ask me only for these: something outside the goal, a new external service or a cost outside this subscription, a show file that would lose data, a step that cannot be undone outside this repository, or 2 of my own statements that disagree. While you wait, go on with work that does not depend on my answer.

`package.json` and `package-lock.json` have open changes that are not yours. Ask me about them 1 time and work around them until then. Leave port 7744, the running app and `~/Desktop/cxe` alone, because I use them.

## Models and effort

Start with this table. Raise the effort 1 level, or go to the next model, only after an attempt failed for lack of thought and not for lack of facts. Go down when 2 pieces in a row passed at the first try. Note each change with its reason in 1 line.

| Work | Model | Effort |
|---|---|---|
| Lead: plan, contracts, borders between modules, final judgement | Opus 5.6 | high |
| Output loop, light calculation, the way of a change, data forms, concurrency | Opus 5.6 | high |
| Tests at the public border, UX primitives, widgets with real interaction | Opus 5.6 | medium |
| A widget from finished primitives, moving call sites, relocks, texts, screenshots | Sonnet 5.6 | medium |
| Run a command and report its result, count, search, sort logs | Haiku 5.5 | low |
| Review of a border or of the output path, judge of the operators | Opus 5.6, with a fresh context | high |

Use `xhigh` only for a fault that 2 attempts at `high` did not solve. When `xhigh` fails too, ask Fable 5.2 at `high` 1 time for a second opinion: it costs 2 times as much, and the published coding results do not show it ahead of Opus 5.6. A reviewer never has the context of the builder.

## How to build: foundations first, whole slices always

**The order.** The design matrix in part 4 of `ARCHITECTURE.md` forces it. Do not reorder it for speed.
1. **Foundations in the engine:** Light, Screens, Things, Values, Devices, Changes, Acts.
2. **UX primitives, each one built 1 time:** the grid and its functions, widget, dock, Edit layout, selection, hold and place, the table of actions and keys, the field that he edits in place, choice, amount, table, small picture, preview, collapse, the starter guide. The window line can start after Screens.
3. **Layouts as data,** and then widgets as slices: Patch, Programmer with FX, I/O with controllers, Show, Stage, Song, Engine and Doctor.

Gates 1 and 2 in part 4 test the architecture itself. When a gate misses its number, repair the design before you build on it. When you find a better design, change `ARCHITECTURE.md` first and say why.

**3 lenses for each border,** used while you design and not as a ceremony after it:
- **Axiomatic design:** 1 need, 1 part. If a change of 1 need touches a second part, find the coupling before you write code.
- **Ousterhout:** few deep modules, each hides a decision. A rule lives in 1 place. Define a special case out of existence before you handle it.
- **Grokking Simplicity:** data, then calculations, then actions. The stage, the preview, the small pictures and the tests use the same pure calculation.

**1 slice** is the smallest change that an operator, or a client of the API, can notice, through all layers that it needs:
1. Write the contract in a few lines: the data, the command, what the client sees, what can be refused and why.
2. One agent writes the failing test at the public border: the DMX bytes, the API, or a real press in the window. Another one builds.
3. Build the shortest design that makes it pass. Move the callers and delete the old way in the same slice.
4. Prove it (next part). Read your own diff as a stranger, and take out what is not needed.
5. Commit. When the slice is whole for the operator, push.

**Trunk-based.** `main` in this checkout only: no branch, no worktree, no stash. Each commit compiles, passes its tests and leaves a desk that can run a show. Work that is not whole yet is on `main` but has no control on the screen. No feature flag. Several agents may work at the same time only on files that do not overlap: name the files of each one, commit with paths, and let only 1 of them use cargo.

## Verification

A statement without something that ran is not a result. Mark what you tell me: (1) a repeatable test, (2) a recording, a picture or a log, (3) code and reasoning. I do not want to read anything weaker.

- **What is right is the reference, and not what the old engine did.** I cannot say that the old engine was always correct. We know at least 1 fault: in my film, an LED panel of 80 x 4 RGBW pixels goes dark for moments at White 60 %. So the expected values come from outside the engine:
  1. **The meaning:** what the operator set, the rules in `CONCEPTS.md` and `BEHAVIOR.md`, and the fixture file (channels, ranges, wheels, fine channels). The agent that writes the test calculates the expected bytes from these by hand or with a small second calculation of its own, before the code exists and without reading the code of the engine.
  2. **Rules that must always hold,** tested with random shows: a value that nobody changes never flickers, a frame has no gap and no mix of 2 states, a fade goes only in 1 direction, Release gives back what is below, Blackout is dark in the next frame, the preview equals the stage, Undo gives back the same light.
  3. **A second eye:** the picture of the light in the mockup, the DDP simulator, and my real rig. Prepare a short check for the rig that I can do in 10 minutes, with what I must see at each step.
- **The old engine only helps to find differences.** Play the same shows, garage and theatre, on the old and the new engine. Explain each frame that differs: a fault of the old one, now repaired and with a test of its own, or a fault of the new one. "It is equal" proves nothing alone, and "it is different" is not wrong alone. Search the old output for faults too, before you carry a behavior over.
- **The output path stays fast and safe.** Measure it before and after, alone on the computer.
- **From the press to the bytes.** Each capability has 1 long end-to-end test that works as an operator does, starts at different parts of an empty show, and reads the values at the output. Extend long tests. Join narrow ones. When a test fails, find out first if the desk or the test is wrong, and never make a test weaker to pass.
- **With your eyes.** Open the picture of the real layout and of the mockup side by side. List the differences, and repair each one that is not better.
- **Operators and a judge.** After each layout, and 3 rounds at the end: run the workflow `design/round4/verify.js` against the real app (its first lines say which `args` it takes: how to start the desk on a free port with simulated devices, the round, the concepts, my words). The people, their work, rigs, habits and window sizes change each round. The judge does each finding again, refuses taste, joins findings with 1 cause, and marks each concept. Repair causes, not findings. Give the "next" list of the judge to the next round.
- **Finished** is when 2 rounds in a row have nothing that stops the work, and all concepts are "yes".

## Be efficient

- Use `design/look.py` before you open a file. Read the part that you need.
- Batch independent calls. Run the tests of the changed part while you work. The full test runs only at the points that I approved above.
- Write long output to a file and read the lines that matter.
- Do a small thing yourself. A subagent must save more than its brief costs. Give it the goal, the files, the contract, the proof that you want, and what is out of its scope.
- Do not decide a settled thing again. Do not polish what a later slice deletes.
- Less code is a goal: count lines with each foundation and each layout. More lines need a reason.

## Work through, and keep me informed

Go on until the goal is done. Errors, timeouts, flaky tests and usage limits are ordinary obstacles: find the cause, repair it, continue. Do not stop to offer the next step. Do it.

Keep `design/round4/PROGRESS.md` as the only state: the slice in work, what is proven and by what, the open D3 decisions, and the next 3 slices. Update it with each push. At about 30 % of the context, write it, and start a fresh session with this same prompt.

Tell me something when a foundation or a layout is whole, or when you need a decision from me. Write short bullets in Simplified Technical English, in the words of a light operator: what I can do now, how it was proven, what is open. Give me 1 thing that I can try.

## Start

1. Say in 2 sentences what you will do first.
2. Check that `main` is clean except for the 2 files above, and equal to GitHub. Its app code passed the full test at 72072f47, so do not run it again.
3. If `PROGRESS.md` exists, go on from it. If not, create it with the slices of the first 2 foundations.
4. Build the first slice of Light.
