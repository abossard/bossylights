# #499 part 2d: a picture of the real app window

Floor for the section of part 2d in `plans/499.md`. Written 3 Dec, 00:40 UTC, by planner session 13. Not checked by Opus yet. No code yet.

Why: the owner said "each app-level row keeps the screenshot of its last green run". Part 2c gives a picture to 17 of 29 app tests. The other 12 have no page in Chromium. The lead ordered this part (mail 384): Linux runner, the window visible on a virtual display, a capture of the real window. #499 closes only with it.

```mermaid
flowchart LR
  S["shell test on the Linux runner<br/>window not hidden"] --> K["kill of a shell that still runs<br/>capture the display first"]
  K --> T["ImageMagick: import, trim<br/>one PNG in the output folder"]
  T --> A["testInfo.attach<br/>name: screenshot"]
  A --> R["results.json<br/>part 2c reads it, no change"]
```

## Facts (read on `wip/499` at `aa0f5cae`)

| Fact | Where |
|---|---|
| `BOSSYLIGHTS_HIDDEN_WINDOW` (debug build only, the value is not read): `visible(false)`, `focused(false)`, no throttle of the page. No Linux code of its own | `shell/src/main.rs:249-254`, `:206-218`, `:120-130` |
| The window: 640 x 420, title "Bossylights", made once in `setup` | `shell/src/main.rs:120-125` |
| `startShell` sets `BOSSYLIGHTS_HIDDEN_WINDOW: "1"` unless the test gives another value. `started` holds each shell. `afterEach` kills each shell of `started` | `e2e/shell.spec.ts:96`, `:109-119`, `:162-171` |
| A shell still runs at the end of the body in 4 tests (lines 271, 302, 499, 550). 5 calls kill it in `finally` (481, 517 x2, 584 x2). 389 (x2): the page closes the window, the app ends itself. 173 starts no shell | read by an Explore agent, 3 Dec |
| Only 584 names the hidden flag: `"1"` expects `visibility: "hidden"`, `undefined` expects `visible`. The second runs only in CI. On Linux the focus is not compared (no window manager) | `e2e/shell.spec.ts:580-592` |
| On Linux, a start with no flag differs from a test start only in `visible`, `focused` and the throttle of a hidden page | `shell/src/main.rs:206-218` |
| CI: `xvfb-run -a npm test`, no screen size given. No capture tool is installed, none is used in the repository | `.github/workflows/ci.yml:42-44` |
| "A hidden web view does not draw" was seen on macOS only. Nobody tried Linux with Xvfb | `docs/spikes/hidden-window.md:37` |
| No test uses `testInfo.attach`. Part 2c reads each attachment with the name `screenshot` and a path below `test-results` | `scripts/proof.mjs`, `results` |

## Decisions

| # | Question | Decision | Why |
|---|---|---|---|
| W1 | How the window becomes visible | on the Linux runner (`process.platform === "linux" && process.env.CI`), `startShell` does not set the hidden flag when the test does not name it. No change of the shell | on Linux the start of a person differs only in `visible` and `focused`. The run that gives the verdict is the run that gives the picture: no second run. The Linux run then tests the start that a person gets. macOS and each desk keep the hidden window (#316) |
| W2 | When | in `kill(child)`, before the signal, for a child of `started` that still runs | each test ends with a kill of its shells (`finally` or `afterEach`). A test with two shells gets two pictures |
| W3 | What | the display, cut to the window: `import -window root` then `convert -trim +repage` (ImageMagick). The file goes to `testInfo.outputPath("window-<n>.png")` and `testInfo.attach("screenshot", { path, contentType: "image/png" })` | no window manager: the window is the one thing on a black display. `-trim` removes the black border. Part 2c reads the attachment with no change |
| W4 | A capture with one colour (the window did not draw yet, or it is hidden) | no attachment. The test does not fail | a picture is evidence to look at, not the verdict (owner). A test must not fail because the page was slow to draw (#413) |
| W5 | The tool is not there or ends with an error | the test fails with the text of the tool | a fault of the setup must be loud. It cannot come from load |
| W6 | The screen | `xvfb-run -a -s "-screen 0 1280x800x24" npm test` | the default size is not stated in the workflow today |
| W7 | The tool | `imagemagick` in the apt line of the Linux job (`--no-install-recommends`) | `import` captures, `convert -trim` cuts, `identify -format %k` counts the colours |
| W8 | The text of the page | "A picture shows the page in Chromium, or the app window on the Linux runner." The count comes from the data | part 2c says "No picture shows the app window" |
| W9 | New file | `e2e/window-picture.ts`: one action `windowPicture(testInfo, n)`. `shell.spec.ts` calls it from `kill` | new code in a new file, one line to wire it |

## State rows

`kill(child)` on the Linux runner:

| # | The child | The capture | Result |
|---|---|---|---|
| P1 | a shell that runs, its window is visible and drawn | more than one colour | one attachment `screenshot`, then the kill |
| P2 | a shell that runs, started with the hidden flag `"1"` (584, first run) | one colour | no attachment, then the kill |
| P3 | a shell that runs, the page did not draw yet | one colour | no attachment, then the kill |
| P4 | a shell that ended (389: the page closed the window; 499: the second shell) | none | the kill does nothing, as today |
| P5 | a child that is no shell (an engine) | none | the kill, as today |
| P6 | `import`, `convert` or `identify` ends with an error | | the test fails with the text of the tool |

`kill(child)` on macOS and on a desk: P7, no capture, as today.

`startShell(address, env)`:

| # | Where | `env` names the hidden flag | The flag of the child |
|---|---|---|---|
| H1 | Linux runner | no | not set: the window is visible |
| H2 | Linux runner | `"1"` or `undefined` | as the test says |
| H3 | macOS, a desk | no | `"1"`, as today |
| H4 | macOS, a desk | yes | as the test says |

## Which rows get a picture

| Test (line) | Row | Picture expected |
|---|---|---|
| 173 | `f-project` | 2 from Chromium (part 2c) |
| 271, kill and adopt | `r-outlive` | 2: the first shell, and the shell that adopted the engine |
| 302, fixtures and show | `f-project` | 2 |
| 389 x2, close the window | `r-outlive` | none: the window closes itself before a kill. The row has the pictures of 271 |
| 481, the window shows the engine | `f-shell` | 1 |
| 499, a second shell | `f-shell` | 1: the first shell |
| 517 x2, the port is taken | `f-shell` | 1 each |
| 550, an engine that ends at start | `f-shell` | 1, if the page drew |
| 584 x2 | `f-shell` | the hidden run: none (P2). The visible run: 1 |
| `trace.spec.ts:57` | `f-trace` | no picture: the test has no window and no page, it runs `npm run trace`. **The lead decided (mail 388): the trace text is the evidence of this row.** The page shows the first lines of the log file of the last green run and a link to the whole file. See "The trace text" below |

After this part, each row with an app test has a picture, and `f-trace` has its text.

## The trace text (lead, mail 388)

| # | Question | Decision | Why |
|---|---|---|---|
| X1 | How the page job gets the file | `e2e/trace.spec.ts` attaches the trace file that the test made: `testInfo.attach("evidence", { path, contentType: "text/plain" })`. The upload step of the Linux job takes `test-results/**/*.txt` too (read the name that Playwright gives the copy: it must end in `.txt`, or the pattern follows the real name) | the same road as the pictures: the results file names it |
| X2 | Where the whole file is | on the branch `proof`: `evidence/<file of the test>-<name of the test, as a slug>.txt`. The page script copies it from `test-results` into the folder of the page. A text file is small: the branch does not grow as with PNG files (S23 is about pictures) | "a link to the whole file": an artifact has no link to one file. Read the size of a real trace file first; more than 100 kB: only the first 200 lines go to the branch, and the page says so |
| X3 | What the page shows | in the section of the pictures, the line of the test says: `text: [evidence/….txt](evidence/….txt)`. Below the table, for each test with a text: its name, the first 15 lines in a code block, and the link | "its first lines and a link to the whole file" |
| X4 | `proof.json` | each test of `pictures.tests` gets `evidence: [path]` (new key, empty for the others). `rows[].evidence`: the paths of the row's app tests | the cockpit shows it beside the row |
| X5 | A red run | as the pictures: the page keeps the `evidence` of the last run that passed, and the files of the branch stay (U2) | one rule for both |

State rows to write: `results` (an attachment `evidence` with a path below the folder; one outside; a test with a picture and a text), `evidenceFile(test)` (the slug: spaces, `:`, `/`, two tests with one name in two files), `firstLines(text, n)` (fewer lines than n; exactly n; more, with a line that says how many more; a text with a code fence in it), `picturesTable` (the cell with a text; the blocks below the table), `data` (X4). The copy into the folder is in the action `proof-page.mjs`.

## Expected answers

| Claim | Source outside the code |
|---|---|
| WebKitGTK draws into Xvfb | not known. The run of the pull request is the trial: download the artifact and look at each `window-*.png` before the merge. If each is one colour: try `WEBKIT_DISABLE_COMPOSITING_MODE=1` and then `WEBKIT_DISABLE_DMABUF_RENDERER=1` in the environment of the child, on the Linux runner only |
| `import -window root` captures an Xvfb display with no window manager | ImageMagick documentation of `import`; the same trial |
| `testInfo.attach` with a `path` puts the file into the results file with that name | Playwright documentation, `TestInfo.attach` |
| The Linux tests pass with a visible window | the run of the pull request |

## Files

| File | Change |
|---|---|
| `e2e/window-picture.ts` | new: W3 to W5 |
| `e2e/shell.spec.ts` | `startShell` (H1 to H4), `kill` (one line) |
| `.github/workflows/ci.yml` | `imagemagick` in the apt line, the screen size (W6), the pattern for the text file (X1) |
| `scripts/proof.mjs`, `scripts/proof.test.mjs` | the sentence of W8; the trace text (X1 to X5) |
| `e2e/trace.spec.ts` | one `testInfo.attach` (X1) |
| `scripts/proof-page.mjs`, `scripts/proof-read.mjs` | the copy of the text file into the page folder (X2) |
| `plans/499.md` | the section, and S31 of part 2c |

## How to merge it safely

1. Push after part 2c merged. Run `land`: the pull request starts CI with auto-merge on.
2. When the Linux job ends (about 13 minutes, the macOS job takes about 22): `gh run download <run> -n proof-screenshots`, and look at each `shell/**/window-*.png` with the Read tool.
3. If a picture is wrong or each is missing: `gh pr merge <n> --disable-auto` first. Then correct, push, verify, land again.

## Risks

| Risk | What to do |
|---|---|
| The web view does not draw under Xvfb | the two environment values above. If none helps: the page says "none" for these tests, and the lead decides |
| A visible window changes a Linux test | the pull request run shows it. Fallback: a third start state in the shell (`visible`, no focus, no throttle), with its row in the table of `showing()` and its name in `scripts/release-shell.mjs` `DEBUG_ONLY` |
| The window is not at the corner, or two windows are up | `-trim` cuts to what is not black. Two windows give one picture with both |
| `xvfb-run -s` changes a Playwright test | Chromium runs with no display. Read the run |

## The plan check (Opus, 3 Dec): 9 gaps, to take into the section before code

Report: `.claude/decisions/crew/reports/499-part2d-plan-check.md`. The decisions above are NOT corrected yet: this table wins where it differs.

| # | Decision | Gap | Change |
|---|---|---|---|
| 1 | W1, H1 | a shell with no `BOSSYLIGHTS_UI` loads the dev address `127.0.0.1:5174` in a debug build (`shell/src/main.rs:302`, `shell/tauri.conf.json:8`). CI serves nothing there: the window shows an error page of WebKit, and the capture would keep it (tests 271, 302, 499, 517, 550) | on the Linux runner `startShell` sets `BOSSYLIGHTS_UI` to the vite address (`UI` of `e2e/ports.ts`) when the test does not set it. Test 481 shows that this page connects. The plan says what a right picture shows |
| 2 | W2, P5 | `started` holds engines too (lines 186, 394) | `startShell` records each shell and whether its window is hidden. `kill` captures only a shell with a visible window |
| 3 | W5, P6 | a throw in `kill` stops the loop of `afterEach`: children stay, the engine gets no Stop (#317). In the `finally` blocks the close calls after it do not run | kill first, always. Throw the capture error after the teardown. So the capture comes before the signal, and its error is kept and thrown at the end |
| 4 | the hang guard | `execFileSync` blocks the timers of `hangAt` (#334), and a limit of its own breaks `e2e/shell.spec.ts:21` and `docs/coding.md:158` | async `execFile`, raced with `inTime`, no limit of its own |
| 5 | W3, W4 | the count of colours: on the whole display, a white window that did not draw gives 2 colours. `-trim` on a black image only warns | `import -window Bossylights` (capture the window by its name, no trim), then count the colours of that image. Or `-border 1 -trim` and count the cut image |
| 6 | W8 | "none: the run gave no picture" gives no reason for 389 (the window closes itself) and for the trace test | each test gives its reason as data: an annotation that `results()` reads, with rows in the R and T tables. For the trace test the lead decided: its text is its evidence (mail 388, "The trace text" above) |
| 7 | the table of pictures | the second shells of 271 and 302, and 499 and 550: under load the page may not have drawn | write "1 if the page drew, else none". No wait for the page to draw |
| 8 | W6 | the default of `xvfb-run` is `1280x1024x24` (fairly sure) | keep the size only to state it |
| 9 | W3 | `attach` with a `path` copies the file to `attachments/screenshot-<sha1>.png`: each picture is in the artifact twice, and the look at `window-*.png` reads the wrong file | attach the bytes as `body`, or remove the first file after the attach |

True by the check: on Linux the start differs only in visible, focused and throttle. `CI=true` on a GitHub runner. `test.info()` works in `afterEach` and in a `finally`. `results()` lists the attachment. The package `imagemagick` gives `import`, `convert`, `identify`, and its policy blocks none. Not known without a run on Linux: that WebKitGTK draws into Xvfb (the checker: about 60 percent; else `WEBKIT_DISABLE_DMABUF_RENDERER=1`, then `WEBKIT_DISABLE_COMPOSITING_MODE=1`). The CI test "a window a person starts: visible" shows that the window is on the display and the page runs, not that it draws.
