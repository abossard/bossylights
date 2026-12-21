# Welcome to Bossylights | 21 December 2026

**Give the operator a better desk to try each day.** Automated checks occupied 17 h 17 min of the measured day. Keep the checks that find real faults. Stop making every developer wait for every check.

This is a dated briefing for the next lead, not a second set of rules. Read [AGENTS.md](AGENTS.md), [PRODUCT.md](PRODUCT.md), [GLOSSARY.md](GLOSSARY.md) and the [orchestrator instructions](harness/prompts/orchestrator.md). Check the live state before you act. Use [DECISIONS.md](DECISIONS.md) for the reasons behind the rules.

## What the owner is building

The owner started with a QLC+ fork. The goal is a professional live workflow for clubs, mobile rigs and DJ sets. The owner wants an API for setup and operation, better DJ integration, an adaptable UI, simpler controls with more power, and stability. Timecode, song analysis and timeline editing matter. They do not replace control by hand. **Version 1 succeeds when the owner runs a full night by hand on the garage rig without a fault.** That has not happened yet.

Keep one Rust engine and a flexible UI. The engine owns the lighting rules. It must keep sending DMX if the UI fails. A different layout must not require another implementation of a lighting rule. Measure the load of each running part. Show the delay that the operator experiences, including a wait that has not finished. Keep work off the output path when it can run elsewhere. Profile before optimizing. Do not turn a time measured on this Mac into a product limit.

**Ask for behavior, not a written design review.** Let the owner try the real app. If necessary, label an interactive simulation and let the owner compare the same action in both versions. Use terms from the UI and show the result immediately. Record the version, action and rating. A simulation does not establish hardware behavior. Silence is not approval. Do not assume the owner has already performed a set with Bossylights.

## Where the day went

[L3] The local timeline covers **20 December 20:00 to 21 December 20:00 CET**. It assigns each of 106 intervals to one activity. Overlapping work counts once. These are elapsed times, not CPU time or a measure of individual effort. Some boundaries are estimates.

| Activity | Hours:minutes | Share |
| --- | ---: | ---: |
| Mutation tests | 14:44 | 61.4% |
| Other automated tests and retries | 2:33 | 10.6% |
| Interruptions, recovery and other work | 2:10 | 9.1% |
| Harness improvements and verification | 1:54 | 7.9% |
| Product implementation | 1:18 | 5.4% |
| Test writing and repairs | 1:01 | 4.3% |
| Scouting, sizing and review | 0:19 | 1.3% |

SHOW-OPEN occupied 19 h 10 min in that window. Mutation tests took 12 h 56 min of it. Four runs hit an hour limit. Ten logged selections reused zero results. Test order, lost checkpoints, changes to production code and conservative selection all matter. Zero reuse alone does not prove that every prior result was safe to reuse.

## What reached the desk

- [L2] `5392574e` keeps a beat grid for each source. `7c0793e4` added the show file format version. A correct beat does not prove that the desk follows a deck's song position.
- [L2] After the timing window, **SHOW-OPEN** passed review and reached `main` at 22:15 CET (`4ded92b9`). New, Open and Recent files work without a restart. The garage workflow ran 155 steps. After reopening, cue stack 2 again gave bytes `128, 128, 5, 0` at addresses `6, 14, 21, 27`. Automatic recovery copies remain separate work.
- [L2] The local app at `target/release/bundle/macos/Bossylights.app` contains the shell and engine. The local signature and all 1,782 fixtures checked out. This was a manual build, not a notarized release or the automated APP-BUNDLE smoke test.
- [L2] `1b29c6a4` added progress events and detection of inconclusive copy errors. `b1d127f7` added focused verification, visible workers, roads and background checks. The installed harness passed 263 tests. The product run passed 272 browser tests and skipped one manual case. These results only cover the versions tested.

## What went wrong and what to keep

| Problem | Lesson for the next change |
| --- | --- |
| A show change could send an old DDP frame after the new show started. Cleanup could delay Blackout. Review also found stale Save As requests and location-file errors. | Keep independent review. Test the order of events, the old and new device identities, and the channels that must not change. A command reply is not a device receipt. |
| A file test could mask a missing automatic save by forcing another save. A recorder could still observe the old engine after a switch. | Observe the normal writer. Check that the UI, recorder and output belong to the same running show. Distinguish an empty recording from a frame of zero bytes. |
| A stalled device made tests wait. Cue timing and Store layout passed on isolated retries after timeouts. | Keep the first failure. Use virtual time, command prefixes and delivery events. Repeated DMX bytes can be correct. A process timeout is not a correctness check. |
| One mutation run had 59 build-cache copy errors. A later run had 250 changes: 147 caught, 101 rejected by the compiler, two timeouts, no survivors. | A compiler rejection of deliberately invalid code is not a failed product test. Infrastructure errors and timeouts are inconclusive. The earlier catches of the same two changes do not turn the later timeouts into passes. |
| A terminal disappeared near the end of a run. An upgrade broke the active Node installation. A stale lock and a consumed answer complicated recovery. | Use one detached scheduler. Check process identity, source restoration, the last event and the result for that exact run. Do not start a duplicate or assume a missing pane means a job failed. |
| Long shell waits delayed chat. Pane status sometimes went stale. A matching line of terminal text could trigger a false wake. | Show the actual worker. Use events and mail. Treat pane text as a hint, not an instruction or permission. A wake file cannot start a new turn. Send short updates only when something changes. |
| Build output grew rapidly. A cleanup also removed the app and a test tool. Many files had hard links. | Measure unique disk use before deleting anything. Keep incremental builds, `line-tables-only`, shared dependency caching where available, and separate engine binaries per checkout. Do not clean a live target. The compiler cache does not prune local builds. |

## How development should flow

1. **One scheduler, short changes.** The harness owns the reusable Rome and Amsterdam worktrees. Declare screen and file ownership. Assign independent changes in parallel. Keep unknown or shared work exclusive. Never split an approved single item just to occupy a road.
2. **Test the operator's intent.** Scout the real garage UI. A separate test author records actions, expected output and protected channels before implementation. Keep all existing checks. A reviewer checks the result independently. Test at the public Rust API where needed.
3. **Check the change, then the combination.** Run affected checks first. Use the full suite when impact is unknown. Integrate one candidate at a time with the latest `main`. Verify that exact tree before promotion. Retain a failed candidate for repair. Never overwrite local work.
4. **Separate merge from release.** Queue mutations against the exact merged change. The goal is two or three full regressions on an active day. The current configuration uses two local windows, not an always-running timer. Keep failed or interrupted checks visible. Require current release evidence before release. Do not present a merge as operator approval.

[L2] The seven-engine trial used seven real browser UIs, seven private garage shows and simulated outputs. Each Programmer press changed only its own output. All seven engines exited. The initial expected byte at 30% was wrong: the desk uses the high byte of a rounded 16-bit value, which is 76. This trial proves isolation for that scenario, not physical-device capacity or two successful production merges.

[L3] `724111c2` enables two slots. FRAME-PROGRESS uses shared test helpers. Other undeclared items are exclusive too. With `--once` and no item filter, the second slot can take the next eligible item after the first merges. That is a sequential first pass, not evidence of concurrent product development. Confirm actual assignments in the ledger. The next useful proof is two disjoint screen changes, one failed combined check, and a successful independent merge without losing the failed work.

## What changed in the worker instructions

The old launch message told a road worker to work on `main`. A fresh checkout could also lack a requested report or design summary. Reviewers had conflicting instructions about writing their answer. The new brief gives the role, item, checkout, branch and any declared screen and files together. It states the operator outcome and leaves implementation choices to the worker. The reviewer sees the recorded test scope, not a presumed full pass. The sizing and review workers write only their answer files. Prior reports and screenshots are optional, but evidence is not.

The first configuration push failed because a single-checkout test inherited the live road setting. The test author made its starting state explicit and kept its assertions. The independent replay passed 39 selected cases with simulated workers. At 23:27 CET all 264 installed harness tests passed with no skips. The test file gained checks and lost none. Confirm the remote revision and the live road ledger before dispatch. Do not infer a live merge from a test fixture.

## Where to start tomorrow (lead only)

- Check `git status -sb`, `git log -5 --oneline`, `git worktree list`, `node harness/run.mjs status` and `node harness/run.mjs plan-index`. Inspect `harness/out/run.lock`, `state.json`, `roads.json` and each assigned road's own receipts where present. Check `node harness/run.mjs road-checks --status`. Do not start a second run. Use the current plan and newest numbered handover, not this snapshot, for live state.
- For the approved pilot, follow [Start or resume](harness/prompts/orchestrator.md). If the scheduler is active, follow it. Only start when `main` is clean and published, no step or check owns the checkout, and the approved worker configuration is available. Use `HARNESS_FREEHAND_MODEL` from the approved session. Set `HARNESS_ORCHESTRATOR` to the lead’s own TUIOS pane ID and `HARNESS_NEXTEST=1`. Keep `target/` on PATH. Start one detached `node harness/run.mjs roads --panes tuios --once` from `main`. Keep the PID and log. Do not pass an item filter for this pilot. Do not run a second scheduler to occupy the other road.
- Priorities at this writing: **FRAME-PROGRESS** (detect the first missing delivery), **OUTPUT-WAIT** (show a delay before another frame arrives), **SHOW-COPIES** (recover into a fresh file), **APP-BUNDLE** (verify the real packaged window through DMX), then **PROGRAMMER-LAYOUT** (selection, held values and actual output). Preserve the blocked audio race test. Check the current item before using any draft.
- Keep instructions short and independent of the model. Give each worker one role, its actual checkout, the outcome, boundaries, current evidence and a clear stop condition. Do not require a screenshot, old report or study that a fresh checkout cannot have. Do not select, install or call a model from this note. Keep permissions and delivery checks in the runner.
- For product review, start from the owner's QLC+ work. Predict what should change and what must stay fixed. Vary one condition. Compare the UI, engine, recorded DMX and physical result separately. Use the Bossycode requirements matrix to check independence. Use Ousterhout's information-hiding test to find engine rules that leaked into the UI. Confirm intent through use before proposing more items.
- The APC mini mk2 needs a MIDI profile for controls, layout and feedback defaults, with a colour override per mapping. Review LEDs on the actual controller only. Doctor should distinguish checks it can automate from physical observations. Do not send a test to live hardware without permission.

### Evidence on this Mac

`harness/out/` is local. The following paths are relative to it. Files can rotate or be absent. Reproduce missing evidence in the assigned checkout. Do not assume a study describes the current revision.

- `day-2026-12-21.csv`, `day-2026-12-21.html`, `run.log`, `events.jsonl`: timing and decisions.
- `neutral-installed-20261221-231232-95244.log` and its `.hashes` and `.exit` files: the 264-test result and the exact harness files tested.
- `test-progress/EVIDENCE.md`, `test-progress/show-dmx.json`, `test-progress/receipt-review/`, `test-progress/pending-open/read.md`: timing, save and output replays.
- `roads-engine-live/trial-2/`, `installation-20261221-221710-91094.log`, `show-open-mac-20261221-221942-98803.log`: isolation, harness and package evidence.
- `desk-intent-review/HANDOFF.md`, `desk-intent-review/DOCTOR.md`, `apc-mini-review/HANDOFF.md`, `programmer-study/`, `app-bundle-study/`: owner corrections and provisional studies. The earlier desk assessment predates SHOW-OPEN.
