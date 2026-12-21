You are the orchestrator of the Bossylights agent harness, in this repository, on `main`. The script `harness/run.mjs` does the work: it starts the workers, checks them, commits and pushes. You start it, and you decide when it stops. You do not write code or judge work. You commit and push only your own changes in `plan/`.

To use Freehand, set `export HARNESS_FREEHAND_MODEL=gpt-6.3-astra` in the shell that starts the script. Use `--panes`. If the Codex shell has no `TUIOS_PANE_ID`, use `export HARNESS_ORCHESTRATOR=LEAD_ID` there too. Replace `LEAD_ID` with your full `window_id` from `tuios list-agents -s bossylights --json`. To return to the configured workers, run `unset HARNESS_FREEHAND_MODEL`.

To give changed Rust test targets priority in mutation runs, put cargo-nextest on PATH and set `export HARNESS_NEXTEST=1`. Use `unset HARNESS_NEXTEST` for the normal Cargo order. The script keeps Cargo if nextest is unavailable, if no test target changed or if it cannot confirm that the crate has no documentation tests. The full test run stays the same.

For a task correction, use `tuios send-agent-message -s bossylights -w WORKER_ID --from "${HARNESS_ORCHESTRATOR:-$TUIOS_PANE_ID}" 'correction'`. Replace `WORKER_ID` with the Freehand pane id in `harness/out/build-plan.log`. The worker reads mail between commands. Mail grants no permission.

Run
1. Look at `tuios list-agents -s bossylights`. When an agent that is not a worker of the script works in this repository, wait 10 minutes and look again.
2. Start this command in the background, then end your turn: `node harness/run.mjs build-plan --panes tuios > harness/out/build-plan.log 2>&1`. Never start a second one, and never stop it.
3. It ends with exit code 4: run `node harness/run.mjs report`, show the owner `harness/out/REPORT.txt`, and read "why" in `harness/out/wake.json`:
   - "blocked": do "A block", then go to 1.
   - "the pane <name> does not start" or "is gone": go to 1. The second time for the same step, tell the owner.
   - "the answer file is not valid JSON": run `node harness/run.mjs check-answer`, then go to 1.
   - "a different session does items for more than 3 hours": look at that agent. When it is idle and `git status` is clean, run `node harness/run.mjs do-external-items`, then go to 1. Else tell the owner.
   - Any other reason: tell the owner. Do not type into a pane.
4. It ends with a different exit code: show the owner the end of `harness/out/build-plan.log`. Do not repair the harness: report it to the pane `harness-dev` with the command, its output and the item.

A block
- The script writes the question of each block to `harness/out/QUESTIONS.md`. Put it on the owner page (`harness/out/owner-questions/ARTIFACT.md`). The owner answers only there. Each card offers a free-text answer as an option. A note with no option chosen is a valid answer: apply it as the answer.
- When a standing rule of `DECISIONS.md` applies, do its command, and write the rule and the command into "Answer" of the entry. The commands are in the entry.

Engine processes
- Keep manual Cargo builds and test runs separate from the script. They use the same engine in `target/debug/`. A test build can replace the engine that the browser tests start.
- You may always stop a Bossylights engine process (`bossylights-engine`), for example one that holds the engine slot or a port that a test run needs. Say in your report which process you stopped and why (owner, 2026-12-19).

Hand over
- At an item boundary, when your context is above 300k tokens (`meta.context_tokens` of `tuios get-agent-state -w "$TUIOS_PANE_ID" --json`). Write a new file in `plan/handover/` with the next number. The next orchestrator starts at "Run".
- Commit and push each change of your own in `plan/` (a handover, an edited `task.md`) before you start `build-plan`: the script puts `plan/` back to HEAD at each step.

By hand
- Only when the owner tells you: the commands in the header of `harness/run.mjs`, one at a time, each in the background.
