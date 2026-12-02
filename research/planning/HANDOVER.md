# Planner hand-over

## Start here: state on 2 Dec, about 11:00

Everything below this section is history, oldest first. This section is the truth. The second planner session of 2 Dec keeps it current.

```mermaid
flowchart LR
  M["main 91ff58d<br/>API 14, show file 9"] --> N["#396 slice 2<br/>lane B, go given<br/>API 15"]
  N --> K["compat: #456 lane A,<br/>#454 then #455 lane C"]
  A --> K
  N --> S3["#398 slice 3<br/>lane C, plan ok"]
  M --> D["lane D: #428, #430,<br/>#431, #377<br/>plans ok"]
  M --> A["#395 lane A<br/>plan round 2 awaited<br/>API 16, show file 10"]
```

| Lane | Builder (pane) | Now | Next |
|---|---|---|---|
| A | `dev-codex` (`a1889411`, pane name "dev-codex #415c") | **Third session: #395 slice 1 is built at `4f070ec` and checked in advance, no objection** (26 files as planned, no `engine-core` file, tests only added but one chart row of a mode now refused, `cells.rs` is R2, `Mode::check` in the plan's order, no path for an older show file). Go in advance: after the land of `ux-review` and after #396 slice 2 has merged. Then it merges `main` (5 files) and mails the sha: compare every changed line with `4f070ec`. Before:  #393 slice 1 landed (`33e7afb`). It builds #415 slice c and #395 slice 1 (plan ok in round 2) | #395 slices 1 to 3, slice 1 merges `main` after #396 slice 2. #393 slice 2 (the `effects` crate, dark), #403 slice a (tap, `clock.rs`: the planner reads the plan), #397 |
| B | `dev-codex-2` (`f0a56149`) | #396 slice 2 at **`f97c5ed`: checked by the third session, no objection** (mail 675 and the answer: Eurolite flipped, tests only added, wire unchanged, two code edits read, trial merges clean but #395). It waits for round 2 of `ux-review`, then lands. Before: `e8b5522`: go given. `ux-review` said "land after fixes" (5 test gaps, no behaviour change). It fixes, merges `main`, flips the Eurolite row to five colour parts, verifies, lands | it mails the sha when the pull request is open: read the flip and the test numstat while CI runs. Then #396 slice 3 (`Command::kind()` in `engine-core`: the planner reads it), #404 |
| C | `dev-codex-3` (`82469de1`) | **Third session: #398 slice 3 is pull request #460 at `9a8a544`, auto-merge on.** It was opened without the planner's go and before #396 slice 2 (told to the builder: a landing waits for the go). Checked after the fact, no objection. Lane B merges it at its go. Next: slice 4 (plan sha first), then #454, #455. Before:  #398 slice 3: plan ok (mail 606), code may start. No wire change | the sha with the verdict of `ux-review-2`. It merges `main` after #396 slice 2 (`engine-server/src/lib.rs`, `docs/engine.md`). Then slice 4, #400 (after #436), #405 (after #430) |
| D | `dev-ux` (`f419aca1`) | plans ok: #428, #430, #431, #377 (mails 605, 615, 621). #428 landed as `91ff58d` (pull request #452). #430 is pull request #453 (`90a4d63`, auto-merge on), #431 has the verdict land and waits for it. #430 (`2941f35`) and #431 (`28d62b8`) are checked and have their goes in advance (mail to `dev-ux`): #430 when #428 has merged and `ux-review-2` says land, #431 the same after #430. #431 conflicts with #430 in `catalog.spec.ts`: after its merge of `main` read its test numstat again. It builds #377 | each sha with the verdict of `ux-review-2`, then its go, one after the other. Then #432 (state table first), #433, #434, #436, #437, #438, #440, #441 |

| The planner's standing jobs | How |
|---|---|
| Landing turns | a builder mails a sha and its verifier's verdict. Check it (below), then mail "go". A go means: merge `main`, verify, land, mail the number. Two landings may run side by side when they share no file (trial merge clean, no generated doc in both) |
| Check of a sha | files against the plan; `git diff --numstat origin/main...origin/wip/N -- '*test*' '*spec*'` (a sha once deleted 62 test cases); trial merges with `main` and with every branch in flight; for app messages read `crates/wire/src/` and `ui/src/engine-api.ts`; for `engine-core`, the tick and outputs read the code. **After a merge that resolved a conflict** a numstat with no deleted line proves nothing: #431 at `b0ead00` lost a `});` and showed +60 -0. Compare the added lines with those of the sha checked before the merge (`git diff <base> <sha> -- <file> \| grep '^+' \| sort`, both sides, `diff`): one line fewer is a finding. For a `.ts` file run the worktree's `node_modules/.bin/tsc --noEmit` on a copy and count `error TS1` (TypeScript here is the native one: no `createSourceFile`) |
| Plans | "plan ok" or the gaps, by mail to the builder. Real-time core, app messages and module edges get a close read. A long review goes on the issue as a comment, the mail carries the verdict and the link |
| After each landing | `lanes.md`: header line, status line, queue table and its picture, the lane row, the watch list. For #426 also `426-tickets.md` |
| Mail | read: `tuios read-agent-messages -s bossy-crew -w "$TUIOS_PANE_ID" --unread`. Send: `tuios send-agent-message -s bossy-crew -w <pane> --from "$TUIOS_PANE_ID" '<text>'`. The lead is `d0171f9a` (its pane is named "acknowledgement"). Verifiers: `ux-review` (lanes A, B), `ux-review-2` (lanes C, D). **Mail may reach another builder's pane:** `dev-codex-2` read mails 665, 666 and 678, sent by pane id to `dev-codex` and `dev-codex-3`, and took their content as its own queue (2 Dec, told to the lead, mail after 682). Start every mail with the recipient and the lane: "to dev-codex (lane A): ..." |
| No compatibility, no versioning (owner, 2 Dec, lead's mail 652) | in every plan and landing review: reject a compatibility path, a migration, a version gate and "keep the old one working", and say so in the review. What is already built: `compat-sweep.md`. The three removal tickets are open and on the lanes (third planner session, mails 664 to 666, a comment on each ticket, the new section in `lanes.md`): **#456** lane A after #395 slice 1 and #396 slice 2; **#454** lane C after #398 slice 3, #395 slice 1 and #396 slice 2; **#455** lane C after #454, #398 slice 4 and #377. The owner's answer for #455 (lead, mail 662): `GET /version` stays and answers a fixed word, nobody compares a number. Each builder mails its plan sha first |
| Waiting for mail | a background loop on `tuios list-agents -s bossy-crew --json`, field `.unread` of the pane named `planner`, that ends when it is above 0 |
| If nothing lands for long | `cat /tmp/bossylights-engine.slot`, then `ps -o pid,etime,command -p <pid>`: one run may hold the machine's engine slot. Mail the owner of the run and the lead. Never stop another agent's process |

| Open | State |
|---|---|
| #395 | the plan at `93d867c` is reviewed: comment 7337936267 on #395, mail 612. Asked: R2 (the shift test) for R1, `Scale` from the lowering's `Carry`, rows for a cell intensity without a channel, warnings as a field on the mode (`Library::Read.failed` counts rows of `Failures`), no edit of the shelf. The 79 modes with a shared dimmer and cell dimmers: the lead decided A (mail 619), slice 3, its pull request names them for the owner. Three slices. **Round 2 at `7e6d799`: plan ok** (comment 7338105093, mail to `dev-codex`): the 209 inherited grids are left out. The 4 own grids with spare places (two Acme fixtures) are kept sparse, show file 10: the planner had cut them and withdrew the cut (lead, mails 637 and 641; one condition in `bind_wave`; correction: comment 7338253374). Two rows asked for slice 3 (open end of a reverse or 16-bit dimmer; how the oracle counts an emitter in no cell beside cell dimmers). Each slice sha comes with the verdict of `ux-review` |
| The planner's corpus probes | `cells.py` and `shift.py` in the session scratchpad, gone with it. They read the QLC+ clone at `~/Desktop/projects/qlcplus/resources/fixtures` (1,782 files, the pin). The counts are in the review comment |
| #377 | the lead: `scripts/check-licences.mjs` must know OFL-1.1 (told to `dev-ux`, mail 621) |
| #398 slice 3 | the window says "the show file" where the locator is at fault: the words go to #442 |
| Asked of the lead, no answer yet | the wheel moves a fader only while it has the focus (#435 is built that way). 7 mutant pins landed with #398 after the verifier's verdict (mail 547) |
| Not given to a builder | #415 slice b (waits only for #396 slice 2) |
| The lead's | close the old pull requests #379 to #382 and #385. #359 waits for the owner. #442 goes behind #433 |
| Owner rule, 2 Dec (lead, mail 637) | nobody uses the software yet: a show file or API version costs nothing. Never cut scope or pick an option to avoid one, and never list "old shows stop opening" as a consequence |
| Who lands after #460 (third session, mail to the lead after 699) | #396 slice 2 (`99b920b`, checked, round 2 of the verifier missing: `ux-review` stalled) and #395 slice 1 (`4f070ec`, checked, land from `ux-review-2`) both wait for #460 to merge (`docs/engine.md` is in all three). Then the one with a land goes first. Both: #396 slice 2. Only #395 slice 1: it lands with API 16 and #396 slice 2 merges it and takes 17. The second always mails its merged sha: compare every changed line |
| Numbers | API: `main` 14, #396 slice 2 takes 15, #395 slice 1 takes 16. Show file: `main` 9, #395 slice 1 takes 10 |
| Files | `compat-sweep.md` (compatibility code on `main`, 2 Dec), `lanes.md` (the map and the queue), `426-tickets.md`, `396-design.md`, `397-design.md`, `404-design.md`, `406-decisions.md`, `skills.md`. All untracked: the lead commits `research/planning/` |

**Hand-over of the second planner session of 2 Dec, at 30% context (about 12:30).** Since then #428 landed (`91ff58d`) and #415 slice c landed (`3016c30`, pull request #451, lane A; the planner gave no go for it and did not check its sha): fourteen landings on 2 Dec and #430 is landing; #431 follows it with its go in advance and merges `main` first (conflict in `catalog.spec.ts`: read its numstat again). #396 slice 2 has the go, its sha has not come yet: read the Eurolite flip and the test numstat when it does. #395 slice 1 is being built. The lead has `compat-sweep.md` and one question in it for the owner (what `GET /version` still answers). A mail watch does not survive the session: start one (row "Waiting for mail").

**Last act of that session:** #377 at `02187ee` is checked (no objection) and has its go in advance for after #431 (mail to `dev-ux`). After each merge of `main` in lane D the builder mails the numstat of `catalog.spec.ts`: read it.

**Third planner session of 2 Dec** (started with `main` at `91ff58d`, #430 in CI as pull request #453): the three compat tickets #454, #455, #456 are placed (row "No compatibility" above). Nothing else changed. Its mail watch ends with the session.

## History

Planner (Fable 5.2), 2026-12-01. Written at about 37% of a 1M context. `main` was at `9b3257d`.

## State

| Job of the brief | State | Where |
|---|---|---|
| 1. Collision map | done, mailed (mail 167) | `lanes.md` |
| 2. Designs for #396, #397, #404 | done, mailed (mail 173) | `396-design.md`, `397-design.md`, `404-design.md` |
| 3. #406 for the owner | done, mailed (mail 173). Not yet on the decisions page: the lead's step | `406-decisions.md` |
| 4. Plan reviews for the real-time core | none asked yet | |
| 5. Keep watching | not started: nothing landed since | `lanes.md`, "Watch list" |
| Lead's addition: #399 against lane B | in `lanes.md`, change 1 to 3, and the #399 row | |
| Lead's addition: skills | done | `skills.md`, `skills/<name>/SKILL.md` (9 drafts) |

Nothing is committed. `research/planning/` is new and untracked: the lead commits it.

## Next

| # | Step |
|---|---|
| 1 | After each landing: run the commands of `skills/lane-check/SKILL.md`, then update the status line, the ticket's row and the watch list of `lanes.md`. Mail the lead one line |
| 2 | Plans to expect: #403 slice a (tap, `crates/engine-core/src/clock.rs:627-653`), #396 slice 3 (`Command::kind()` in `engine-core`), #404 (must change nothing in `engine-core`, `engine`, `rt-thread`, `outputs`), #406 decision 4 (`crates/engine/src/tick.rs:612-616, 690-693`). Answer "plan ok" or the gaps, against `docs/design/theory.md` and the tick rules |
| 3 | When the owner answers #406: check `406-decisions.md`, "After your answers", and tell the lead which tickets to cut |
| 4 | When #399 lands: confirm that it took API 13 and that `Request` is no longer `Copy`, then tell the lead that #396 slice 2 may start |

## Decisions I took, and why

| Decision | Why | Where |
|---|---|---|
| #399 stays in lane C and goes first on the app messages | it was already planned and in work. Moving it would stall lane C | `lanes.md`, change 1 |
| #396 does not generate `commands.ts`. It links each catalog command to an engine command by type | the catalog holds 89 commands that the engine does not have, with words for people | `396-design.md`, slice 1 |
| The wire gets its own four kinds of control. `wire` never depends on `rig` | #393 reshapes the rig's types. The four kinds are the AGENTS.md rule, one to one | `396-design.md`, slice 2 |
| Pick-up lives in a new calc crate `surface`, not in `engine-core`. No `SnapFader` command | the core knows channels only. One rule (value and thumb agree) covers the snap | `404-design.md` |
| #403 slice a takes the variant without auto-return | it keeps owner decision 23. The other variant would need the owner | `lanes.md`, change 8 |
| #395: the part "load a broken mode with a warning" is dropped | allow and flag. Owner decision Q18 | `lanes.md`, change 5 |

No question went to the lead or to the owner.

## Read, so you need not

| Read | Conclusion |
|---|---|
| `crates/wire/src/lib.rs`, `library.rs` | today's API is still the light model (`Light`, `Property`, `Step`). API version 12. The channel cut is #253 |
| `crates/rig/src/lib.rs:107-150`, `channels.rs` on `wip/394` | `compile()` calls `channels::lower()` and keeps the channel config, but drops the compounds. `Patch::mode(fixture)` exists |
| `crates/engine-core/src/project.rs:227-433`, `crates/engine/src/lib.rs:122-162`, `crates/engine-server/src/lib.rs:716-842` | 37 commands, each listed in three more places |
| `crates/engine-core/src/clock.rs:627-653` | one tap moves the beat grid at once. `docs/design/tempo-feeds.md:11` says two taps |
| `research/386-apc-midi/{fable,gemini}/concept.md` | both prototypes use the same pick-up idea. No SysEx on connect for the APC |
| The four reports of the search helpers | folded into `lanes.md`. The reports themselves are gone with this session |

## Pitfalls

| Pitfall | |
|---|---|
| Line numbers in the review issues | many have moved. Open the file |
| `tuios set-window` | this pane has no admin grant. The pane is named `planner` already |
| `tuios read-agent-messages` | needs the full pane id: `-w "$TUIOS_PANE_ID"` |
| Remote `wip/*` branches | many are landed or paused. Count only branches of open issues |

## Not checked

| Claim | Check |
|---|---|
| APC track, scene and Shift note numbers | `research/386-apc-midi/ref/apc/controls.jsonl` |
| The profile fits a Launchpad Mini MK3 and a MIDImix | their makers' references. Slice 1 of #404 must prove it |
| A range in `fixture-library` keeps the picture and the colour of a wheel slot | read `crates/fixture-library/src/model.rs` before #397 slice 2 |
| What `Patch::mode()` gives for a strip from `PatchStrip` | before the types of #396 slice 2 |
| A MIDI library with an allowed licence exists | `scripts/check-licences.mjs`, and vetting |
| QLC+ as a second opinion on controls | nobody opened a file in QLC+ |
| The `fixture-check` script | written, not run end to end. `lane-check` ran. The `regen` commands come from a helper's report |
| The line ranges for #400, #402 and #405 | from the search helpers. I checked the ones quoted in `406-decisions.md` |

## Added 1 Dec, after #413 landed (`main` at `0b2cac4`)

| | |
|---|---|
| Done | Check of the three lanes against the map and the designs: `lanes.md`, section "Check of the three lanes", changes 17 to 20. Mailed to the lead (247) and to each builder (248 to 250) |
| New role | The lead told the builders to send every plan and every sha before landing. Answer the builder by mail and copy the lead one line |
| Next | #393 plan (expect file version 8 and no old-show code, change 17). #368 plan, second version. #398 plan, second version, and its slice 3 plan for `engine-core`. The sha of #399 after round 2 |
| Open, the lead's call | Hold #394 for the old-show code or land it (I advised: land). Who holds the app messages after #399: #398 slice 3 or #396 slice 2. Who builds #415 |
| How I checked merges | `git merge-tree --write-tree --name-only --no-messages A B` with `GIT_OBJECT_DIRECTORY` set to a scratch folder and `GIT_ALTERNATE_OBJECT_DIRECTORIES` set to the repo's objects: the repo is not written |

## Added 1 Dec, evening: the landing queue is the planner's

| | |
|---|---|
| Landed since #413 | #369 (`ad1f14a`), #412 (`c79168b`), #420 (`5a6eb5d`) |
| Running | #399 in pull request #418 at `27fde36`, about 95 minutes of mutants. Nothing pushes to `wip/399` |
| New role | the lead's mail 331: the planner gives lanes and calls the landing order. Each builder waits for a "go" by mail |
| Queue after #418 | #394 (`dev-codex`), #396 slice 1 at `684d3b9` (`dev-codex-2`), #423 (`dev-codex-3`), #415 slice a. All in `lanes.md`, top section |
| Given out | #415 slice a to `dev-codex` (mail 343), #416 plan to `dev-codex-2` (mail 344), #423 plan review to `dev-codex-3` (mail 345: 3 gaps) |
| Next | when #418 merges: mail `dev-codex` the go for #394. After each landing: update `lanes.md`, give the next go. Review the #416 plan (mixer, real-time core) and the #423 plan round 2 when they arrive |
| Board | done by the lead (mail 364): #394 has one card (t189, review), #358 at plan, #359 at review, #423 has card t206. The planner cannot change cards: tuios lets a pane change only the card it holds |
| #416 | plan ok in version 2 as **one landing** (the lead agreed, mail 364). The sha comes to the planner before landing: real-time core |
| #418 | red once for a GitHub reason: the macOS test job got no runner. Fix mailed to `dev-codex-3`: `gh run rerun 46761205356 --failed`, no push |
| Open | #359 waits for the owner (scene "Two pads, same beat": "not sure"). The address of the APC tutorial for #423. Who builds #415 slices b and c |

How I watch #418: a background loop on `gh pr view 418` that ends when the pull request merges or a check turns red.

## Added 2 Dec: three landings, the queue, the UX audit

| | |
|---|---|
| Landed on 2 Dec | #399 (`1ea5fb8`, API 13), #394 (`ebe4657`), #396 slice 1 (`c9a6820`) |
| Queue now | 1. #415 slice a (`dev-codex`): go given, `main` merged in at `632614c`, no pull request yet. 2. #423 (`dev-codex-3`): verdict land, `main` merged in at `1c4ef7c`, waits for its go. 3. #416 (`dev-codex-2`) at `45729a2`: checked by the planner, waits for the verifier's verdict. 4. #368: plan ok, code may start |
| How a go works | when the pull request before it is merged or red: confirm `main`, trial-merge the waiting branches, mail the next builder "go". It merges `main`, verifies, lands, mails the number. Then update `lanes.md` (header, status line, queue table, lane row, watch list) |
| Numbers | API: `main` has 13, #416 takes 14, #396 slice 2 takes 15. Show file: `main` has 7, #416 takes 8, #393 takes 9, #395 takes 10 (the lead gave the planner the numbers, mail 423; lane A told in mail 425) |
| #416 | one landing. A Manual once look that reaches its end leaves nothing (option A, the owner keeps it). The owner's saved show of version 7 is left alone after it lands |
| New job | the lead's mail 424: cut the UX audit #426 (`research/ux-catalog/REPORT.md`) into tickets, map them on the lanes, propose who takes what. The planner opens no issue: the list goes to the lead by mail. Result: `426-tickets.md` |
| Open | #359 waits for the owner. Who builds #415 slices b and c. Old pull requests #379 to #382 and #385 are still open. #398's line "a working recovery button" |

## Added 2 Dec, later: lane D and the tickets of #426

| | |
|---|---|
| Landed | #415 slice a (`2cda4cb`, pull request #427) |
| Queue now | #423 has the go (`1c4ef7c`, a background watch runs on its pull request). Then #416 (`1b5b65e`, waits for the verifier), #398 slices 1, 2 and 5 (`01ae760`, needs the verifier and the lead's yes to a part landing), #368. Lane D's small landings go between, never beside #416 |
| #426 | cut into 15 tickets: `426-tickets.md`. The lead told the planner to open them (mail 436): #428 to #441 are open as sub-issues of #426 with their blockers, #402 is closed into four of them, #374 and #377 have a comment. The script that built the issue bodies is in the session scratchpad, not in the repo |
| Lane D | new builder `dev-ux` (pane `f419aca1`, Opus 5.5), verifier `ux-review-2`. First tickets #429, #439, #435. Plans ok: #429 (two notes), #439 (one note) |
| Lane A | #393 slice 1 plan ok: show file version 9, no API number, three notes (mail 453) |
| Asked the lead | may a landing run beside another one when the two share no file (mail 447). Branch protection does not ask for an up-to-date branch. Until the answer: one at a time |
| Open | the label `ready-for-agent` on #377. The answer on #398's slice 6 texts, which meet #433 |

## Added 2 Dec, night: two landings side by side

| | |
|---|---|
| Rule change | the lead allows two landings side by side when they share no file (trial merge clean, no generated doc in both) and the planner says so in the go. Lane D never beside #416 (mail 461) |
| In flight | #423 is pull request #443 (`e11876a`). #416 has the go beside it (`5a6a649`, verify was running, no pull request seen yet). A background watch runs on each |
| Ready, waiting for #416 to merge | #398 slices 1, 2, 5 and the shell half of 6 at `2b26b43` (shares `docs/engine.md` with #416). Lane D: #429 at `80f10a1`, then #439 at `0c7e9ad` (it will conflict with #416 in `ui/src/catalog/catalog.spec.ts`), one after the other |
| Next go, when #416 merges | #398 to `dev-codex-3` and #429 to `dev-ux` may run side by side: they share no file (trial merge `wip/398` + `wip/429` clean). Check again on the day. Then #439, then #435 |
| Plans | #435 ok in round 2 (mail 491). The lead has one open question from the planner: the wheel moves a fader only while it has the focus (mail 481). No answer means the default stands |
| New | #442 (the window half of #398 slice 6) goes behind #433. #415 slices b and c still wait for #416, #368 and #398, and are given to nobody |

## Added 2 Dec, late: #423 and #416 landed, three goes out

| | |
|---|---|
| Landed | #423 (`4e0ebd6`, pull request #443) and #416 (`8dcb841`, pull request #444). `main` has API 14 and show file version 8 |
| Goes given | #398 slices 1, 2, 5 and the shell half of 6 (`8bd1a9d`, `dev-codex-3`) and #429 (`80f10a1`, `dev-ux`), side by side. No watch runs on them: the builders mail "merged" or "red" |
| Next goes | #439 when #429 has merged. #393 slice 1 (`cae7b00` plus the merge of `main`) when `dev-codex` mails the verdict of `ux-review`: it may run beside the others. #435 after its "held by hand" part and a short re-check |
| Lanes | the lead moved #368 to lane C (`dev-codex-3`, branch `wip/368-local-engine`; the remote `wip/368` is the old pull request #381). Lane B (`dev-codex-2`) plans #396 slice 2 (API 15): its plan comes to the planner, it touches the wire. #368 lands before #396 slice 2 |
| Caught on 2 Dec | #435 at `23072f1` had deleted 62 test cases in `ui/src/kit.test.mjs` (fixed at `f82d1ee`). Worth a look at the test numstat of every sha: `git diff --numstat origin/main...origin/wip/N -- '*test*' '*spec*'` |
| #396 slice 2 | plan at `d697cc1` on `wip/396` reviewed (mail 523): the three questions answered A, A, A. Four gaps: a choice must say what it does (colour, split colour, gobo picture: the model keeps them, `fixture-library/src/model.rs:269-310`), the wire field `head` becomes `cell`, what a run compares, the byte of a fixed choice. Round 2 (`887b3fd`) closed all four: plan ok (mail to `dev-codex-2`), code may start. The sha comes to the planner before landing: read the wire types and the generated `ui/src/engine-api.ts` |

## Added 2 Dec, 06:40: an hour lost to the engine slot

| | |
|---|---|
| What happened | no landing moved for an hour after #416 merged, although #398 and #429 had the go. One run of `dev-codex-3` (`engine-slot cargo test -p engine-server --test process --test api`, for #368) held the machine's one engine slot: the wrapper holds the lock, and each engine that the tests start waits for the same lock. Every verify of every lane waited behind it |
| How to see it | `cat /tmp/bossylights-engine.slot` gives the holder's pid, `ps -o pid,etime,command -p <pid>` says who and for how long. A healthy slot changes hands every few seconds |
| Rule | the planner does not stop another agent's process: mail the owner of the run with the pid, and the lead |
| State | slot free since 06:38. The goes for #398 (`8bd1a9d`) and #429 (`f8c4f3c`) stand, their verifies run. #393 slice 1 has "land after fixes" from `ux-review` (one blocking defect) and still has to merge `main` |

## Added 2 Dec, morning: state at about 07:30

| | |
|---|---|
| In flight | #445 (#398 at `b6dfbb0`: red twice, a Linux-only lint and 7 shell mutants, both fixed, 7 pins in `.cargo/mutants.toml` reported to the lead) and #446 (#429), side by side |
| Next goes | #439 when #446 has merged, then #435 (`34630f4`, verdict land). #368 (`4b3520d`, verdict land) when #445 has merged and `dev-codex-3` mails the sha with `main` merged in. #393 slice 1: `ux-review` said "land after fixes" for `cae7b00`; wait for the new sha and verdict |
| #396 slice 2 | built at `0c026ec`. The planner read the wire types and `ui/src/engine-api.ts`: no objection to the message. The one fix asked is in at `e8b5522` (`guarded()` asks the declared group). No objection left. It waits for the verdict of `ux-review` and lands after #368, #393 slice 1 and #398: at its go it merges `main` and flips the Eurolite row to five colour parts |
| Watch | the generated `Cell` type and the UI's own `Cell` (behaviour table) will meet in #397 |

## Added 2 Dec, about 08:30

| | |
|---|---|
| Landed since | #429 (`89f8d2d`, pull request #446) and #398 slices 1, 2, 5 and the shell half of 6 (`684943f`, pull request #445). Eight landings on 2 Dec |
| In flight, side by side | #447 (#439 at `ab714d6`, lane D) and #448 (#368 at `c332874`, lane C: about an hour of `engine-server` mutants, nothing pushes to it) |
| Next goes | #435 to `dev-ux` when #447 has merged (it has #429 merged in at `3286933`; ask for the test numstat again after the next merge). #393 slice 1 (`7ed50f0`) to `dev-codex` when it mails the verdict of round 2: it may land beside the others. #396 slice 2 (`e8b5522`) to `dev-codex-2` after #448 and #393 slice 1 have merged and its verifier says land |
| After #448 | #398 slices 3 and 4 may start (`dev-codex-3`), #415 slice b is free of #368 (still not given), the old pull requests #379 to #382 and #385 can be closed by the lead |

## Added 2 Dec, about 09:15

| | |
|---|---|
| Landed since | #439 (`259bb74`, pull request #447). Nine landings on 2 Dec |
| In flight, side by side | #448 (#368 at `c332874`, lane C), #450 (#393 slice 1 at `07223db`, lane A), #449 (#435 at `e46f9b9`, lane D). No watch runs: each builder mails "merged" or "red" |
| Learned | `npm run land` asks for `main` in the branch at the moment of landing: a go always means "merge `main`, verify, land", also when no file is shared. Once the pull request is open, `main` may move under it (branch protection is not strict) |
| Next goes | #396 slice 2 (`e8b5522`, lane B) when #448 and #450 have merged and `ux-review` says land. Lane D got its next four tickets (#428, #430, #431, #377; then #432): their plans come to the planner |
| After #448 | #398 slices 3 and 4 may start, #415 slice b is free of #368 |
