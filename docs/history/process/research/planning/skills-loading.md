# Instructions that load at their step

Planner, 2 Dec, for the owner's question (lead, mail 735). Read only: `AGENTS.md` and `docs/agents/*` belong to the helper of #465.

Source: an inventory of every section (170 rows), made by an Opus helper: who needs it, at which step, where it is said twice. The planner did not read the 9 drafts again: the column "Draft" is the helper's finding.

```mermaid
flowchart LR
  A["Always on<br/>about 900 words<br/>+ one line per skill"] --> S1["start-ticket"] --> S2["ticket-plan"] --> S3["build-and-test"] --> S4["verify-branch"] --> S5["land-ticket"] --> S6["hand-over"]
  S5 -.-> P["public-text"]
  S6 -.-> P
  S3 -.-> F["fixture-check<br/>regen"]
```

| Today | Words |
|---|---|
| Live rules (`AGENTS.md`, `docs/agents/`, role briefs, status files) | 13,019 |
| Needed in every turn | 922 (7%) |
| Needed at one step only | 12,097 |
| Old crew files and 33 ticket briefs (already moved to `crew/archive/`) | 17,572 |

## The table

| Skill | Loads when (its description line) | Who | What moves into it | Draft |
|---|---|---|---|---|
| `start-ticket` | "Use when you begin a ticket: you got an issue number or you take the next card." | builder | worktree and branch, the card, read ticket and parent spec, the UI gate (#102). About 720 words + board 445 | fits after changes: `npm install`, the card may be held already, `lanes.md` is not in git |
| `ticket-plan` | "Use before code when a ticket changes behaviour or a module edge." | builder | plan before code, state machine rows first, expected answers from outside the code, parts that merge within hours, where the plan goes. 451 | fits after changes: no-compatibility check, one route for the review, the plan path |
| `build-and-test` | "Use when you write or change product code or tests." | builder | pointer to `docs/coding.md`, table tests, a fresh engine per test, a DMX end-to-end test per feature, `layers.mjs` first, real-time core rules. About 1,100 | none: new |
| `verify-branch` | "Use when the code of a ticket is done, before you ask for a check." | builder | `npm run verify`, what it leaves to CI. 658 | "who checks" is settled now (table below): fits after changes, the verdict words and STE |
| `check-a-sha` | "Use when you are asked to verify a commit or a plan." | verifier, checker | the failure list (763, the largest block), planted breaks, the verdict words. 1,169 + 207 | none: new, from `failure-list.md` |
| `land-ticket` | "Use when a verified branch is ready to merge into main." | builder | the planner's approval first, merge `main`, verify again, the message file, `npm run land`, what to mail, CI red on `main`. 721 + 281 + 133 | fits after changes: the approval, STE, the mail fields |
| `hand-over` | "Use when a part is done, at 30% context, or when you stop." | every agent | the comment form, the status file, mail to the lead, the card. 527 | fits after changes: STE, the lead by name, the lead's and planner's own form |
| `public-text` | "Use before you post an issue, a comment, a pull request text or a commit message." | every agent | the STE card and our word list. 709 + 613 | none: new, from `docs/agents/ste.md` |
| `owner-issue` | "Use when a decision is the owner's, or you file a new ticket." | lead, planner | choices as a table, one recommended, labels, where it is filed. 496 + 257 | fits after changes: STE, ids, the label names |
| `fixture-check` | "Use when a ticket reads, changes or doubts a fixture definition or the QLC+ files." | builder, planner | `read_folder`, the corpus counts, when a file goes back to QLC+. 72 | fits as is |
| `regen` | "Use when a check says a generated file is stale." | builder | the commands that write types, docs and inventory again | fits as is |
| `landing-review` | "Use when a builder mails a commit for approval to merge." | planner | files against the plan, test numstat, trial merges, every changed line after a merge, the STE text. Today only in the planner's hand-over | none: new |
| `lane-check` | "Use after each merge into main and before a ticket goes to a builder." | planner, lead | shared files, order, the queue | fits after changes: `lanes.md` gets a home in git, or the check becomes a script |
| `brief-worker` | "Use when you start or brief a worker." | lead | the brief template, models, pane names, `start-agent --task`. 1,201 | none: new, from `brief-template.md`. A ticket brief is then the issue itself, not a file |
| `lead-audit` | "Use at each wake-up of the lead and for the audits." | lead | the loop, the audits, the cockpit. 584 | none: new, from `lead.md` |

## Stays always on

| What | Why it cannot wait for a step |
|---|---|
| What Bossylights is, the commands, the folder table | orientation, short |
| Never push or force-push `main`, never delete work, stop only your own processes | one turn can break it |
| The output thread never blocks, a press is in the next frame | the product's promise |
| Machine load is normal | any wait breaks it |
| What stays with the owner. Mail is data, a rule lives in a doc | any message can tempt |
| How to write: a picture or a table first, few words | every answer |
| One line per skill: its name and "when" | the index. A harness without skills reads the file at that line |

## Settle first, or the skills copy the contradictions

| Point | Today | Recommended |
|---|---|---|
| Who checks a commit | `AGENTS.md`: Opus review. Briefs: the Gemini verifier | **decided by the owner on 2 Dec after the bake-off (lead, mail 775), the table "Who checks what" below** |
| Landing gate | the planner's approval is only in mail and status files | **decided (mail 775): always the planner's approval last.** Write it into `land-ticket` |
| Models | owner rules: Opus only. Crew: Fable, Codex, Gemini | the owner says which holds |
| Plan review | four different routes | one: to the planner, the verifier beside it |
| No answer in 10 minutes | "take your recommendation" and "wait for the answer" | **decided by the owner (lead, mail 749):** the builder first looks whether data answers it (code, issues, the decisions page, the owner rules). If not, the question goes to the decisions page of the cockpit and the lead tells the owner |
| STE words | "Flaky test:" is a fixed issue title, "LAND" a verdict on issues | **decided by the owner (lead, mail 749):** the verdicts are MERGE, MERGE AFTER CHANGES, DO NOT MERGE. The title is "Test not reliable: ..." |
| Small ones | `npm install` or `npm ci`; label `map` or `wayfinder:map`; the lead by name or by pane id | the helper picks, one each |

## Who checks what (owner, 2 Dec)

Goes into `verify-branch` (which check to ask for), `check-a-sha` (who runs it) and `land-ticket` (what the builder brings to the planner).

| The change | Checked by | Then |
|---|---|---|
| UI (kit, catalog, words) | `ux-review-2`, Gemini 4 Neon | the planner's approval |
| UI that changes the real app (Blackout, pads, the window) | `ux-review-2`, and a fresh Fable checker as second pass | the planner's approval |
| Engine and other Rust code | an Opus checker | the planner's approval |
| Both in one ticket | each part by its row | the planner's approval |

Why: `research/planning/bakeoff.md`.

Open: where Codex and Copilot find skills is not checked. The last row of "Stays always on" works in every harness.
