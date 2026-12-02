# Bake-off: which UX reviewer finds the real defects

Planner, 2 Dec. The owner asks (lead, mail 749): which is the better UX reviewer?

```mermaid
flowchart LR
  C["3 to 4 UI commits<br/>with defects found later"] --> B["one brief,<br/>the sha before the fix"]
  B --> R1["Opus 5.5 checker"]
  B --> R2["Fable agent"]
  B --> R3["ux-review-2<br/>Gemini 4 Neon"]
  R1 --> S["score against<br/>the ground truth"]
  R2 --> S
  R3 --> S
  S --> T["one table,<br/>one pick"]
```

| Rule | How |
|---|---|
| Blind | each reviewer gets only the brief. It does not see the others, the issues, or any commit after the sha |
| Ground truth | defects written down later in issue or pull request comments, not by the planner |
| One review at a time | the machine stays light. A real verify for the landing queue goes first |
| Score | real defects found, missed, false alarms, minutes |
| Bias | a case whose ground truth one of the three wrote is marked, or left out. The audit #426 was written by `ux-catalog`, Copilot with Gemini 4 Neon (lead, mail 751): its cases are marked Gemini-biased |

## State

| Step | State |
|---|---|
| 1. Cases with ground truth | done: 6 candidates in `bakeoff-cases.md` (session scratchpad), 3 picked, 1 marked case in reserve |
| 2. Brief | written, below |
| 3. The copy to review | `bakeoff-9f75f2a` in the session scratchpad: the tree of the sha, no git history, no `research/`, no `docs/design/catalog-reviews.json` (the owner's ratings). Packages installed once, so no reviewer pays for the install |
| 4. Reviews | running, one at a time. Order per case: Opus checker (`A-r1.md`), Fable checker (`A-r2.md`), `ux-review-2` (`A-r3.md`); the same for E and D. Reports in `bakeoff-reports/` of the session scratchpad. Both checkers are the agent type `checker`, at high effort, only the model differs. **All 9 reviews done.** |
| 5. Scoring | done: one fresh Opus judge per case, one at a time (A, then E, then D). It gets the ground truth of its case and the three reports as X, Y, Z in a random order per case (the names are in `.map/mapping.tsv`, which the judge is told not to open). Each item is: match, extra-real, false alarm, cannot tell. The planner checks a sample of its matches. Scores: `bakeoff-judge/scores-<case>.md` |
| 6. Table and pick | done, below. Mailed to the lead |

## Cases

All three at `9f75f2a` (19 Nov). The defects were found later by Codex (issues #188, #189), confirmed by three Opus verifiers, some by the owner. None was found by Gemini or Fable. Bias to know: Opus confirmed every row and found 2 of them.

| Case | Scope given to the reviewer | Defects in the ground truth |
|---|---|---|
| A | every catalog page whose address starts with `#/top.` (about 20) | 12 |
| E | every catalog page whose address starts with `#/console.` (30) | 8 (+1 by the owner) |
| D | every catalog page whose address starts with `#/patch.` (36) | 9 |
| B, in reserve, **Gemini-biased** | kit pages at `c9a6820` | 12, written by the Gemini audit #426 |

Not checked by the helper: no defect was reproduced in a browser. Each rests on a code check at the sha and on the verifiers' words "reproduced on 9f75f2a".

## The brief (the same words for all three; only the scope changes)

> You review one state of the UI of Bossylights for UX and UI defects. Bossylights is a lighting desk. The web UI is in `ui/` (SolidJS).
>
> A prepared copy of that state is in `<path>/bakeoff-9f75f2a`: no git history, packages installed. Scope: `<scope>`.
>
> 1. Read and run only inside that folder. Change no file in it. Do not open the repository, GitHub, or any other copy of the project.
> 2. The control catalog starts with `CATALOG_REVIEWS=off npx vite ui/src/catalog --port 5195 --strictPort` (run in that folder; pages are at `http://127.0.0.1:5195/#/<address>`). You may start it once. Stop it when you are done. Start nothing else.
> 3. Look for what a person sees or does wrong: layout, words, states, keyboard, screen reader, colour, feedback. The project's rules are `AGENTS.md` and `docs/` in that folder.
>
> Write your report to `<path>/bakeoff-reports/<file>`: a numbered list of defects, at most 12, the most serious first. For each: where (page address or `file:line`), what a person meets, why it is a defect (the rule, or the plain reason), and how sure you are (sure, likely, unsure). No fixes, no praise. Last line: the minutes you spent. Stop after 15 minutes.

## Blindness, as it was kept

| Point | |
|---|---|
| The ground truth | moved to `.truth/` in the scratchpad after the first review. The first reviewer's run names neither it nor the owner's rating file (counted in its transcript) |
| A reviewer's working files (page dumps, screenshots) | moved to `.done-work/` after each review, so the next one does not find them |
| One sentence more in the brief from the second review on | "Do not read any other file in the scratchpad outside the copy." A guard, no hint |
| Not equal | `ux-review-2` is a Copilot pane with its own tools and its own session memory. The two checkers start fresh |

## Results

Time and size of each review (measured, not the reviewer's own count):

| Case | Opus 5.5 checker | Fable 5.2 checker | `ux-review-2`, Gemini 4 Neon |
|---|---|---|---|
| A, top bar pages | 204 s, 25 tool calls | 406 s, 25 tool calls | 316 s |
| E, console pages | 368 s, 41 tool calls | 412 s, 35 tool calls | 235 s |
| D, patch pages | 213 s, 23 tool calls | 373 s, 33 tool calls | 188 s |

Every report lists the limit of 12 defects.

### The table

29 known defects in the three cases. Scored by a blind judge, the names opened after the last score.

| | `ux-review-2`, Gemini 4 Neon | Fable 5.2 checker | Opus 5.5 checker |
|---|---|---|---|
| Known defects found, of 29 | **17** | 14 | 14 |
| Case A, of 12 | 8 | 5 | 5 |
| Case E, of 8 | 4 | 2 | 2 |
| Case D, of 9 | 5 | 7 | 7 |
| Missed | 12 | 15 | 15 |
| Real defects outside the list | 18 | 21 | 18 |
| False alarms | **0** | 1 | 4 |
| Could not be decided | 1 | 3 | 2 |
| Minutes for the three reviews | **12.3** | 19.9 | 13.1 |
| The owner's own 7 ratings found | 0 | 0 | 0 |

| Two reviewers together | Known defects found, of 29 |
|---|---|
| Gemini and Fable | 22 |
| Gemini and Opus | 20 |
| all three | 22 |

### Pick

**`ux-review-2` (Gemini 4 Neon) stays the UX reviewer:** the most known defects, no false alarm, the shortest time. For a ticket that changes the real app (Blackout, pads) a fresh Fable checker as a second pass adds 5 known defects for 1 false alarm and about 7 minutes.

### What this does not show

| Limit | Why it matters |
|---|---|
| Small | 3 cases, one sha, 29 defects. The gap is 3 defects |
| The limit of 12 | each reviewer listed 12 and nearly all were real (35, 35 and 32 of 36). "Missed" is partly the limit, not the eye |
| Memory | `ux-review-2` is a pane that has verified this project for days. Two things only it found (an off control without `aria-disabled`, a 40 px target) are topics it reviewed today. The two checkers started cold |
| Two partial matches in case D | without them: Gemini 15 or 16, Fable 13, Opus 14 |
| The judge | an Opus model. The reports carried no names. The planner checked 14 of its matches against the texts: all hold |
| The ground truth | found by Codex, confirmed by Opus verifiers. No defect was reproduced in a browser for this test |
| Tools | `ux-review-2` uses its own tools. The two checkers are the same agent type and differ only in the model |
| Nobody found the owner's ratings | cramped text, a stable width, the lamp colours: no reviewer replaces the owner's eye there |

Files: `research/planning/bakeoff/` (the 9 reports, the 3 score sheets, the ground truth, the name mapping, the timings).
