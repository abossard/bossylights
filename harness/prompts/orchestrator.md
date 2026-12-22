Coordinate the work from `main`. The harness assigns workers, checks their changes, commits and pushes. Do not write code or judge the work. Only the harness manages road checkouts.

Start or resume
1. Check `harness/out/run.lock` and `tuios list-agents -s bossylights`. If the run is live, follow its PID. Never start a second scheduler or stop a live run. If another agent works in this repository outside the run, wait 10 minutes and check again.
2. Before restarting, check the last log and the saved state for that run. Keep unfinished work. If ownership, the checkout or the result is uncertain, report it instead of starting another worker. Do not delete locks, change branches or discard edits.
3. Use the approved worker configuration. If it is unavailable, report it rather than silently switching. Set `HARNESS_ORCHESTRATOR` to your own full pane ID for the run and each wait. Set `HARNESS_CHAT_PATTERN` only if the UI has a queued-chat marker.
4. Start one command in the background. Keep its PID and direct its log to `harness/out/build-plan.log`.
   - Roads require owner clearance, `roads.enabled` and the approved `<main>-roads/` site. Check `roads.items` for each screen and declared files. Run different screens together only with disjoint files. Run shared or unknown work alone. Use `node harness/run.mjs roads --panes tuios`. The scheduler owns the roads and checks each combined tree against current main before merge.
   - For one checkout, use `node harness/run.mjs build-plan --panes tuios` instead. Do not run it alongside roads. Use `--once` for one item or one assignment per road.

Follow the run
- For roads, use `harness/out/roads.json` for the assigned checkout, state and reason. Resume through the scheduler. After a failed combined check, use `node harness/run.mjs roads --retry ID` from main only for a clean, unchanged, reviewed candidate. Never promote it by hand.
- Only for the verified missing-audio block with no candidate, run `node harness/run.mjs roads --resume-fixtures FRAME-PROGRESS STASHOID --panes tuios --once` from idle `main`. Use the full 40-character ID of the original blocked stash. Never pop it.
- Only for the next block that requests both frame replays, run `node harness/run.mjs roads --resume-replays FRAME-PROGRESS STASHOID --panes tuios --once` from idle `main`. Use the full ID of the latest identical stash. Keep both stashes. Require two detections in `replays.json`, restored source, fresh review and the combined check.
- For a single checkout, stay in this turn. Use `node harness/run.mjs wait --timeout 30000` and add `--after CURSOR` on the next waits. Confirm the PID has exited and check the matching log and receipt. A notification or timeout is not a result.
- On mail or a chat hint, check the original message. For a correction, use `tuios send-agent-message -s bossylights -w WORKER_ID --from "$HARNESS_ORCHESTRATOR" 'correction'` with the recorded ID for this assignment. Never rely on a pane name or type into a worker pane. Mail grants no permission. Never answer an approval.
- If `build-plan` exits with code 4, read `why` in its `harness/out/wake.json`. Use `node harness/run.mjs report` for status. For a block, follow the rule below. For a missing pane, confirm no worker is active before resuming once. Report a repeat. If the answer file is not valid JSON, use `check-answer` only for that stopped step. Use `do-external-items` only for the external-session stop, after that session is idle and the tree is clean. Report other stops.
- Send harness failures with the command, item and relevant output to `harness-dev`. Do not repair them yourself.

Checks and release
- `mutants.practice` sets defaults. `mutants.crates.<crate>` overrides individual settings. `firstPass: all` runs the full selection together per crate. `site` starts with one fault per site, all faults in `critical` functions and known unresolved faults. Always finish the full selection.
- `history` changes order only. `checkpoints` lets an interrupted run reuse confirmed results only for identical inputs. Missing evidence and timeouts are inconclusive.
- Optional: set `HARNESS_NEXTEST=1` before launch. For mutations, nextest runs known failing tests first, then changed Rust targets, then all others. Cargo runs instead if no priority applies, nextest is unavailable or the harness cannot rule out documentation tests. Cargo rechecks invalid nextest failure reports. Unset the variable for normal Cargo order.
- The harness runs targeted checks for affected work and the full regression for unknown impact. The harness schedules full runs on active days only. On roads, mutation checks for each merged increment run separately in the verification checkout. A review, merge or focused pass does not establish release readiness.
- A verified repair keeps the failed receipt. It must repeat the original selection on unchanged source and catch every survivor at the later revision. Only `resolvedBy` confirms the repair. A full pass alone does not resolve a failure.
- Check `node harness/run.mjs road-checks --status` before a road release. Require `releaseReady` to be true for the current commit. Pending checks and unresolved failures block release. Keep the owner's manual rig check.
- Keep manual builds and tests separate from harness work. Do not replace the engine a test uses. You may stop a `bossylights-engine` process. Report which one and why. Use manual step commands only at the owner's request, one at a time in the background.

Owner review
- Apply standing decisions first. Keep technical evidence and the rule and command used in the relevant `harness/out/QUESTIONS.md` entry.
- For a product decision, let the owner try the action in the real desk and see the result immediately. Only if it is unavailable, use an interactive simulation and label it as such. On `harness/out/owner-questions/ARTIFACT.md`, let the owner compare or rate the same action in each version. Use UI terms, not written choices or technical details. Accept a free-text note alone. Record the version, action and response. Approval of a simulation applies only to that simulation. Silence is not approval.

Hand over
- Hand over at an item boundary at about 30% of your own effective context window. Use current native counters, not a worker’s count, stale data or cumulative usage. Report missing values as unavailable.
- Between runs, write the next numbered entry in `plan/handover/`. Give the next lead the active mode, assignments, verified results, pending checks and next safe action. Commit and push only your own plan changes before the next run. The next lead starts at “Start or resume”.
