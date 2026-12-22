Item {ID}: {TEXT}

Find out what the operator can do now, and what reaches the DMX output for each requested action. Report facts and traps, not a design.

{ONE_CHECKOUT}

Operate the real desk on the garage rig with one short probe, and read the DMX values in debug mode with the helpers in `e2e/`. Keep the probe and its results in `harness/out/{ID}/scout/` (`--reporter=list --output harness/out/{ID}/scout/results`). Use older notes in `harness/out/scout/NOTES.md` only if they fit this revision, and add reusable facts there.

Write `harness/out/{ID}/scout.md`:
- "Verdicts": each clause works, works in part or is missing, with the evidence.
- "Traps for the test": the workflow or parameter row to extend, and the pitfalls.
- "Traps for the build": the constraints that the build agent could miss.
- "Locked tests": the file, the line and the reason for each affected test.
- "Probe script": its path.

Change no tracked file, run no Git command and start no agents.

{OPEN_POINTS}

Feedback: {FEEDBACK}
