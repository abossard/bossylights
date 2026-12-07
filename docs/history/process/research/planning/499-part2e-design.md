# #499 part 2e: the Proof tab of the cockpit

Floor for the section of part 2e in `plans/499.md`. Written 3 Dec, 02:10 UTC, by planner session 15. Read on `wip/499` at `3547f047`.

Why: the owner chose A on 2 Dec ("the proof table in a cockpit tab") and said "including UI tests, screenshots". The page on the branch `proof` has the tables. The cockpit has no Proof tab. No part of #499 built it (the lead, mail 394).

```mermaid
flowchart LR
  B["branch proof<br/>proof.json, evidence/"] --> S["npm run proof:cockpit<br/>on the desk of the lead"]
  A["artifact of the run<br/>proof-screenshots"] --> S
  S --> F["test-results/cockpit/proof-tab.json<br/>one file: the tab as HTML, each picture as data"]
  F --> P["the lead: one publish_files call<br/>index.html stays"]
  P --> T["cockpit, tab Proof<br/>the page gets the file and shows it"]
```

## Facts

| Fact | Where |
|---|---|
| The cockpit is one file, `index.html`, with the capabilities `db` and `user`. Four tabs (`VIEWS`), each a `section.view`. One click handler for each `button`. No copy of the page is in git | `read_artifact`, version `1796207819-2ebd`; the lead, mails 398, 399 |
| A cockpit page loads its own files by a relative path, and pictures as `data:`. It gets nothing from another host | the guide of the artifact server, topic "pages" |
| The lead has `publish_files`, `edit_version`, `get_artifact`. `ArtifactData` is gone | mail 398 |
| `publish_files` refuses a file outside the working folder | its description |
| `proof.json` holds `rows[]` (`id`, `text`, `engine`, `app`, `pictures`, `evidence`, `catalog`, `light`), `rules[]` (`rule`, `checks`, `seenRed`, `open`), `pictures` (`of`, `sha`, `url`, `artifact`, `tests[]` with `file`, `name`, `status`, `pictures`, `evidence`, `why`), and `of`, `sha`, `result`, `url` | `scripts/proof.mjs`, `data` |
| The artifact `proof-screenshots` holds the content of `test-results`: each path of `proof.json` is a path below its root | `.github/workflows/ci.yml:49-58`; the download of run 47012381367 |
| The 30 pictures of that run are 595 KB together, the largest is 139 KB | the same download |
| The texts are on the branch `proof`, in `evidence/` | part 2d, S45 |

## Trial (3 Dec, on a scratch artifact, slug `a5fd9fc6`)

| # | Question | Answer |
|---|---|---|
| T1 | Does `publish_files` in patch mode add a file to an artifact that was published as one document? | yes. `own_file_count` went from 1 to 4, `index.html` kept its hash |
| T2 | Does the server change a file that is stored beside the page? | no. `part.html` and `part.txt` have the hash of the local file |
| T3 | Does the page show a fetched file in the frame of claude.ai? | **not seen.** No agent opens claude.ai in a browser. The guide says it for `.json` and `.csv`. So the file is `.json`, and the tab says in plain words when it cannot get it (L2) |

## Decisions

| # | Question | Decision | Why |
|---|---|---|---|
| E1 | Who makes the HTML of the tab | a calculation in the repo: `tab(data, texts)` in the new file `scripts/proof-tab.mjs`. The cockpit page only shows it | the tables of `scripts/proof-tab.test.mjs` check it in `npm test`. Code in the artifact has no test and is in no commit |
| E2 | One data shape | the calculation reads `proof.json` of the branch as it is. No second shape, no collection in the database of the cockpit | agreed with the lead (mails 395, 396) |
| E3 | How many files the lead uploads | one: `proof-tab.json` = `{ "html": "...", "pictures": { "<path>": "data:image/png;base64,..." } }` | one call with one file. The table and its pictures are of one run, always. No old picture stays in the artifact. Under 1.5 MB. The guide names `.json` as a file that a page fetches |
| E4 | A picture that two rows show | the HTML holds `<img data-pic="<path>">`, the page sets `src` from `pictures` | each picture is in the file once |
| E5 | Who runs the upload, and when | the lead, after the run of `main` pushed the branch `proof`: `npm run proof:cockpit`, then one `publish_files` call with the path that the script prints | owner choice A. A workflow has no login for claude.ai |
| E6 | Where the script writes | `test-results/cockpit/` of the checkout (ignored by git): `proof-tab.json`, and `download/` for the artifact | `publish_files` refuses a file outside the working folder |
| E7 | Which pictures | those of the run that `pictures.url` names: `gh run download <id> -n <pictures.artifact>`. Only the files that `proof.json` names go into the file | a red run keeps the pictures of the last run that passed (U1 to U6) |
| E8 | The change of the cockpit page | once, by the planner, with `edit_version`: the tab link, an empty section, `'proof'` in `VIEWS`, a loader of 12 lines, one branch in the click handler. The style of the tab is in the HTML of the file | `lead.md` says "never republish the page": this is the one planned exception, and the lead agreed (mail 396). A later change of the look needs no change of the page |
| E9 | What is green | nothing yet. A level with a test shows the amber lamp and "not proven". Part 3 (the plant run) adds `rows[].proven`, and `tab` makes the lamp green then | as the page of the branch: "bytes not proven" |
| E10 | Which rows count as "end to end" | one calculation `kindOf(endToEnd, control)` in `scripts/proof.mjs`. `table` and `tab` use it | the first line of the page and the numbers of the tab must be equal |
| E11 | The filter | four radio buttons with labels in the HTML of the file, and CSS (`#pf-none:checked ~ .scroll tr:not(.k-none)`). No script | it works with the keyboard, and the page needs no code for it |
| E12 | A click on a picture | each picture is a `button.shot`. The click handler of the page sets `aria-pressed`, CSS shows it large | the page has one click handler for buttons |
| E13 | A text (the trace) | its first 15 lines in a `details`, and a link to the file on the branch `proof` at GitHub | as the page of the branch (X1 to X5) |
| E14 | The local copy `.claude/decisions/cockpit.html` | the planner writes the new page into it after the edit | the lead's copy (mail 399), not in git |

## What the tab shows

| Part | Content |
|---|---|
| First line | "`main` at `46efc9e0`. Each test in the proof table passed in this run." with the link. A run that did not pass: the red line of the page of the branch |
| Numbers | rows, with an end-to-end test, with only a test of the control, with no test, app tests with a picture |
| Filter | All, End to end, Control only, No test, each with its count |
| Proof table | What you get (text, id below), Engine, App, Controls, Real light, Pictures. A level cell: lamp, "2 tests, not proven" and the names in a `details`, or a hollow lamp and "no test". Pictures: small, a click makes one large |
| Rules of `AGENTS.md` | Rule, Checks, A planted break that turned a check red, What no check covers. Lamp: green with a check and a planted break, hollow with no check. Text between backticks shows as code |
| App tests with no picture | the line "Pictures of `main` at ...", "25 of 29 app tests have a picture, 1 has a text", and one line for each test with no picture: the test and the reason |

## State rows

`tab(data, texts)` (tables in `scripts/proof-tab.test.mjs`):

| # | Input | Result |
|---|---|---|
| H1 | `result: "success"` | the first line names the commit and links the run |
| H2 | `result: "failure"` | the first line says that `npm test` did not pass, in the class `bad` |
| H3 | a row with engine and app tests | class `k-e2e`, two amber lamps, the names of the tests in `details` |
| H4 | a row with only catalog tests | class `k-control`, "3 tests, not proven" in Controls, "no test" in Engine and App |
| H5 | a row with no test | class `k-none`, three hollow lamps |
| H6 | a row with 2 pictures | two `button.shot`, each `img` has `data-pic` and an `alt` with the name of its test |
| H7 | a row with a text that `texts` holds | a `details` with the first 15 lines, the count of the other lines, a link to the file |
| H8 | a row text, a test name or a rule with `<`, `&`, `"` | escaped in the text and in each attribute |
| H9 | a rule with `` `docs/coding.md` `` | `<code>docs/coding.md</code>` |
| H10 | a rule with no check | hollow lamp, "no check" |
| H11 | `pictures: null` | "This page has no pictures: no run that passed brought them here." No `img` |
| H12 | a test with `status: "skipped"`, one with `why`, one with no result | "skipped", the reason, "no result in this run" |
| H13 | a `proof.json` of an older page (no `evidence`, no `why`) | read as no text and no reason |
| H14 | the counts | equal to the first line of `table` for the same rows (one case with the two calls) |

`named(data)`: the paths that the file must hold: each picture of `rows[]`, once. `missing(named, found)`: the names that the download does not hold.

`npm run proof:cockpit` (the action script `scripts/proof-cockpit.mjs`):

| # | State | Result |
|---|---|---|
| C1 | the branch has `proof.json`, the artifact has each picture | writes `test-results/cockpit/proof-tab.json`. Prints the commit, the run, the counts, the size and the absolute path. Exit 0 |
| C2 | no branch `proof`, or no `proof.json` on it, or no JSON | one line, exit 1, no file |
| C3 | `pictures` is null | the file with the tables and no picture. Exit 0 |
| C4 | `gh run download` fails (no `gh`, no login, the artifact is too old) | the text of `gh`, exit 1, no file |
| C5 | a picture that `proof.json` names is not in the download | the names, exit 1, no file |
| C6 | a text that `proof.json` names is not on the branch | the names, exit 1, no file |
| C7 | the page is of an older commit than `origin/main` | prints "The page is of `<sha>`, `main` is at `<sha>`: the run of `main` did not push yet." Exit 0: the lead decides |

An older `proof-tab.json` is removed at the start, so "no file" is true after each exit 1.

The loader in the cockpit page:

| # | State | The tab shows |
|---|---|---|
| L1 | the file is there and is JSON with `html` | the HTML. Each `img[data-pic]` gets its picture |
| L2 | no file, no answer, or no JSON | "The proof table is not on this page yet. The lead adds it after a merge to main." |
| L3 | a click on a picture | the picture large, a second click small |

## Files

| File | Change |
|---|---|
| `scripts/proof-tab.mjs` | new: `tab`, `named`, `missing`, `file` (the JSON text). Calculations |
| `scripts/proof-tab.test.mjs` | new: the tables H1 to H14, `named`, `missing` |
| `scripts/proof-cockpit.mjs` | new: the action script, C1 to C7 |
| `scripts/proof.mjs` | `kindOf`, used by `table` |
| `scripts/proof.test.mjs` | the table of `kindOf` |
| `package.json` | `"proof:cockpit": "node scripts/proof-cockpit.mjs"` |
| `docs/agents/lead.md` | the Cockpit section: the row for the proof file with the command and the call, "never republish `index.html`", `ArtifactData` becomes the tools of today (the lead confirms the words) |
| `plans/499.md` | the section of part 2e |
| the cockpit artifact | once: `edit_version`. Not in git |

## Expected answers, from outside the code

| What | From |
|---|---|
| The counts of the tab | the first line of `README.md` on the branch `proof` for the same commit (made by `table` in CI) |
| "25 of 29 app tests have a picture, 1 has a text" | the page of the first run of `main` after #555 |
| The pictures | the bytes of the PNG files of the artifact: `base64 -d` of one value of `pictures` has the sha256 of its file |
| The page with the tab | a trial before the edit: the page of the artifact with the same edits, a stand-in for `claude.use`, a local server, Playwright. It checks L1 to L3, the filter, and that the four old tabs still show |

## Risks

| Risk | Answer |
|---|---|
| T3: the frame of claude.ai does not give the file to `fetch` | L2 shows a plain line, the other tabs are not touched. Then the HTML goes into the page with `edit_version` at each upload, and `lead.md` says so. The owner sees it first at about 07:00 UTC |
| The edit breaks the cockpit | the local trial runs the edited page first. `edit_version` publishes nothing when one edit does not apply. The old version is in the history of the artifact |
| The lead forgets the upload | the tab names its commit in the first line. `lead.md` has it in the row "a PR merged" |
| Part 3 changes `proof.json` | new keys only (told to the lead, mail 387). `tab` reads `rows[].proven` then |

## Not in this part

| | |
|---|---|
| "You tried it" as a button of the tab | part 4 decides who writes `tried.json` |
| The source of the cockpit page in git | not asked. The artifact is the truth (the lead) |

## The plan check (3 Dec, 02:05 UTC): 13 gaps. This section wins over the text above

Report: `crew/reports/499-part2e-plan-check.md`. The code on the local branch `wip/499` has each answer.

| # | Gap | Answer |
|---|---|---|
| 1 | T3 is not seen, and a `<style>` that the page gets with `innerHTML` is not seen under the real policy | the style is in the cockpit page, not in the file (E8 changes). L2 has two rows: "no file" (status 404) and "could not get it (the reason). Tell the lead". The trial serves the policy as the guide describes it. The owner sees T3 first: the lead reads the tab line when the owner is back |
| 2 | A green lamp for a rule comes from a cell that a person wrote | no green lamp. A rule with a check is amber: "An agent planted the break by hand. No run plants it again" |
| 3 | The loader has no place | once at the start, outside `renderAll`, with `cache: "no-store"`. The Proof tab shows with no answer of the database (L4). The branch "There is no state yet" hides each tab: it cannot occur, the cockpit has state |
| 4 | The filter must not hide the head, and the style must not touch the old tabs | `tbody tr`, each selector starts with `.proof`. The trial counts the head rows for each filter |
| 5 | Rows for `cancelled`, older pictures, an app test with no picture, a text with `<`, `of` with backticks | cases in `scripts/proof-tab.test.mjs`. Older pictures: a line after the first line names their commit |
| 6 | The script: an old `download/`, the fetch, a size limit, a second upload of one path, the path in the artifact | the folder is made new each time. The head comment names the fetch. No limit: the script prints the size, 708 KB today, the tool takes 32 MiB. T4: a second `publish_files` of one path gives the new hash, the file count stays. The path is `proof-tab.json` beside `index.html` |
| 7 | The link of the run names no attempt | `gh run download <id>` gets the artifact of the last attempt. The job `proof-page` needs `test`, so a new attempt of `test` writes the page again. The page and the artifact are of the same attempt. C5 stops on a name that is not there. No change of `PROOF_RUN` |
| 8 | The count test compares `kindOf` with itself | the first line of `table` is written by hand in the test. The trial of the real page gave 91, 23, 18, 50: the numbers of `README.md` of run 47007650201, made before `kindOf` |
| 9 | No column "seen red at", no stale state of "you tried it" | part 3 and part 4 add them to `proof.json`, to the page of the branch and to `tab` in their own pull requests. A column with no data is not shown before |
| 10 | The link of a text names the branch | it names the commit of the branch that the script read: `tab(data, texts, commit)` |
| 11 | No row list, no seen red, the loader is in no commit | both are in the plan section. The edits and the trial script are in `research/planning/499-part2e/` |
| 12 | Nothing starts the upload | `lead.md`: after a merge, `gh run watch <run of main> --exit-status && npm run proof:cockpit` in the background |
| 13 | `TEXT_LINES` is not exported | exported. `headOf`, `noPicture`, `pictureCount` are shared too |

Trial of the edited page (3 Dec, Chromium, `research/planning/499-part2e/trial.mjs`): 91 rows, the filter gives 23, 18, 50 and keeps the head, 20 of 20 pictures draw, a click makes one 640 wide, 14 rules, no green lamp, the four old tabs show, no error in the console, no sideways scroll at 1280 and at 390. L2 with status 404, status 500 and a text that is no JSON. L4 with a database that does not answer.

## The code check (3 Dec, 02:15 UTC): MERGE AFTER CHANGES, each change is in `421a0966`

Report: `crew/reports/499-part2e-check.md`. The real bug: the filter style hid the rows of the rules table and of the table of tests with no picture. The style now names the rows of the proof table by their class (`tr.k-e2e`, `tr.k-control`, `tr.k-none`), and the trial counts the rows of each of the three tables. The count of the catalog tests is escaped. The lines of SC2 and SC5 to SC7 come from calculations with tables (`parsed`, `places`, `lostTexts`, `pictureProblems`, `lostPictures`). A picture path that goes up or starts at the root stops the script. The folder is removed at each exit 1. `lead.md` says how to get the run, and keeps its words about `ArtifactData`.
