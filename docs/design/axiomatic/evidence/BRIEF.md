# Phase 0 evidence brief

Repo: /Users/abossard/Desktop/projects/bossylights, branch `main` at d3472e86. Work in this checkout. Do not commit, do not push, do not switch branch, do not change files outside `docs/design/axiomatic/evidence/`.

Goal: raw evidence for each requirement of the issues #3 #4 #5 #6 #8, so the owner can confirm a design range. Raw means quotes and bytes, not summaries.

Inputs:
- The sort of the 33 items, with ids like `#3.R2`: `docs/design/axiomatic/items.json`. Use these ids.
- Issue bodies: `docs/design/axiomatic/evidence/issue-<n>.body.md`.
- The Theory Lab (independent JS reference model): `simulation/`, its rows in `simulation/TRACEABILITY.md`.
- The product: Rust engine `crates/` (engine-core/src/api.rs, wire, outputs, looks, show-file, rig), web UI `ui/`, e2e `e2e/`, design docs `docs/design/`.
- History: `gh issue list --state closed`, `gh issue view N --comments`, `gh pr view N --comments`, `gh api repos/abossard/bossylights/pulls/N/comments`. Closed bugs, gate findings and review comments (labels `bug`, `gate-finding`, `review:*`) are the source of each "Known user symptom". Archived process notes: `docs/history/`.

Rules:
- Quote exactly. Give each quote its link (issue, PR, comment URL) or `path:line`.
- When you find nothing, write "none found" and the searches you ran.
- Keep tool output small. Do not wrap `cargo test` in engine-slot. Machine load is normal.
- No em dashes. Short lines.

Output: one file per issue, `docs/design/axiomatic/evidence/<issue>-<topic>.md`, one section per item id, in this form:

```
## #5.R4 Turn off selected light output on request

### Symptoms: closed issues and review comments
- #NNN "exact quote" (URL)  -> which symptom of the issue body it backs

### Theory Lab
- TRACEABILITY row id(s), the row copied verbatim
- lab code and test: path:line

### Product today
- code path: path:line
- test that proves it: path:line, test name
- on the wire: the frame bytes for the scenario (from a test fixture, a test assertion, or a run you did), with the command you ran

### Facts for the range
- numbers that bound the range: limits in code, constants, measured times, spec limits
```
