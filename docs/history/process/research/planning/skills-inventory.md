# Agent instructions inventory (2 Dec 2026)

Sources: `origin/main` for AGENTS.md and docs/agents/*, `origin/wip/463` for ste.md and its two lines, `.claude/decisions/crew/` on disk for role briefs, `research/planning/skills*` for drafts. Word counts: `wc -w` / awk per section; split rows are estimates that add up to the section count.

Note: while this was read, another session moved `crew/t-*.md`, `copilot-*.md`, `ux-catalog-gemini.md`, `panes.md` to `crew/archive/` and copied the live role briefs to `crew/archive/briefs-2026-12-01/` (same bytes as read). The originals of the role briefs were still in `crew/`.

Buckets marked [added bucket] are not in your step list: role start, ask the owner, file tickets, inert.

## Table A: sections

| file | section | words | what it says | WHO | WHEN | same rule also in |
|---|---|---|---|---|---|---|
| AGENTS.md | intro (H1, 2 lines) | 33 | what Bossylights is; link to the cockpit | every | always (orientation) | orchestration.md intro (cockpit link) |
| AGENTS.md | Commands: install, up, dev, test, scorecard, mutants, test-reach, build, engine/ui | 133 | the npm commands to run, test, build | builder, verifier | mixed: build, write tests |  |
| AGENTS.md | Commands: verify + land rows | 58 | what `npm run verify` and `npm run land` do, one line each | builder | mixed: verify, land | orchestration.md "What npm run verify and npm run land do"; land-ticket draft |
| AGENTS.md | Folders table (general rows) | 154 | crate and folder map | builder, planner, verifier | mixed: start a ticket, build |  |
| AGENTS.md | Folders table: `fixture-library`, `rig` rows | 127 | what the two crates do, plus the `read_folder` and `frame_lateness` example commands | builder (lane A), verifier | mixed: fixture checks, real-time core | fixture-check draft (same `read_folder` command); STATUS-dev.md (corpus path) |
| AGENTS.md | Plan: map issue, requirements, map item to spec to `ready-for-agent` tickets | 56 | how work is mapped and becomes tickets | planner, lead | file tickets | CONTRADICTS issue-tracker.md "Wayfinding operations": map is "the GitHub issue labelled `map`" vs "a single issue labelled `wayfinder:map`" |
| AGENTS.md | Plan: gate for the real UI (#102) | 27 | no product UI ticket before its controls are approved in the storyboard catalog | builder, planner | product UI work | dev-codex-3.md, dev-ux.md (UI line); ux-catalog-gemini.md |
| AGENTS.md | Rules: read `docs/coding.md` | 35 | data/calculations/actions, one-way state, state machines, deep modules, errors as states | builder, verifier, planner | mixed: write a plan, build, review a sha | owner-rules.md intro; ux-review*.md (plan check against coding.md); orchestration.md step gate part 1 |
| AGENTS.md | Rules: `scripts/layers.mjs` first | 18 | a new crate or ui file goes into layers.mjs first | builder | add a crate or module edge | ticket-plan draft part 5; planner-fable.md job 2 |
| AGENTS.md | Rules: one engine, one API; engine outlives the window | 32 | architecture invariants | builder, planner | mixed: write a plan, build |  |
| AGENTS.md | Rules: output thread never blocks; press in the very next frame | 36 | real-time invariants | every | always (your example; in practice real-time core work) | failure-list.md rows 5, 7; planner-fable.md job 4; ticket-plan draft checks; owner-rules.md "product sleeps by default" |
| AGENTS.md | Rules: first engine slice doc | 5 | pointer to `docs/history/engine-slice-1.md` | builder | real-time core work |  |
| AGENTS.md | Rules: every feature has an e2e test on DMX output | 11 | e2e DMX test per feature | builder | write tests | orchestration.md step 4; dev-codex.md step 3; ticket-plan part 6; STATUS-dev-ux.md |
| AGENTS.md | Rules: one engine slot | 46 | every test engine waits for the machine's one slot; app suites run through `engine-slot` | builder, verifier | write tests | failure-list.md row 19; owner-rules.md "Test engines stay as real"; dev-codex.md "Pitfall: the engine slot"; STATUS-dev-3.md note |
| AGENTS.md | Rules: Apache-2.0 only | 22 | no GPL/AGPL code or dependencies | builder | build (adding a dependency) | failure-list.md row 16 |
| AGENTS.md | Rules: plain words in the default view, desk words | 22 | UI vocabulary | builder, writers | mixed: product UI work, write public text | owner-rules.md plain words; owner-issue draft "Words"; ste.md technical names; dev-codex-3/dev-ux "cell, not head" |
| AGENTS.md | Rules: who-wins in one place | 31 | only the Mixer decides between two values | builder | build | failure-list.md row 6; ticket-plan draft checks |
| AGENTS.md | Rules: the engine is a channel manager, fixtures are data | 58 | channels, compound types, 16-bit pairs, no fixture shape assumed | builder | build | failure-list.md rows 2, 4; fixture-check and ticket-plan drafts ("never a rule for one model") |
| AGENTS.md | Rules: outputs are protocol adapters | 25 | DMX USB, Art-Net, sACN, DDP over one channel space | builder | build |  |
| AGENTS.md | Rules: every control from fixture metadata | 33 | colour picker, X/Y pad, named ranges, faders | builder | product UI work |  |
| AGENTS.md | Rules: nothing mocked or demo reachable | 25 | app grows by complete pieces on the real engine | builder, verifier | mixed: build, product UI work | failure-list.md row 10; owner-rules.md "example rig ... no demo mode" |
| AGENTS.md | Rules: no Test output; haze/strobe/sound/macro never move | 26 | Identify only | builder, verifier | build | failure-list.md row 1 |
| AGENTS.md | Rules: machine load is normal (+ section heading) | 16 | never hold work because of load | every | always | owner-rules.md "The machine" row 1 (longer); brief-template.md "Load"; failure-list.md intro and row 15; land-ticket and verify-branch drafts; most t-*.md briefs |
| AGENTS.md | How to write: visual first, few words | 149 | ADHD owner: picture or table first, mermaid, choices as tables, no walls of bullets, no em dashes | every | always | orchestration.md "Writing for the owner"; owner-issue draft; ste.md intro; planner-fable.md and ux-review*.md rules; ~/.claude/CLAUDE.md (em dashes, mermaid) |
| AGENTS.md (wip/463) | How to write: STE line | 25 | public text in Simplified Technical English, card `docs/agents/ste.md` | every | write public text | owner-rules.md (wip/463 row); STATUS-dev-3.md "Rule (lead 12-02)"; ste.md |
| AGENTS.md | Workflow: one ticket, one branch (worktree command) + table header | 30 | `wip/<ticket>` in its own worktree | builder, lead | start a ticket | orchestration.md step 2 and "Work isolation"; lead.md "Start a worker"; start-ticket draft; dev-codex.md step 1 |
| AGENTS.md | Workflow: push the branch, never `main`; no direct push, never force-push | 22 | main is protected | every | always | owner-rules.md "Never push main"; orchestration.md "Work isolation"; dev-codex.md rules; ~/.claude/CLAUDE.md |
| AGENTS.md | Workflow: lands as one commit | 56 | verify, Opus review, `npm run land`, main moved: merge, verify again | builder | land | orchestration.md step 7 + verify/land table; land-ticket draft; dev-codex.md step 6. Missing the planner's go (STATUS-dev-2/-3, dev-ux.md). CONTRADICTS dev-codex.md: "Opus review" vs "nothing lands without [Gemini] ux-review's verified" |
| AGENTS.md | Workflow: `main` red: issue, fix forward or revert | 35 | CI red on main procedure | lead, builder | CI red on main | orchestration.md "Trunk-based" + GitHub table; lead.md loop |
| AGENTS.md | Workflow: plan before code (Opus explain-back) | 34 | behaviour/module-edge tickets start with an explain-back against theory.md | builder | write a plan | orchestration.md step 3 (adds: real-time core goes to the planner); ticket-plan draft. CONTRADICTS dev-codex.md step 2 (plan goes to Gemini `ux-review`) and dev-ux.md / STATUS-dev-ux.md (planner + ux-review-2 for every plan) |
| AGENTS.md | Workflow: state machines first; expected answers from outside the code | 34 | tables before code, outside sources for expected values | builder | mixed: write a plan, write tests | ticket-plan parts 2-3; failure-list.md rows 11, 17; orchestration.md step 4 |
| AGENTS.md | Workflow: end of a slice | 24 | hand-over comment, tuios mail to the lead, stop | builder | hand over | orchestration.md step 9 and "Mail"; "Learned the hard way" (chat answer); hand-over draft |
| AGENTS.md | Workflow: no invalid project state | 29 | refuse, never allow and flag | builder, verifier | build | failure-list.md row 9; orchestration.md "Learned"; owner-rules.md shared-address exception (an exception, not a contradiction) |
| AGENTS.md | Agent skills: How the work is run (pointer table) | 88 | where the crew docs are | every | always (index) | orchestration.md intro "Where" table |
| AGENTS.md | Design and writing skills: install + `stop-slop` | 41 | skills folder, update command; stop-slop before every text | every | write public text | owner-issue and hand-over drafts; planner-fable.md, ux-review*.md ("stop-slop") |
| AGENTS.md | Design and writing skills: review + axiomatic rows | 47 | simplicity/ousterhout for plan review; axiomatic-* for module edges | builder, planner | mixed: review a plan, add a module edge | ticket-plan draft (ousterhout/simplicity) |
| AGENTS.md | Issue tracker / Triage labels / Domain docs pointers | 29 | pointers | every | always (index) |  |
| docs/agents/orchestration.md | intro: crew, flow, where things live | 196 | crew in tuios, mermaid of the loop, cockpit, decisions page, #147, `crew/` | every | role start | lead.md "Where state lives"; AGENTS.md pointer table. CONTRADICTS planner-fable.md: planner "in `session-3`" vs "pane `planner`, session `bossy-crew`" |
| docs/agents/orchestration.md | Who: role table | 149 | roles, models, efforts, does/never | lead, planner | start or brief a worker | owner-rules.md "Every role runs Opus"; lead.md "Start a worker". CONTRADICTS today's crew: planner-fable.md "Fable 5.2", dev-codex*.md "Codex, GPT 6.2 Astra", ux-review*.md "Gemini 4 Neon" verifiers; also "Planner ... Never: the routine loop" vs dev-ux.md "Planner calls the landing order; mail it ... every landing" |
| docs/agents/orchestration.md | Who: always pass the model | 18 | `--model claude-opus-5-5 --effort high` | lead | start or brief a worker | owner-rules.md row 3; lead.md "Start a worker" |
| docs/agents/orchestration.md | Who: keep the pane name | 22 | never rename a pane or session | every | always | lead.md start prompt; brief-template.md "Pane"; t-*.md briefs |
| docs/agents/orchestration.md | Who: rules change only by the owner or the planner | 25 | third repeat becomes a rule | every | always | owner-rules.md intro; "Where a rule lives" |
| docs/agents/orchestration.md | The lead's loop (short) | 190 | pick, pre-check, brief, start, audit, cockpit, gate | lead | mixed: start or brief a worker, audit | lead.md (the long version of the same loop) |
| docs/agents/orchestration.md | Worker steps 1-2: read, set up | 56 | read issue/brief/AGENTS/coding.md only; own worktree, `npm install` | builder | start a ticket | AGENTS.md Workflow; start-ticket draft. CONTRADICTS dev-codex.md step 1 and start-ticket draft: `npm ci` vs `npm install` |
| docs/agents/orchestration.md | Worker step 3: plan | 59 | `crew/plans/<ticket>.md`, slice table first; real-time core: planner; others: Opus explain-back | builder | write a plan | AGENTS.md "Plan before code"; ticket-plan draft; brief-template.md "Kind". CONTRADICTS dev-codex.md step 2: plan in the worktree `plans/<N>.md`, checked by Gemini `ux-review`, real-time core "the lead reviews those when present" vs "mail the planner, wait" |
| docs/agents/orchestration.md | Worker step 4: build | 47 | red tests first, e2e DMX, one table test per state table | builder | write tests | AGENTS.md e2e rule; ticket-plan parts 2, 7; failure-list.md row 17 |
| docs/agents/orchestration.md | Worker step 5: check | 64 | row list, tests green, push, `npm run verify`, one Opus `checker` pass, report file | builder | verify | land-ticket steps 2-5; verify-branch draft. CONTRADICTS dev-codex.md steps 4-5: full `npm test` and Gemini `ux-review` instead of the `checker` subagent |
| docs/agents/orchestration.md | Worker step 6: fix rounds | 57 | only evidence opens a round, hunt once, at most two rounds, third same finding: stop | builder | verify | failure-list.md "So that rounds end"; dev-codex.md step 5; verify-branch "Hunt once"; lead.md "third finding" |
| docs/agents/orchestration.md | Worker step 7: land | 89 | from the main checkout, `npm run land`, missed mutants, next/last slice worktree | builder | land | AGENTS.md "Lands as one commit"; land-ticket draft; dev-codex.md step 6. CONTRADICTS STATUS-dev-3.md "Rule (planner 12-02): land only after the planner says go" (not in any docs/agents file) |
| docs/agents/orchestration.md | Worker step 8: issue | 36 | comment per slice; last: boxes, evidence table, close | builder | after a landing | land-ticket step 8; dev-codex.md step 7 |
| docs/agents/orchestration.md | Worker step 9: report | 40 | mail the lead, set done, stop, do not wait for the merge | builder | after a landing | "Mail"; land-ticket step 9. CONTRADICTS STATUS-dev-ux.md "poll the PR, mail planner PR number and merged" and dev-ux.md (mail the planner, not the lead) |
| docs/agents/orchestration.md | Stop early: 30% context | 33 | push, hand-over comment, release card, mail, stop | builder | hand over | owner-rules.md row 6; lead.md; hand-over draft; ~/.claude/CLAUDE.md |
| docs/agents/orchestration.md | Stop early: product question / rule seems wrong | 45 | mail the lead, go on with boxes that do not depend on it | builder | always | lead.md "a question". CONTRADICTS dev-codex.md / ux-review*.md / planner-fable.md / ticket-plan draft: "No answer in 10 minutes: take your recommendation, go on" vs "Learned": "a worker that asks waits for the answer on that box" |
| docs/agents/orchestration.md | What `npm run verify` and `npm run land` do | 172 | verify reach rules, recorded tree; land refuses unrecorded trees, opens PR, auto-merge | builder | mixed: verify, land | AGENTS.md Commands; land-ticket "When it goes wrong" |
| docs/agents/orchestration.md | What GitHub does: required checks, merge, newer push | 141 | CI + mutants-of-a-diff, squash on green, older runs stop | builder, lead | land | land-ticket "Mutants of a diff is red" |
| docs/agents/orchestration.md | What GitHub does: red on main | 25 | issue, fix forward or revert | lead, builder | CI red on main | AGENTS.md Workflow; "Trunk-based"; lead.md loop (3x) |
| docs/agents/orchestration.md | Mail | 90 | send-agent-message examples, required fields of a slice mail | builder, lead | board and mail | AGENTS.md "End of a slice"; land-ticket step 9 (fewer fields: no `explained`, `report`); hand-over draft step 3. Briefs address the lead by id `d0171f9a`, this file by pane name `lead` |
| docs/agents/orchestration.md | Work isolation | 167 | modules owned, new file over shared edit, hotspots, plan slices along seams, one branch | lead, planner, builder | start or brief a worker | brief-template.md "Owns"; planner-fable.md lanes and job 1; lane-check draft; dev-codex-2/-3, dev-ux "stay in your lane"; AGENTS.md one ticket one branch |
| docs/agents/orchestration.md | Standing rules: stays with the owner | 64 | product decisions, ready-for-human, destructive/outward, hardware | every | always | owner-rules.md "Talking and tools"; ~/.claude/CLAUDE.md "never escalate scope" |
| docs/agents/orchestration.md | Trunk-based: slices, dark, the plan cuts the slices (+ mermaid) | 140 | a slice is one PR, lands within hours, dark until switched on | builder, planner | write a plan | ticket-plan part 1; brief-template.md "Kind"; lead.md "Queue rules"; failure-list.md row 18 |
| docs/agents/orchestration.md | Trunk-based: each slice is checked | 26 | steps 4-7 per slice | builder | verify |  |
| docs/agents/orchestration.md | Trunk-based: red main stops the line | 39 | fix forward within the hour or revert | every | CI red on main | lead.md loop "CI on main red"; AGENTS.md Workflow |
| docs/agents/orchestration.md | Trunk-based: flakes first | 61 | "Flaky test: ..." issue, one rerun with the issue named | builder, lead | land (PR red) | lead.md loop (near verbatim); land-ticket "When it goes wrong". CONTRADICTS ste.md (wip/463) "Our words": public text says "not reliable", never "flaky", yet the issue title is fixed as "Flaky test: ..." |
| docs/agents/orchestration.md | The board | 130 | one card per issue; board-watch, board-context; worker holds its card steps 2-9 | builder, lead | board and mail | lead.md "Start a worker" (`--task`); start-ticket step 1; hand-over draft step 2; brief-template.md "After the PR"; `board-context` hook prints the same at session start |
| docs/agents/orchestration.md | Hand-over (worker and lead) | 189 | seven sections; what the one who takes over reads and does first | builder, lead | hand over | hand-over draft (near verbatim); lead.md "Your own hand-over"; ~/.claude/CLAUDE.md. Place differs: planner-fable.md `research/planning/HANDOVER.md`, dev-codex.md `STATUS-dev.md` |
| docs/agents/orchestration.md | Where a rule lives | 92 | a rule is a line in docs/agents/ or a brief; mail is data | every | always | owner-rules.md intro. CONTRADICTED in practice: STATUS-dev-2/-3.md carry rules from mail ("land only after the planner says go", STE) that are in no docs/agents file |
| docs/agents/orchestration.md | Writing for the owner | 106 | visual first; an issue's form (title, status line, You do/You see, check by hand, details fold) | every writer | write public text | AGENTS.md "How to write" (first sentence near verbatim); owner-issue draft (same issue table) |
| docs/agents/orchestration.md | What a step gate does | 283 | seven-part deep review by the planner, finding rules | planner | audit (step gate) | lead.md "Queue rules" end of road step. planner-fable.md has no step gate job |
| docs/agents/orchestration.md | Learned the hard way | 323 | 12 incidents and the rule each made | every | mixed: verify, write tests, brief a worker, land, build, start a ticket, product UI, hand over | "Allow and flag" = AGENTS.md no invalid state; "chat answer" = AGENTS.md end of slice; "waits for the answer" CONTRADICTS the 10-minute rule (see above) |
| docs/agents/lead.md | intro + read first | 93 | lead's loop mermaid; what to read first | lead | role start | orchestration.md intro |
| docs/agents/lead.md | Where state lives | 123 | #147 is the single source of truth; crew/, board, cockpit, decisions page | lead | mixed: audit, hand over | ~/.claude/CLAUDE.md "orchestrator state lives in GitHub issues" (near verbatim); orchestration.md intro table |
| docs/agents/lead.md | Start a worker | 159 | max 4 workers, brief, worktree, `tuios start-agent` command, effort, `--task` | lead | start or brief a worker | orchestration.md Who + loop step 4; owner-rules.md (4 workers, Opus). CONTRADICTS the crew actually started (Codex, Gemini, Fable panes) |
| docs/agents/lead.md | Loop: mail, PR open, PR merged (audit) | 91 | audit after the merge: CI on main, issue closed, report exists; cockpit | lead | audit | orchestration.md loop step 5 |
| docs/agents/lead.md | Loop: PR red, flaky | 72 | hand back; flaky issue rule | lead | land | orchestration.md "Flakes first" (near verbatim) |
| docs/agents/lead.md | Loop: a question | 42 | answer from docs; product choice to the decisions page | lead | ask the owner | orchestration.md "Stop early" |
| docs/agents/lead.md | Loop: a plan for review | 18 | real-time core to the planner, others one Opus explain-back | lead | review a plan | orchestration.md step 3. CONTRADICTS dev-ux.md / STATUS-dev-ux.md (planner reviews every lane D plan) and dev-codex.md (ux-review reviews plans) |
| docs/agents/lead.md | Loop: third finding | 18 | mail the planner, no round 3 | lead | verify | orchestration.md step 6 |
| docs/agents/lead.md | Loop: hand-over at 30% | 28 | check sections, start a fresh worker | lead | hand over |  |
| docs/agents/lead.md | Loop: CI on main red | 34 | stop the line | lead | CI red on main | orchestration.md, AGENTS.md (3rd copy) |
| docs/agents/lead.md | Loop: blocked pane; background watch | 79 | list-agents, capture-pane; one watch per turn, not more often than 50 min | lead | board and mail | ~/.claude/CLAUDE.md "wake every 50 min at most" |
| docs/agents/lead.md | Queue rules | 97 | slice table in every brief; RT plans to planner; road step done; ready to try | lead | mixed: start or brief a worker, audit | orchestration.md "Trunk-based" + step gate |
| docs/agents/lead.md | Cockpit | 149 | ArtifactData rows `content/work`, `road`, `meta`, `decisions`; recipe | lead | after a landing | AGENTS.md cockpit link |
| docs/agents/lead.md | Decisions page and nudges | 155 | ask via ArtifactData `questions`, batch daily, nudge with `tuios ask-human` | lead | ask the owner | orchestration.md "Stays with the owner"; owner-issue "A choice for the owner"; AGENTS.md "choices as a table" |
| docs/agents/lead.md | Your own hand-over | 122 | comment on #147, rename to lead-old, start next lead, mail planner | lead | hand over | orchestration.md "Hand-over"; ~/.claude/CLAUDE.md |
| docs/agents/owner-rules.md | intro | 37 | AGENTS.md and coding.md first; only the owner or planner change a rule | every | always | orchestration.md "Who" rules row |
| docs/agents/owner-rules.md | Claude writes all code, no TODO(human) | 57 | design choice inside code: make it and name it, or ask | builder | build |  |
| docs/agents/owner-rules.md | Every check comes from Opus; no Codex or Copilot | 32 | checker subagent only | builder, verifier | verify | CONTRADICTS dev-codex*.md (Codex builders), ux-review*.md (Gemini verifiers), skills.md ("verify-branch ... verifier (Gemini, Copilot)") |
| docs/agents/owner-rules.md | Every role runs Opus 5.5, no Fable; pass --model | 32 | planner xhigh, lead high, worker high/xhigh | lead | start or brief a worker | orchestration.md Who; lead.md. CONTRADICTS planner-fable.md ("Fable 5.2, xhigh"), dev-codex*.md (GPT 6.2 Astra); ~/.claude/CLAUDE.md allows Fable for planning |
| docs/agents/owner-rules.md | At most 4 workers | 16 |  | lead | start or brief a worker | lead.md "Start a worker" |
| docs/agents/owner-rules.md | Hand over at 30% | 20 |  | every | hand over | orchestration.md, lead.md, ~/.claude/CLAUDE.md |
| docs/agents/owner-rules.md | No backward compatibility | 41 | no old shows, file versions or migration | builder, planner | mixed: write a plan, build | STATUS-dev-3.md "Owner rule: no compatibility path, migration or version gate" (adds: no API version gate; not in owner-rules) |
| docs/agents/owner-rules.md | Simplest behaviour: pressed is pressed | 38 |  | builder | build |  |
| docs/agents/owner-rules.md | Shared addresses allowed, shown as a clash | 27 | exception to no invalid state | builder | build | AGENTS.md no invalid state (exception) |
| docs/agents/owner-rules.md | Size: 1,024 universes, 16 outputs | 12 |  | builder | build | failure-list.md row 8 |
| docs/agents/owner-rules.md | Delay: no fixed ms limit | 52 | engine reports delay accurately | builder | write tests | orchestration.md "Learned" (no test asserts a time under 1 s) |
| docs/agents/owner-rules.md | Product sleeps by default | 33 | spin only where measured delay needs it | builder | real-time core work | failure-list.md row 19 |
| docs/agents/owner-rules.md | Example rig = owner's real lights, no demo mode | 30 |  | builder | product UI work | AGENTS.md nothing mocked |
| docs/agents/owner-rules.md | Machine load is normal (+ heading) | 53 | never wait, retry or raise a limit for load | every | always | AGENTS.md last rule; brief-template.md; failure-list.md |
| docs/agents/owner-rules.md | No artificial load | 62 | no yes/CPU burners/stress tools, also not in a checker copy | builder, verifier | mixed: verify, write tests | failure-list.md intro; verify-branch last line; t-*.md "Load" |
| docs/agents/owner-rules.md | Heavy run: `nice -n 15 env CARGO_BUILD_JOBS=4` | 58 | one heavy run per worker at a time; goes when scripts do it (#313, not done on main) | builder, verifier | mixed: verify, land | land-ticket steps 2, 4; verify-branch step 3. Not in orchestration.md steps |
| docs/agents/owner-rules.md | Test engines stay as real as the product | 39 | no load gates or CPU assertions | builder | write tests | AGENTS.md engine slot |
| docs/agents/owner-rules.md | Stop only your own processes, no pkill | 37 |  | every | always | brief-template.md "Load" ("No broad pkill") |
| docs/agents/owner-rules.md | Plain words to the owner in chat (+ heading) | 57 | no ticket numbers or engine terms without a meaning; issues/PRs/docs may keep ids | every | always | AGENTS.md plain words. CONTRADICTS owner-issue draft "No ticket numbers ... in the visible part" of an issue |
| docs/agents/owner-rules.md | No AI attribution | 13 |  | every | write public text | land-ticket step 3; dev-codex.md rules; ~/.claude/CLAUDE.md |
| docs/agents/owner-rules.md | Never push main, force-push, delete work, issues in other repos | 20 |  | every | always | AGENTS.md Workflow; orchestration.md; owner-issue step 5; dev-codex.md rules. Tension: fixture-check draft "fix the file and send it to QLC+" |
| docs/agents/owner-rules.md | JSON with jq | 11 |  | every | always | ~/.claude/CLAUDE.md |
| docs/agents/owner-rules.md | Tool output to a file, show the tail | 21 |  | every | always |  |
| docs/agents/owner-rules.md (wip/463) | STE row | 27 | public text in STE | every | write public text | AGENTS.md (wip/463); ste.md |
| docs/agents/brief-template.md | whole file | 318 | brief skeleton (Read table, Rule table) + what a good brief does | lead | start or brief a worker | orchestration.md loop step 3; rows "Load", "Check and land", "Pane" repeat owner-rules.md and orchestration.md |
| docs/agents/failure-list.md | intro + 19-row break table | 763 | what a checker tries to break: Lights, Engine, App, Check groups | checker, verifier | review a sha | AGENTS.md Rules (rows 1, 2, 4, 5, 6, 7, 9, 10, 16 restate AGENTS rules); owner-rules.md (15, 19); verify-branch step 5 |
| docs/agents/failure-list.md | What blocks | 76 | evidence blocks, no evidence goes to Follow-up | checker, verifier | review a sha | verify-branch "Verdict"; orchestration.md step 6. Verdict words `LAND AFTER FIXES`/`REJECT` vs ux-review*.md "verified" vs STATUS-dev-2 "REVISE" |
| docs/agents/failure-list.md | So that rounds end | 147 | hunt once; narrow re-checks; after round 2 only Lights/Engine block | checker, builder | mixed: review a sha, verify | orchestration.md step 6; dev-codex.md step 5; verify-branch |
| docs/agents/domain.md | intro, before exploring, file structure | 196 | read GLOSSARY.md / ADRs; generic single vs multi-context trees | every | start a ticket | supermatt boilerplate; the multi-context example (59 words) does not apply to this repo |
| docs/agents/domain.md | Use the glossary's vocabulary; flag ADR conflicts | 97 | use GLOSSARY terms; surface ADR conflicts | every | write public text | owner-rules.md (new term goes into GLOSSARY.md); owner-issue draft |
| docs/agents/issue-tracker.md | intro + Conventions | 229 | gh commands: create, read, list, children, comment, label, close | every | mixed: start a ticket, write public text |  |
| docs/agents/issue-tracker.md | Pull requests as a triage surface | 183 | flag set to "no"; PR commands for /triage | nobody today | inert (flag is no) |  |
| docs/agents/issue-tracker.md | publish / fetch mapping | 29 | skill verbs to gh | every | write public text |  |
| docs/agents/issue-tracker.md | Wayfinding operations | 283 | map, child tickets, blocking, frontier, claim, resolve | planner, lead | file tickets | CONTRADICTS AGENTS.md Plan: `wayfinder:map` vs `map`; children via sub-issue / `Part of #` here vs `## Parent` section in AGENTS.md and "List children" above |
| docs/agents/triage-labels.md | whole file | 157 | seven triage roles mapped to labels | planner, lead | file tickets | owner-issue draft step 4 uses labels not in this map (`area:*`, `kind:task`, `severity:*`); orchestration.md uses `gate-finding` |
| docs/agents/ste.md (wip/463 only) | intro: which text is STE | 100 | issues, PRs, review comments, commits, README, cockpit yes; docs/ and crew mail no | every writer | write public text | AGENTS.md and owner-rules.md (wip/463 lines); STATUS-dev-3.md rule |
| docs/agents/ste.md (wip/463 only) | The rules (13) | 279 | approved words, 20/25-word sentences, imperative, active, tenses, no -ing nouns | every writer | write public text |  |
| docs/agents/ste.md (wip/463 only) | Our words | 152 | crew words to STE words (land->merge, slice->part, go->approval, flaky->not reliable, ...) | every writer | write public text | CONTRADICTS orchestration.md/lead.md fixed issue title "Flaky test: ..."; failure-list.md verdict word `LAND` posted as a comment (verify-branch, ux-review*.md) |
| docs/agents/ste.md (wip/463 only) | Technical names we keep | 63 | names STE permits | every writer | write public text | owner-issue draft "Words" ("A fixture is only the file" vs fixture in the kept list) |
| docs/agents/ste.md (wip/463 only) | Check | 63 | three steps before posting | every writer | write public text | owner-issue draft "Before posting" |
| .claude/decisions/crew/planner-fable.md | title, intro, read first | 78 | planner on Fable 5.2; builders Codex, verifiers Gemini | planner | role start | CONTRADICTS owner-rules.md (no Fable, no Codex) and orchestration.md (planner Opus xhigh, session-3) |
| .claude/decisions/crew/planner-fable.md | Lanes today | 80 | lane A/B/C/later/owner queues | planner, lead | start or brief a worker | dev-codex*.md lane lines. Stale: no lane D (dev-ux), queues moved (STATUS files) |
| .claude/decisions/crew/planner-fable.md | Jobs 1-3: collision map, design ahead, #406 | 205 | lanes.md, `<N>-design.md`, 406-decisions.md | planner | mixed: start or brief a worker, write a plan, ask the owner | lane-check draft; orchestration.md "Work isolation" |
| .claude/decisions/crew/planner-fable.md | Job 4: plan reviews for the real-time core | 45 | "plan ok" or gaps against theory.md | planner | review a plan | orchestration.md step 3; lead.md |
| .claude/decisions/crew/planner-fable.md | Job 5: keep watching after each landing | 21 | update lanes.md | planner | after a landing | lane-check draft "Keep the map true" |
| .claude/decisions/crew/planner-fable.md | Rules | 116 | no code/commits/landing; plain words; never ask the person, 10-minute rule; mail lead; HANDOVER.md | planner | mixed: always, write public text, board and mail, hand over | dev-codex.md rules (10-minute rule, CONTRADICTS orchestration.md "waits for the answer") |
| .claude/decisions/crew/dev-codex.md | title, intro, read first | 57 | builder on Codex; nothing lands without ux-review's "verified" | builder | role start | CONTRADICTS owner-rules.md (Opus only, no Codex) and AGENTS.md ("Opus review") |
| .claude/decisions/crew/dev-codex.md | Queue, lanes, old PRs | 233 | lane A queue, lane rules, reuse PRs #379-#382 | builder | start a ticket | start-ticket draft step 6 (old work); dev-codex-2.md. Stale: #401, #367, #392, #394 merged (STATUS-dev.md) |
| .claude/decisions/crew/dev-codex.md | Per ticket (7 steps) | 191 | worktree + npm ci, plan to ux-review, test-first, npm test + verify, ux-review verify, land, hand-over | builder | mixed: start a ticket, write a plan, write tests, verify, land, after a landing | orchestration.md steps 1-9 (a second, different version); land-ticket draft. CONTRADICTS: `npm ci` vs `npm install`; plan/verify by Gemini vs planner/Opus checker; no planner go before land |
| .claude/decisions/crew/dev-codex.md | Rules | 121 | never push main/force-push/merge by hand; never ask the person (10 min); STATUS-dev.md; PR red, runner rerun | builder | mixed: always, board and mail, hand over, land | owner-rules.md; land-ticket "When it goes wrong" (runner rerun) |
| .claude/decisions/crew/dev-codex.md | Pitfall: the engine slot | 60 | never wrap crate tests in engine-slot | builder | write tests | AGENTS.md engine slot; STATUS-dev-3.md note |
| .claude/decisions/crew/dev-codex-2.md | whole file | 177 | lane B: queue, verifier, planner, status file | builder | role start | dev-codex.md. Stale: #369 merged, #368 moved (STATUS-dev-2.md) |
| .claude/decisions/crew/dev-codex-3.md | lane C differences | 135 | lane C queue, verifier ux-review-2, status file | builder | role start | dev-codex.md. Title says Codex; STATUS-dev-3.md says the session is now Claude Opus |
| .claude/decisions/crew/dev-codex-3.md | UI tickets line | 25 | UI follows catalog #102 and controls.md; cell not head | builder | product UI work | AGENTS.md Plan gate; dev-ux.md (verbatim) |
| .claude/decisions/crew/dev-ux.md | lane D differences | 143 | lane D queue (426-tickets.md), owner decisions, verifier, status file | builder | role start | dev-codex.md |
| .claude/decisions/crew/dev-ux.md | Planner calls the landing order | 20 | mail the planner your plan and every landing | builder | land | CONTRADICTS orchestration.md (mail the lead; planner not in the routine loop) |
| .claude/decisions/crew/dev-ux.md | UI tickets line | 30 | same as dev-codex-3 + audit report path | builder | product UI work | dev-codex-3.md (verbatim) |
| .claude/decisions/crew/ux-review-2.md | title, intro | 51 | Gemini verifier for named builders | verifier | role start | CONTRADICTS owner-rules.md "Every check comes from Opus" |
| .claude/decisions/crew/ux-review-2.md | When asked: "plan #N" | 55 | check plan against issue, theory, coding.md, owner rules | verifier | review a plan | ticket-plan draft "When you check a plan"; the other ux-review file (verbatim) |
| .claude/decisions/crew/ux-review-2.md | When asked: "verify wip/N at sha" | 85 | clean copy, tests, 3 planted breaks, screenshots, bytes, verdict | verifier | review a sha | verify-branch draft (expanded version); failure-list.md (not referenced here); the other ux-review file (verbatim) |
| .claude/decisions/crew/ux-review-2.md | Rules | 78 | hardest honest reviewer; never commit; verdict as issue comment; questions to lead, 10 min | verifier | mixed: review a sha, write public text, board and mail | the other ux-review file (verbatim) |
| .claude/decisions/crew/ux-review-verifier.md | title, intro | 42 | Gemini verifier for named builders | verifier | role start | CONTRADICTS owner-rules.md "Every check comes from Opus" |
| .claude/decisions/crew/ux-review-verifier.md | When asked: "plan #N" | 55 | check plan against issue, theory, coding.md, owner rules | verifier | review a plan | ticket-plan draft "When you check a plan"; the other ux-review file (verbatim) |
| .claude/decisions/crew/ux-review-verifier.md | When asked: "verify wip/N at sha" | 85 | clean copy, tests, 3 planted breaks, screenshots, bytes, verdict | verifier | review a sha | verify-branch draft (expanded version); failure-list.md (not referenced here); the other ux-review file (verbatim) |
| .claude/decisions/crew/ux-review-verifier.md | Rules | 78 | hardest honest reviewer; never commit; verdict as issue comment; questions to lead, 10 min | verifier | mixed: review a sha, write public text, board and mail | the other ux-review file (verbatim) |
| .claude/decisions/crew/STATUS-dev.md | whole file | 307 | lane A state + evidence; corpus path; next steps | builder (lane A), lead | hand over | fixture-check draft (corpus path) |
| .claude/decisions/crew/STATUS-dev-2.md | whole file | 419 | lane B state, verdict history, "land at its go", evidence | builder (lane B), lead | hand over | STATUS-dev-3.md planner-go rule |
| .claude/decisions/crew/STATUS-dev-3.md | state rows | 163 | lane C state and queue | builder (lane C) | hand over |  |
| .claude/decisions/crew/STATUS-dev-3.md | Notes: engine-slot, verify worktree | 29 | never wrap cargo test; never edit the worktree while verify runs | builder | mixed: write tests, verify | dev-codex.md pitfall; AGENTS.md engine slot |
| .claude/decisions/crew/STATUS-dev-3.md | Queue: owner rule no compatibility, migration or version gate | 9 |  | builder | write a plan | owner-rules.md "No backward compatibility" (narrower: no API version gate there) |
| .claude/decisions/crew/STATUS-dev-3.md | Rule (planner 12-02): land only after the planner's go | 38 | also when the verifier says LAND; keep merge order | builder | land | STATUS-dev-2.md, dev-ux.md. In no docs/agents file; CONTRADICTS orchestration.md step 7 and "Where a rule lives" |
| .claude/decisions/crew/STATUS-dev-3.md | Rule (lead 12-02): public text in STE | 40 |  | every writer | write public text | ste.md, AGENTS.md (wip/463) |
| .claude/decisions/crew/STATUS-dev-ux.md | state table + Next + notes | 273 | lane D tickets, next ticket plan, notes to keep | builder (lane D) | hand over |  |
| .claude/decisions/crew/STATUS-dev-ux.md | How a ticket goes (learned here) | 98 | plan to planner + ux-review-2; regen after each merge; catalog.spec conflicts; poll PR, mail planner | builder (lane D) | mixed: review a plan, land, after a landing | regen draft; land-ticket. CONTRADICTS orchestration.md step 9 ("Do not wait for the merge", mail the lead) |
| .claude/decisions/crew/rules.md (= archive/rules-2026-11-25.md) | whole file | 2442 | predecessor of orchestration.md + owner-rules.md (26 Nov) | nobody (stale) | stale | CONTRADICTS today: `verify --mutants` on the Mac, land waits for CI on main, `--last`, landed mail with `ci=green`; t-*.md briefs still cite it |
| .claude/decisions/crew/lead.md (= archive/lead-2026-11-24.md) | whole file | 1590 | first lead brief: owner answers 24 Nov, first wave, loop | nobody (stale) | stale | superseded by docs/agents/lead.md |
| .claude/decisions/crew/failure-list.md (25 Nov copy) | whole file | 1019 | older failure list, 8 lines differ | nobody (stale) | stale | superseded by docs/agents/failure-list.md |
| .claude/decisions/crew/notes-for-briefs.md | whole file | 450 | planner notes for #251-#318 briefs | nobody (stale) | stale | tickets done; cites rules.md |
| .claude/decisions/crew/archive/panes-2026-11-25.md | whole file | 368 | lead's pane record | nobody (stale) | stale | moved to archive during this read |
| .claude/decisions/crew/archive/copilot-*.md (3 files) | whole file | 2018 | Copilot prompts for #367-#369 (30 Nov) | nobody (stale) | stale | CONTRADICTS owner-rules.md "No Codex or Copilot builds" |
| .claude/decisions/crew/archive/ux-catalog-gemini.md | whole file | 378 | Gemini UX researcher brief, finished; only place for "first look must teach", "no VJ features" | nobody (stale) | stale | owner rules found only here |

## Totals

Live set (AGENTS.md + docs/agents on main + live role briefs + STATUS files): **13019 words**. Branch wip/463 adds **709** (all `write public text`). Stale crew files: **8265**. Per-ticket briefs: 9,307 (33 files). Skill drafts: 2,855 + skills.md 1,009.

| file (live; the wip/463 rows are branch only) | words |
|---|---|
| docs/agents/orchestration.md | 3174 |
| AGENTS.md | 1647 |
| docs/agents/lead.md | 1280 |
| docs/agents/failure-list.md | 986 |
| docs/agents/owner-rules.md | 798 |
| docs/agents/issue-tracker.md | 724 |
| .claude/decisions/crew/dev-codex.md | 662 |
| docs/agents/ste.md (wip/463 only) | 657 |
| .claude/decisions/crew/planner-fable.md | 545 |
| .claude/decisions/crew/STATUS-dev-2.md | 419 |
| .claude/decisions/crew/STATUS-dev-ux.md | 371 |
| docs/agents/brief-template.md | 318 |
| .claude/decisions/crew/STATUS-dev.md | 307 |
| docs/agents/domain.md | 293 |
| .claude/decisions/crew/STATUS-dev-3.md | 279 |
| .claude/decisions/crew/ux-review-2.md | 269 |
| .claude/decisions/crew/ux-review-verifier.md | 260 |
| .claude/decisions/crew/dev-ux.md | 193 |
| .claude/decisions/crew/dev-codex-2.md | 177 |
| .claude/decisions/crew/dev-codex-3.md | 160 |
| docs/agents/triage-labels.md | 157 |
| docs/agents/owner-rules.md (wip/463) | 27 |
| AGENTS.md (wip/463) | 25 |

### Words per WHEN bucket (live set)

| WHEN | words | share |
|---|---|---|
| hand over | 1629 | 13% |
| start or brief a worker | 1201 | 9% |
| review a sha | 1169 | 9% |
| role start (read once when a role session starts) [added bucket] | 972 | 7% |
| always | 922 | 7% |
| land | 721 | 6% |
| start a ticket | 718 | 6% |
| verify | 658 | 5% |
| write public text | 613 | 5% |
| audit (incl. step gate) | 584 | 4% |
| build | 580 | 4% |
| file tickets / map (planner) [added bucket] | 496 | 4% |
| write a plan | 451 | 3% |
| board and mail (tuios) | 445 | 3% |
| write tests | 386 | 3% |
| after a landing | 281 | 2% |
| ask the owner (decisions page) [added bucket] | 257 | 2% |
| review a plan | 207 | 2% |
| product UI work | 190 | 1% |
| inert (switched off in this repo) [added bucket] | 183 | 1% |
| CI red on main | 133 | 1% |
| real-time core work | 108 | 1% |
| fixture or corpus checks | 72 | 1% |
| add a crate or module edge | 43 | 0% |

**always: 922 words (7%). Step-only (incl. role start): 12097 words (93%).** Role start alone: 972. Step-only without role start: 11125.

Same split for AGENTS.md alone and docs/agents alone:

- AGENTS.md: 1647 words, always 373, step-only 1274
- docs/agents/*: 7730 words, always 484, step-only 7246
- role briefs + STATUS: 3642 words, always 65, step-only 3577

### Words per WHO (live set; a row with several WHO counts for each)

| WHO | words |
|---|---|
| builder | 6000 |
| lead | 4173 |
| verifier/checker | 3081 |
| every agent | 2163 |
| planner | 2116 |
| nobody | 183 |

### 10 largest step-only blocks (live)

| words | file | section | step |
|---|---|---|---|
| 763 | docs/agents/failure-list.md | intro + 19-row break table | review a sha |
| 409 | .claude/decisions/crew/STATUS-dev-2.md | whole file | hand over |
| 318 | docs/agents/brief-template.md | whole file | start or brief a worker |
| 292 | .claude/decisions/crew/STATUS-dev.md | whole file | hand over |
| 283 | docs/agents/orchestration.md | What a step gate does | audit (incl. step gate) |
| 283 | docs/agents/issue-tracker.md | Wayfinding operations | file tickets / map (planner) [added bucket] |
| 238 | .claude/decisions/crew/STATUS-dev-ux.md | state table + Next + notes | hand over |
| 233 | .claude/decisions/crew/dev-codex.md | Queue, lanes, old PRs | start a ticket |
| 229 | docs/agents/issue-tracker.md | intro + Conventions | write public text |
| 196 | docs/agents/orchestration.md | intro: crew, flow, where things live | role start (read once when a role session starts) [added bucket] |

### 10 largest step-only blocks, STATUS files left out (they are state, not rules)

| words | file | section | step |
|---|---|---|---|
| 763 | docs/agents/failure-list.md | intro + 19-row break table | review a sha |
| 318 | docs/agents/brief-template.md | whole file | start or brief a worker |
| 283 | docs/agents/orchestration.md | What a step gate does | audit (incl. step gate) |
| 283 | docs/agents/issue-tracker.md | Wayfinding operations | file tickets / map (planner) [added bucket] |
| 233 | .claude/decisions/crew/dev-codex.md | Queue, lanes, old PRs | start a ticket |
| 229 | docs/agents/issue-tracker.md | intro + Conventions | write public text |
| 196 | docs/agents/orchestration.md | intro: crew, flow, where things live | role start (read once when a role session starts) [added bucket] |
| 196 | docs/agents/domain.md | intro, before exploring, file structure | start a ticket |
| 189 | docs/agents/orchestration.md | Hand-over (worker and lead) | hand over |
| 183 | docs/agents/issue-tracker.md | Pull requests as a triage surface | inert (switched off in this repo) [added bucket] |

Live set without STATUS files: 11643 words, always 922 (8%), hand over 527, role start 972, step-only without role start 9749.


Where the "about 32,000 words" comes from: live set 13,019 + wip/463 709 + stale crew files 8,265 + per-ticket briefs 9,307 = 31,300. Plus `~/.claude/CLAUDE.md` (415, loaded in every session). STATUS files (1,376) are mostly state, not rules.

## Table B: the 9 skill drafts

Checked against: STE (wip/463), the planner's go before a landing (STATUS-dev-2/-3, dev-ux), "no compatibility, no versioning" (owner-rules + STATUS-dev-3), tuios board rules (orchestration "The board"), today's `npm run verify` / `npm run land`. Commands in `regen` exist on `origin/main` (scripts and the `typescript_types_match_the_rust_types` test). `research/planning/lanes.md` is not in git on `origin/main` (local, untracked).

| name | description (verbatim) | words | covers | replaces Table A rows | stale or missing today |
|---|---|---|---|---|---|
| start-ticket | "Start work on one Bossylights ticket the way the crew does it: card, branch, worktree, lane check. Use as the first step of every ticket, before reading code or writing a plan." | 244 | claim card + stage, lanes.md row, design doc, worktree, check cited file:line, old PRs | AGENTS Workflow "one ticket, one branch"; orchestration steps 1-2, "The board" worker row, "Learned" shared checkout; dev-codex Queue (old PRs) + per-ticket 1; AGENTS folder map (partly) | `npm ci` vs `npm install` (AGENTS, orchestration). Claims the card although the lead starts the worker with `--task <card>`. "line numbers are from before #392": one review only. Depends on untracked `lanes.md`. Mails the lead (dev-ux mails the planner). Does not say read AGENTS/coding.md/brief. STE, go, compat: not relevant here |
| ticket-plan | "Write or check the plan of a Bossylights ticket (`plans/<N>.md`) so it passes its review in one round. Use before building any ticket that changes behaviour or a module edge, and when asked to check such a plan." | 422 | 7 plan parts in order, pre-send checks, send, how to check a plan | AGENTS "Plan before code", "State machines first", "Expected answers", layers.mjs rule; orchestration step 3, step 4 row list, Trunk "plan cuts the slices"; brief-template "Kind"; lead.md "plan for review"; planner-fable job 4; ux-review* "plan #N" | Missing "no compatibility path, migration or version gate" check. Sends to "your verifier" and "lead forwards" real-time core: conflicts with orchestration (planner / Opus explain-back) and dev-ux (planner for all plans). Repeats the 10-minute rule (contradicts orchestration "waits for the answer"). Path `plans/<N>.md` vs `crew/plans/<ticket>.md`. Uses ousterhout/simplicity, not the `axiomatic-*` skills AGENTS names for module edges |
| regen | "Regenerate the files that Bossylights generates from code (engine-api.ts, controls.md, kit.md, inventory.json) and check them. Use after `git merge origin/main` shows a conflict in one of them, after any change to crates/wire, an engine-core type on the wire, ui/src/controls/ or mockups/src, and before `npm run verify`." | 231 | 4 generated files, commands, conflict handling | none in docs/agents (no file names the generated files); STATUS-dev-ux "after each merge of main" line | Current. No `npm run regen` script exists yet (skills.md suggests one) |
| land-ticket | "Check, verify and land one slice of a Bossylights ticket, then hand it over. Use when the code of a slice is done and its own tests are green." | 376 | merge main, npm test, push, verify, independent check, message, land, issue, status + mail, failure table | AGENTS "Lands as one commit", Commands verify/land; orchestration steps 5-9, verify/land table, GitHub table, "Flakes first", "Learned" CI rows; owner-rules heavy-run `nice`; dev-codex steps 4-7, rules (PR red, runner rerun); lead.md PR red | Missing the planner's go before `npm run land`. Message file "plain words" only: missing STE (commit message and issue comment are public text). Step 5 "verifier", not the Opus `checker`. Step 2 full `npm test` vs orchestration "tests of what you changed". Mail fields miss `explained`, `report`. No card move or release. `STATUS-dev*.md` is role-specific. `npm run verify` / `npm run land` usage matches today |
| hand-over | "Write the hand-over of a Bossylights ticket or session so the next agent can continue without reading everything again. Use at the end of a ticket, at 30% context, and before you stop for any reason." | 286 | 7 sections, push, release/done card, mail, stop, taker's first act | orchestration "Hand-over", "Stop early" 30%, step 9 (partly); AGENTS "End of a slice"; owner-rules 30%; lead.md loop hand-over row; STATUS files (form) | Missing STE for the issue comment. Lead hard-coded as `d0171f9a` (docs use pane name `lead`). Does not cover the lead's own steps (rename to `lead-old`, start next lead) or the planner's `HANDOVER.md`. Board rules present |
| fixture-check | "Measure what a change to crates/fixture-library or crates/rig does to real fixtures: the whole QLC+ corpus and the owner's five garage fixtures, before and after. Use in every ticket that changes how a fixture file is read or lowered, and when verifying such a branch." | 336 | before/after `read_folder` diff on garage five + 1,782-file corpus, how to read it, rules | AGENTS folder rows `fixture-library`/`rig` (example command); STATUS-dev corpus note | Current. "fix the file and send it to QLC+" sits next to owner-rules "never create issues in another repository": needs one line on what "send" means. Absolute owner path |
| owner-issue | "Write a GitHub issue, comment or report for the owner of Bossylights, who is a visual learner with ADHD. Use before creating or rewriting any issue, verdict comment or status report that the owner will read." | 305 | issue form, words, a choice as a table, pre-post checks, labels | AGENTS "How to write" (public part), stop-slop row; orchestration "Writing for the owner"; owner-rules plain words, no AI attribution (partly); lead.md decisions "plain words"; ux-review* "verdict as comment" | Missing STE entirely (wip/463 governs exactly these texts); overlaps ste.md. "No ticket numbers ... in the visible part" CONTRADICTS owner-rules "Issues, PRs and docs may keep ids". Labels `area:*`, `kind:task`, `severity:*` are not in triage-labels.md. "A fixture is only the file" vs ste.md keeping "fixture" |
| lane-check | "Find which open branches of Bossylights change the same files, and compare with the lane map. Use after every landing, before starting a builder on a new ticket, and when two builders report a merge conflict." | 289 | branch file overlap script, reading it, keeping lanes.md true | orchestration "Work isolation" (hotspots, seams); planner-fable lanes, jobs 1 and 5; dev-* "stay in your lane" | Depends on `research/planning/lanes.md`, untracked. skills.md says it is better as `scripts/agents/lane-check`. Writes `/tmp`. Board not used |
| verify-branch | "Verify a builder's pushed branch of Bossylights before it lands: clean copy, tests, planted breaks, DMX bytes, a verdict. Use when a builder asks \"verify wip/N at <sha> for #N\". For verifiers that are not Claude and cannot use the `checker` subagent." | 366 | clean copy, tests, 3 planted breaks, failure-list, bytes, screenshots, fixtures, verdict | ux-review-2 / ux-review-verifier "verify" rows + rules; failure-list usage; orchestration step 5 (checker part, for non-Claude) | Exists only for non-Opus verifiers: CONTRADICTS owner-rules "Every check comes from Opus ... No Codex or Copilot". Verdict "verified" vs failure-list `LAND` / `LAND AFTER FIXES` / `REJECT`. Verdict comment on the issue: missing STE ("LAND" is a crew word). A verifier LAND is not the planner's go: not stated |

## Per-ticket briefs (`crew/archive/t-*.md`)

- 33 files, not about 21. 9,307 words. 124 to 635 words each, median 238. All dated 24 to 26 Nov. Read in full: t-251, t-318, t-340, t-349; counted the rest with grep.
- 22 of 33 cite `rules.md` (now stale) for steps, load and landing.

| Boilerplate block (heading or row) | Files | Words each | Text |
|---|---|---|---|
| title `# w-<N>: <what the owner gets> (#<N>)` | 31 | ~12 | form only |
| `\| Read \| For \|` table | 22 | frame ~5, rows ticket-specific | |
| `\| Rule \| \|` row `Check and land` | 14 | 20-30 | "rules.md steps 4 to 9 and 'One gate'. Ask the lead for the landing turn. `--last` on the last slice" |
| row `Kind` | 13 | 15-27 | behaviour/edge: plan first; test/CI/doc: no plan |
| row `Owns` (or line `Owns:`) | 9 | 10-30 | partly ticket-specific |
| row `Load` | 8 | 15-26 | "machine load is normal: never wait, retry or raise limits ... No broad pkill" |
| row `Pane` | 3 | 13-18 | keep the pane name |
| row `Hand-over` / `Landing` | 3 | 15-25 | 30%: plan current, comment, push, release, mail; ask the lead for the turn |
| mermaid plan, review, build, land + "mail the planner and wait" sh block | 4 (the large ones) | ~60 | |

- Boilerplate rows: 0 to 96 words per brief, median about 37 among the 21 that have them, about 1,000 words in all (about 11%).
- Ticket-specific: about 89%: which issue and docs to read, criteria, expected bytes, breaks the checker must plant, owned files, measurements.
- t-349 is another kind (a review-harness brief): 489 words of its own rules, no shared rows.

## Largest duplicates

| Rule | Copies | Words in copies |
|---|---|---|
| Worker steps (plan, check, land, report) | orchestration steps 1-9 + verify/land + GitHub tables (~770); dev-codex "Per ticket" (191, a different version); land-ticket draft (376); crew/rules.md (stale, 648) | ~1,350 live + draft |
| failure-list rows that restate AGENTS rules | rows 1, 2, 4, 5, 6, 7, 9, 10, 16 vs AGENTS Rules | ~300 |
| ux-review-2 vs ux-review-verifier | the same table and rules, only the intro differs | ~220 |
| How to write / writing for the owner | AGENTS (149), orchestration (106), owner-issue draft (~200), ste.md intro, planner-fable and ux-review rules, ~/.claude/CLAUDE.md | ~500 |
| Hand-over form | orchestration (189), hand-over draft (~190 overlap), lead.md (122 own), crew/rules.md (stale, 189) | ~500 |
| Lead's loop | orchestration short (190) vs lead.md loop + start + queue (638) | ~190 |
| Machine load / artificial load / nice | AGENTS, owner-rules (3 rows, 173), brief-template, failure-list intro + row 15, land-ticket, verify-branch, 8 t-briefs | ~350 |
| Roles, models, effort, max 4 workers | orchestration Who (167), owner-rules (48), lead.md start (15+) | ~230 |
| CI red on main | AGENTS (35), orchestration (25 + 39), lead.md (34) | ~133 |
| Flakes first | orchestration (61), lead.md (50), land-ticket (1 row) | ~120 |
| ~/.claude/CLAUDE.md overlaps | hand over at 30%, orchestrator-state issue (lead.md "Where state lives"), wake at most every 50 min, jq, no AI attribution, em dashes, mermaid `<br/>` | ~150 |

## Contradictions

| # | Topic | Side A | Side B |
|---|---|---|---|
| 1 | Models and vendors | owner-rules: "Every role runs Opus 5.5 ... No Fable"; "Every check comes from Opus ... No Codex or Copilot builds or second looks"; orchestration Who, lead.md | planner-fable.md "(Fable 5.2, xhigh)"; dev-codex*.md "(Codex, GPT 6.2 Astra, ultra)"; ux-review*.md "Gemini 4 Neon"; skills.md verify-branch "for Gemini, Copilot"; ~/.claude/CLAUDE.md allows Fable for planning |
| 2 | Who checks before landing | AGENTS "after `npm run verify` passed and the Opus review"; orchestration step 5 "one `checker` pass" | dev-codex.md "nothing lands without [ux-review's] verified" |
| 3 | Landing gate | orchestration step 7: worker lands after verify + checker | STATUS-dev-3.md "land only after the planner says 'go', also when the verifier says LAND"; STATUS-dev-2 "land at its go"; dev-ux.md "Planner calls the landing order". In no docs/agents file |
| 4 | Plan review | AGENTS: "Opus explain-back"; orchestration: real-time core to the planner, others explain-back | dev-codex.md: plan to `ux-review`, real-time core "the lead reviews those when present"; dev-ux / STATUS-dev-ux: planner + ux-review-2 for every plan; ticket-plan draft: "your verifier", lead forwards |
| 5 | Waiting for an answer | orchestration "Learned": "a worker that asks waits for the answer on that box" | dev-codex, planner-fable, ux-review*, ticket-plan draft: "No answer in 10 minutes: take your recommendation ... go on" |
| 6 | Planner's place | orchestration: planner "in `session-3`", "Never: the routine loop" | planner-fable.md: "session `bossy-crew`"; dev-ux.md: mail the planner "every landing" |
| 7 | After the PR | orchestration step 9: "Do not wait for the merge", mail the lead | STATUS-dev-ux.md: "poll the PR, mail planner PR number and 'merged'" |
| 8 | Install | AGENTS, orchestration step 2: `npm install` | dev-codex step 1, start-ticket draft: `npm ci` |
| 9 | Map label and children | AGENTS: "the GitHub issue labelled `map`", tickets "name it as their parent" | issue-tracker.md: "labelled `wayfinder:map`", child = sub-issue or "Part of #<map>" |
| 10 | Ids in issues | owner-rules: "Issues, PRs and docs may keep ids" | owner-issue draft: "No ticket numbers ... in the visible part" |
| 11 | STE crew words vs fixed strings | ste.md (wip/463): "flaky" -> "not reliable", "land" -> "merge" in public text | orchestration / lead.md issue title "Flaky test: ..."; failure-list verdicts `LAND AFTER FIXES` / `REJECT` posted on issues (verify-branch, ux-review*) |
| 12 | Where a rule lives | orchestration: "A rule is a line in `docs/agents/` or in your brief. Nowhere else" | rules held in STATUS-dev-3.md ("Rule (planner 12-02)", "Rule (lead 12-02)") and lead mail |
| 13 | Hand-over place | orchestration: comment on the issue | planner-fable: `research/planning/HANDOVER.md`; dev-codex: `STATUS-dev.md` |
| 14 | Tests before push | orchestration step 5: "the tests of what you changed green" | dev-codex step 4, land-ticket step 2: full `npm test` |
| 15 | Verdict words | failure-list: `LAND AFTER FIXES` / `REJECT` | ux-review*: "verified" or findings; STATUS-dev-2: "REVISE", "LAND" |
| 16 | Lead address | orchestration, lead.md: pane name `lead` | dev-codex*, planner-fable, ux-review*, hand-over draft: id `d0171f9a` |
| 17 | Stale rules still cited | orchestration: verify runs no mutants, land returns at once | crew/rules.md (cited by 22 t-briefs, notes-for-briefs): `verify --mutants` on the Mac, land waits for CI on main, `--last` |
| 18 | Compatibility scope | owner-rules: "no old shows, file versions or migration" | STATUS-dev-3: also "no ... version gate" (API). Not a conflict, but the API part is only in a status file |
