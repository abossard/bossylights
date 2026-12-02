# Skills for the crew's repeated steps

Planner, 2026-12-01, on the lead's request (owner, 1 Dec). Drafts: `research/planning/skills/<name>/SKILL.md`. Nothing is installed: the lead decides, then they go where #412 puts skills (`.agents/skills` and `.claude/skills`).

```mermaid
flowchart LR
  ST["start-ticket"] --> PL["ticket-plan"] --> BU["build"] --> FC["fixture-check<br/>(lane A)"] --> RG["regen"] --> LA["land-ticket"] --> HO["hand-over"]
  VB["verify-branch<br/>(verifier)"] -.-> LA
  LC["lane-check<br/>(lead, planner)"] -.-> ST
  OI["owner-issue<br/>(anyone who writes<br/>to the owner)"]
```

## The nine drafts

"How often" counts the 15 open tickets of the review. With their slices they make about 25 landings. The savings are estimates from what I saw today, not measurements.

| Skill | What it does | Who | How often | What it saves | Seen today |
|---|---|---|---|---|---|
| `regen` | regenerates the four generated files after a merge or a wire or catalog change, and checks them | builder, verifier | every landing that touches the app messages or the catalog: about 15 of 25 | a hand-merge of a generated file, and a red CI run when one is stale | the whole `Command` type is one line of `ui/src/engine-api.ts`: two branches with a new command always clash there |
| `start-ticket` | card, lane row, design, worktree, and a check of the issue's `file:line` | builder | once per ticket: 15 | a start on the wrong base, a clash with another lane, work on a claim that is no longer true | 4 of the review's tickets (#393, #395, #396, #406) cite lines that have moved. #368, #395 and #403 each ask for something that is already so |
| `ticket-plan` | the seven parts of a plan in order, the checks before sending, and how to check one | builder, verifier, planner | once per ticket that changes behaviour: about 12 | one review round per ticket | #394 needed two rounds for five gaps. The first #399 plan named no files |
| `land-ticket` | merge, test, verify, independent check, land, issue, mail, with the commands and the four usual failures | builder | every landing: about 25 | a land from the wrong folder, a wait for CI, a heavy run without `nice`, a missing field in the mail | the steps are spread over `dev-codex.md`, `orchestration.md` and `owner-rules.md` |
| `hand-over` | the seven sections, then push, release the card, mail | builder, lead, planner | every ticket and every session that reaches 30% context: about 30 | the next agent's re-reading. A hand-over that names a commit nobody has | `STATUS-dev.md` packs a whole ticket into one table cell |
| `fixture-check` | reads the QLC+ corpus and the owner's five fixtures before and after a change, as one diff | lane A builder, verifier | every lane A ticket and its verification: about 8 | a hand-made count each time, and a refused mode of the owner's rig found only after landing | #394 counted "182 of 352 dimmers in 114 modes" by hand |
| `owner-issue` | the form of an issue or report for the owner, the words, a choice as a table, the checks before posting | lead, verifier, planner | every issue and verdict: several a day | a rewrite, and wrong line numbers in an issue | the review issues are English for engineers: "9 FRs x 7 DPs coupled" |
| `lane-check` | lists the files that two open branches both change, against the lane map | lead, planner | after every landing: about 25 | a merge conflict found by the second builder at land time | it found today that the paused #354 changes the same functions as #395 |
| `verify-branch` | clean copy, tests, three planted breaks, bytes, screenshots, a verdict with evidence | verifier (Gemini, Copilot: they have no `checker` subagent) | every landing: about 25 | a "verified" without a planted break. A second hunt | the verifier's brief is 17 lines, the rules it needs are in three files |

## How they use the bossycode skills

| Bossycode skill | Used by | For |
|---|---|---|
| `stop-slop` | `owner-issue`, `hand-over` | every text that a person reads |
| `ousterhout-review` | `ticket-plan` | a plan with a new module or a moved seam |
| `simplicity-review` | `ticket-plan` | a plan with new shared state, or an effect inside a calculation |
| `axiomatic-review` | none of the nine | the next clash between two rules, as in #406 |

None of the nine repeats one of them.

## Not drafted, and why

| Idea | Why not yet |
|---|---|
| `rig-check`: play a look on the garage rig and compare the DMX with rig-viz | I did not read `research/rig-viz/verify` and `VERIFY.md`. Draft it from those, with `viz-codex` |
| `apc-check`: replay the owner's APC recording against the controller code | there is no controller code before #404 slice 2. The recording is `research/386-apc-midi/ref/apc/controls.jsonl` |
| `owner-decision`: put a choice on the decisions page | the lead owns that page and its data. The form of a choice is in `owner-issue` |

## Better as a script than as a skill

| Step | Why |
|---|---|
| `regen` | four fixed commands. One `npm run regen` would do it, and `verify` could say "run regen" when a generated file is stale. The skill then shrinks to "when". A small ticket for lane B |
| `lane-check` | the commands are fixed too. A `scripts/agents/lane-check` beside `board-sync` could print the table |
| `fixture-check` | the before and after diff could be one example in `crates/fixture-library`, with the two folders as arguments |

## What I would install first

| Order | Skill | Why first |
|---|---|---|
| 1 | `regen` | three lanes hit it this week |
| 2 | `ticket-plan` | every big ticket ahead needs a plan: #396, #397, #404 |
| 3 | `fixture-check` | lane A has #393 and #395 next |
| 4 | the rest | they put existing rules in one place |
