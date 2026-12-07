# #426 cut into tickets

Planner, 2 Dec. The audit (`research/ux-catalog/REPORT.md`) was checked against `main` at `c9a6820` before the cut: three read-only checks, every claim opened in the code. Line numbers below are at `c9a6820`.

```mermaid
flowchart LR
  G["#416 landed"] --> W1
  subgraph W1["Wave 1: small"]
    direction TB
    T1["1 Now strip"] --> T2["2 Off says why once"] --> T3["3 Keyboard gaps"] --> T4["4 Catalog pages"] --> T5["5 Fonts (#377)"]
  end
  W1 --> W2
  subgraph W2["Wave 2: off and offline"]
    direction TB
    T6["6 Off controls<br/>can be reached"] --> T7["7 Top bar<br/>at 1,024 px"]
  end
  W2 --> W3
  subgraph W3["Wave 3: the rows"]
    direction TB
    T8["8 Rename"] --> T9["9 Fader"] --> T10["10 Removed and<br/>change notes"]
  end
  W3 --> W4
  subgraph W4["Wave 4: look and teaching"]
    direction TB
    T11["11 Contrast"] --> T12["12 Home"] --> T13["13 Window closed"] --> T14["14 Refusal part"] --> T15["15 Blackout held"]
  end
```

## The list

15 tickets: 14 new children of #426 (opened on 2 Dec as #428 to #441, each with its blockers set) and the open #377. All `ready-for-agent`. Order as the lead gave it.

| # | Title | From | Size | Changes the real app | Waits for |
|---|---|---|---|---|---|
| 1 | #428 The Now strip shows the whole song title. **Landed on 2 Dec as `91ff58d`** | F04 | S | no | #416 landed |
| 2 | #429 A control that is off says why once. **Landed on 2 Dec as `89f8d2d`** | F05 | S | no | nothing |
| 3 | #430 Keyboard and screen reader: five small gaps in the kit. **Landed on 2 Dec as `d343b48`** | F08 | S | no | ticket 2 |
| 4 | #431 Catalog pages: refusals and menus get a style, the trouble lamp, the DJ lamp, the rating label. **Landed on 2 Dec as `f80b77b`** | F09 | S | no | #416 landed |
| 5 | #377 no font comes from the internet. **Landed on 2 Dec as `0d445d7`** | F09 | S | yes, the fonts | nothing |
| 6 | #432 An off control can be reached by keyboard and says why | Q4, F08 | M | **yes**: Blackout, pads | #416 landed, tickets 2 and 3 |
| 7 | #433 The top bar fits 1,024 px, and "Engine not connected" is said once | Q1, F03 | M | no | ticket 6 |
| 8 | #434 Kit kinds renamed: `Item.channel` and `Picker.choices` | Q2 | S | no | a quiet moment on the rows |
| 9 | #435 A fader moves by drag, wheel and touch. A tap does not jump. **Landed on 2 Dec as `d147bc9`**: the wheel moves a fader only while it has the focus | Q3, F07 | M | no | nothing |
| 10 | #436 Removed controls leave the catalog, change notes become the spec | Q5 | M | no | #416 landed, ticket 8 |
| 11 | #437 Edges and marks that read in a dark booth, also for colour-blind eyes | F06 | M | **yes**: the look of buttons and pads | tickets 3 and 9 |
| 12 | #438 Home shows how Bossylights reads, the sidebar folds | F01 | M | no | #416 landed, tickets 8 and 10 |
| 13 | #439 "Window closed" is one line, not 225 empty frames. **Landed on 2 Dec as `259bb74`** (224 pages: #416 removed one row) | F10 | S | no | nothing |
| 14 | #440 One kit part shows a refusal, in the app and in the catalog | F10, F02 | M | **yes**: three places | #416 landed, tickets 4 and 6 |
| 15 | #441 The catalog shows every control while Blackout is held | F10 | M | no | ticket 10 |

F02 gets no ticket of its own: see "F02, part by part".

## What the check changed

| The audit says | The code says | So |
|---|---|---|
| 22 engine commands are missing from the catalog | fixed by #396 slice 1 (`c9a6820`): a test requires that every engine command is linked or listed (`ui/src/controls.test.mjs:185-197`) | no ticket |
| The top bar is 1,785 px wide | true in the catalog. The app has no top bar yet (`ui/src/main.tsx:20-33`) | ticket 7 changes the catalog's spec only |
| The catalog says 64 universes, the owner said 1,024 | the engine says 64 too (`crates/engine-core/src/channel.rs:12`), and a test ties the two (`ui/src/catalog.test.mjs:411-415`) | that is #255, not a catalog ticket |
| An "off" lamp is dashed and blurs at 12 px | a Status lamp that is off is drawn as a solid ring, like "ready": the rule looks for the fill on the wrong element (`ui/src/kit/Status.tsx:36, 39`, `kit.css:61-62`). `DESIGN.md:244` specifies a dashed ring | ticket 3 |
| Removed and changed marks live in `findings.ts` | they are on each row: `first: remove(...)`, `change(...)` (`ui/src/controls/spec.ts:79-81, 117`) | ticket 10 edits the rows |
| 21 texts say "In the mockup" | 13 controls, from 9 places | ticket 10 |
| The sidebar is 239 flat links | 239 links in 26 sections that do not fold. 79 under "Button action" | ticket 12 |
| `Picker.segments` small is 26 px, 30 promised | 30 px with its border, as promised (`kit.css:251-254`) | no defect |
| The pad's "kept" edge is cut off | that state goes with #416 | no ticket |
| The mapped corner square vanishes on white | it is off-white with a 1 px dark outline (`kit.css:57`) | no defect |
| (not in the audit) | the pointer moves a fader in steps of 1 %. A 0 to 255 fader moves 2.5 per step and cannot reach every value (`ui/src/kit/Fader.tsx:31`) | ticket 9 |
| (not in the audit) | the app uses two kit parts only: Button and Pad (`ui/src/PlaybackControls.tsx:5`, `ShowFileControls.tsx:4`) | only tickets 5, 6, 11 and 14 change the real app |

## The tickets

A ticket that changes the real app keeps the rule: an end-to-end test on the real engine that reads the DMX. For the others the catalog and its generated docs are the product: `npm test` and the catalog suite.

After every merge of `main`: `node scripts/write-kit-doc.mjs` and `node scripts/write-controls-doc.mjs`.

### 1. The Now strip shows the whole song title

| | |
|---|---|
| Today | the five marks of the strip (three rows, two decks) share the width in equal parts (`ui/src/kit/kit.css:368`). "Cued: Sunrise, Mira" is cut. The frame "alone" says "nothing held, no song" (`ui/src/catalog/frames.ts:27`) and shows a held look and a cued song (`samples.ts:257-268`) |
| After | an empty row takes little room, the playing and the cued deck take what their title needs. The frame "alone" shows nothing held and no song |
| Check | at 1,024 px the frame "A song plays" shows both titles whole (the text is not wider than its box). The frame "alone" has no held look and no song. Closes the owner's 2 of 5 on `top.now-strip` |
| Files | `kit.css:362-372`, `catalog/samples.ts`, `catalog/catalog.spec.ts:518-542, 894, 1101` |

### 2. A control that is off says why once

| | |
|---|---|
| Today | an off stepper prints its reason in both buttons, and may wrap (`ui/src/kit/Field.tsx:52, 54`, `kit.css:309-311`). An off option of `Picker` tabs or segments shows no reason at all (`Picker.tsx:113` draws it for cards and pictures only) |
| After | the stepper: one reason under the row. Tabs and segments: the reason of an off option once under the group, with the option's name |
| Check | `#/kit/Field`, steps off: the three parts sit on one line (tops within 4 px) and the reason is there once. The same on `#/patch.details.address` in "Engine not connected". A tabs and a segments specimen with one off option shows its reason |
| Files | `kit/Field.tsx:51-55`, `kit/Picker.tsx:100-131`, `kit.css:243-258, 309-311`, `catalog/specimens.tsx`, `catalog/catalog.spec.ts` |
| Also | this ticket commits the audit (lead, 2 Dec): `research/ux-catalog/REPORT.md`, `shots/annotated/` (10 pictures) and the four scripts. Not the raw shots and not the JSON files |

### 3. Keyboard and screen reader: five small gaps in the kit

| | |
|---|---|
| a | A Status lamp that is off looks like one that is ready (see "What the check changed"). Off gets the dashed ring of `DESIGN.md:244`, clear at 12 px, the same on a Button's lamp |
| b | A fader says that it is vertical (`aria-orientation`, `ui/src/kit/Fader.tsx:51-67`). Part 1 of #374 |
| c | A toggle that is "ready" no longer says "pressed": today ready and on both do (`kit/Button.tsx:125`). Pressed means on |
| d | Learn can pick a Fader and an XY with Enter or Space. Today only a pointer picks (`ui/src/catalog/FrameView.tsx:64-69, 112-115`) |
| e | A tab is at least 44 px wide (`kit.css:246`): the universe tabs are 30 px |
| Check | a screenshot of the off lamp differs from the ready lamp inside its 12 px box. Every slider has `aria-orientation="vertical"`. Recording in "ready" has `aria-pressed="false"` (`catalog.spec.ts:400-412` is turned around). In Learn mode Enter on a focused Fader and XY picks it. `dmx.universe` tabs measure 44 px or more |
| Files | `kit/Status.tsx`, `kit/Button.tsx`, `kit/Fader.tsx`, `kit.css:59-62, 72, 246`, `catalog/FrameView.tsx`, `catalog/catalog.spec.ts` |
| Later | #405 rewrites how Learn catches a press. It comes after this |

### 4. Catalog pages: refusals and menus get a style, the trouble lamp, the DJ lamp, the rating label

| | |
|---|---|
| a | "4 of 5" beside the rating stays on one line (`ui/src/catalog/catalog.css:61, 65`, `ReviewBox.tsx:19`) |
| b | seven classes are used and have no rule. Each gets one or goes: `.c-refused` (`FrameView.tsx:136`), `.c-menu`, `.c-menubar` (`Live.tsx:243, 240`), `.c-unsaved` (`ReviewBox.tsx:25`), `.c-homepage`, `.c-copy` (`Home.tsx:20, 133`), `.c-drawing` (`drawings.tsx:89`). A refusal reads as danger |
| c | `top.trouble` gets the red lamp that its own row promises (`compose.ts:21-33`, `Live.tsx:119-131`) |
| d | `top.indicator.dj` gets the states "searching" (orange) and "lost" (red). The owner's 4 of 5: "light can be green. orange or red" (`controls/rows/top.ts`, `compose.ts:24`) |
| e | the Picker page says "Latest, Highest", not "HTP, LTP" (`specimens.tsx:268`) |
| Check | the rating words are one line (24 px high at most) at 1280 px. A refused frame has the danger colour. The frame of `top.trouble` has a lamp. The page of `top.indicator.dj` shows five states. No "HTP" or "LTP" under `ui/src` |
| Files | `catalog/{catalog.css, ReviewBox.tsx, Live.tsx, compose.ts, samples.ts, specimens.tsx}`, `controls/rows/top.ts`, generated docs |
| Not in | "group the eight tags in a page's header": the audit measured no defect |

### 5. #377: no font comes from the internet (open issue, takes F09 part 6)

| | |
|---|---|
| Today | the catalog loads Archivo and Big Shoulders Display from Google (`ui/src/catalog/index.html:8-11`). The app loads no font at all, so it shows a fallback (`kit.css` names the two fonts, no `@font-face` exists under `ui/`) |
| After | the font files are in the repo. The catalog and the app load them from there |
| Check | as #377 says: the catalog suite passes with the network to other hosts blocked, and `document.fonts` has both families. The app shows them too |
| Before code | licence of both fonts read and noted (`scripts/check-licences.mjs`), files taken from the makers' own source (vetting) |
| Files | `ui/src/catalog/index.html`, `ui/index.html` or `kit.css`, a new font folder, `scripts/layers.mjs` if it lists the folder |

### 6. An off control can be reached by keyboard and says why

The owner's decision Q4. Split from F08: it changes all eleven kit parts and the app's Blackout and pads.

| | |
|---|---|
| Today | only Fader and XY keep their Tab stop when off (`ui/src/kit/Fader.tsx:55, 61`, `XY.tsx:75-76`). Button, Pad, Picker, Field, Item and the Block bar use the native `disabled`. The Block frame and Handle drop the stop |
| After | one rule for all eleven: an off control keeps its Tab stop, says that it is off (`aria-disabled`), is tied to its reason (`aria-describedby`) and does nothing on a press, a key or a drag |
| Picker | parts 2 to 4 of #374 belong here (the list is a real combobox, one Tab stop per group, the arrows start at the focused option). Two gates of #374 require "no Tab stop when every option is off". Q4 turns them around: the group keeps one stop and says why |
| Plan first | a table: each kit part, off, with every way to act on it (pointer, Enter, Space, arrows, drag). Expected in each box: nothing is sent |
| Check | one table test over the eleven parts. `catalog.spec.ts:262-275` (today: an off control has no Tab stop) is turned around. On the real engine: an off Blackout and an off pad send nothing on click, Enter and Space, and the DMX does not change (`e2e/live-press.spec.ts`) |
| Files | every `ui/src/kit/*.tsx`, `kit/common.ts`, `kit.css` and `ui/src/style.css` (`:disabled` rules), `catalog/catalog.spec.ts`, `e2e/live-press.spec.ts:87, 148, 356, 364` |

### 7. The top bar fits 1,024 px, and "Engine not connected" is said once

The owner's decision Q1. Takes the top bar and the "stable width" of #402.

| | |
|---|---|
| Today | each lamp keeps room for "Engine not connected": 189 px a lamp (`ui/src/catalog/compose.ts:48-54`, `kit/Button.tsx:147`). Other buttons keep no room and grow when off: Blackout by 32 px. The Learn button holds its step words (`samples.ts:197`). The reason is written out in 13 places, and 149 controls are off with it |
| After | one banner in the top bar says "Engine not connected" once. A control that is off for that reason prints no reason of its own, on every screen: all 149 (lead, 2 Dec). It is tied to the banner for a screen reader (rule of ticket 6). Lamps keep room for their own words. Learn's step words move to the Learn bar, as its row says. No control changes its width between its states. One constant for the reason |
| Plan first | which row is the banner: `top.trouble` in a new state, or a row of its own. The owner rates it in the catalog |
| Check | a new catalog page with the whole top bar in one row at 1,024 px, in "LIVE off" and in "Engine not connected": nothing overflows, each control is as wide in every state, and the words "Engine not connected" are on the page once |
| Files | `catalog/compose.ts`, `catalog/look.ts:99-108`, `catalog/samples.ts`, a new page under `catalog/`, `kit/Button.tsx`, `controls/spec.ts:260-292`, the rows with the literal, `catalog/catalog.spec.ts`, generated docs |

### 8. Kit kinds renamed: `Item.channel` and `Picker.choices`

The owner's decision Q2. By hand, not by search and replace: "cell" has other meanings.

| | |
|---|---|
| Size | 21 files, 91 lines. Kinds: `ui/src/kit/Item.tsx:17`, `Picker.tsx:33`. Their second list: `ui/src/controls/spec.ts:23, 26`. Rules: `kit.css:250-258, 333-346`. Six row files, `catalog/{Live.tsx, act.ts, compose.ts, look.ts, specimens.tsx}`, the pattern in `controls/check.ts:26`, `ui/src/catalog.test.mjs:140, 327`, `DESIGN.md:284, 287` |
| Words | the name "Channel cell" of `dmx.channel` (`rows/dmx.ts:102`) and "the chosen segment" (`rows/console.ts:343`) follow |
| Words, second part | lead, 2 Dec: every word that a person reads in the catalog and its docs follows. The ten headings "where a cell is not the usual of its kind" in `controls.md` (they come from `scripts/controls-doc.mjs`). The squares of the Console grid ("whole cells": `controls/commands.ts:70`, `rows/console.ts:357, 372, 373`, `rows/patch.ts:136, 138`, `DESIGN.md:336`). The plan names the new words |
| Stays | the type `Cell` in code, and the segment of a curve in `docs/design/show-file-format.md` |
| Check | `tsc`. No `Item.cell`, `Picker.segments`, `data-kind="cell"` or `data-kind="segments"` under `ui/`, `docs/design/` and in `DESIGN.md`. `kit.md` and `controls.md` regenerated. No saved review is lost: reviews are stored by control id and by kit part, never by kind |
| Left alone | control ids (none has the words). `mockups/` (`Segmented`, `dmx-cell`): design reference, a rename there changes the keys of `inventory.json`. The helper `choice()` (`spec.ts:175`) and the control kind `Choice` of #396 slice 2 |
| When | #416 landed and no other branch open on `ui/src/controls/rows/`. `research/planning/397-design.md` says `Picker.segments`: the planner changes it on the day |

### 9. A fader moves by drag, wheel and touch. A tap does not jump

The owner's decision Q3, with the fader part of F07.

| | |
|---|---|
| Today | a press anywhere on the track sets the value (`ui/src/kit/Fader.tsx:33-37`, and the spec says so: `ui/src/controls/spec.ts:192`). No wheel. The pointer moves it in steps of 1 %, so a fader from 0 to 255 cannot reach every value. The thumb hangs 5 px over the track at 0 and at 100 (`kit.css:196-198`). A fader has no look for "a hand holds it" (XY has one) |
| After | a drag moves the value by the distance moved, from where it was. A touch drag too, and the page does not scroll under it. The wheel and a two-finger scroll move it one step. A tap alone changes nothing. Every value from 0 to its top can be reached. The thumb stays inside the track. A fader that a hand holds shows it in pink, like XY. One behaviour for every fader (lead, 2 Dec) |
| Plan first | the fader's state table (idle, dragging; down, move, up, cancel, wheel, key) in `ui/src/controls/machines.ts` and the design doc. The tests walk every row |
| Check | on `#/kit/Fader`: a click at the top of the track leaves the value. A drag over half the track from 20 % ends at 70 %. One wheel notch is one step. A byte fader reaches 1 and 254. The thumb's box is inside the track's box at 0 and at 100. The keys work as before |
| Files | `kit/Fader.tsx`, `kit/common.ts`, `kit.css:194-201`, `ui/src/kit.test.mjs`, `controls/spec.ts:192`, `controls/machines.ts`, `catalog/catalog.spec.ts` |
| Not in | fine steps for a 16-bit pair: the wire names the pairs with #396 slice 2 |

### 10. Removed controls leave the catalog, change notes become the spec

The owner's decision Q5. Takes `top.learn.cancel`, `console.surprise` and the banned Test from #402.

| | |
|---|---|
| Today | 7 rows are marked "remove" and are still pages and rows of `docs/design/controls.md`: `top.learn.cancel`, `console.surprise`, `looks.back`, `patch.fixtures.order`, `dmx.output.row`, `inout.tempo.tap`, `inout.out.test`. 40 rows are marked "change". 13 controls still say "In the mockup" (`rows/top.ts:205, 275, 287`, `inout.ts:79`, `looks.ts:105, 130`, `explainers.ts:5`, `console.ts:173, 344`) |
| After | the 7 leave the list of controls and stand in a folded list "Removed (7)" on Home: id, name, why, the owner's rating. The 40 notes are written as what the control does now, and the mark "change" goes |
| Follows | the lists that name the 7: `ui/src/controls/findings.ts`, `catalog/samples.ts` (4 of them), `catalog/uses.ts`. Their elements in `mockups/` go, and `inventory.json` is written again, as #416 did for its switch |
| Check | no page and no row in `controls.md` for the 7 ids. Home shows the folded list with 7 entries. No "In the mockup" under `ui/src/controls`. No "change" mark left. The tests that tie ids to rows are green (`controls.test.mjs:18, 21`, `catalog.test.mjs:263`) |
| Files | six files under `controls/rows/`, `controls/spec.ts`, `findings.ts`, `catalog/{samples.ts, uses.ts, Home.tsx}`, `mockups/`, `inventory.json`, generated docs |
| Before | #400: two of the 7 are In/Out rows |

### 11. Edges and marks that read in a dark booth, also for colour-blind eyes

| | |
|---|---|
| Today | `--line` (#46413a) is the edge of plain Buttons, of Picker segments, cards and pictures, of Item tiles and chips, and of every off outline: 1.72 to 1 on the ground. `--edge` (#756e62, 3.44 to 1) is on Fader, XY, the list button and the text field only (`ui/src/kit/kit.css:196, 219, 287, 302`). The fill of a fader is 1.23 to 1 (`kit.css:197`). A clash puts red on pink: 1.12 to 1 |
| After | every edge of a control that can be pressed is 3 to 1 or more. `--line` stays for dividers and grid lines. The fader's fill is 3 to 1 or more. A clash never puts red on pink: a dark line sits between. OK, warning and danger lamps differ by word and shape too. A lifted block differs from a picked one by more than a 2 px line |
| Check | the test of 3 to 1 edges (`catalog.spec.ts:768-786`) covers every kit part and the fader's fill. The plan works each ratio by hand from the colour values, with the WCAG formula |
| Files | `kit.css` (lines 39, 104, 119, 121, 141, 190, 229, 251-268, 281, 294, 323-362, 376, 395-398), `ui/src/style.css`, `catalog/catalog.spec.ts` |
| The app | Blackout, the pads and the Save buttons get the new edge. The end-to-end tests stay green. The owner rates the new look in the catalog |

### 12. Home shows how Bossylights reads, the sidebar folds

| | |
|---|---|
| Today | Home is numbers, three tables and a copy box, and no control (`ui/src/catalog/Home.tsx:20-137`). The sidebar has 239 links, 32 px high, in 26 sections that do not fold (`catalog/main.tsx:103-148`, `compose.ts:75-83`) |
| After, above the fold | (1) who wins, with real kit pads: Manual over Show over Autopilot, and a pad switched off shows what is under it (#416). (2) the marks of `DESIGN.md` (now, ready, off) as live specimens. (3) one specimen for each of the eleven kit parts, a click opens its page |
| Rule | the strip about who wins shows fixed sample frames, one after the other. It computes nothing: who wins is decided in one place, the mixer |
| After, sidebar | sections fold. A switch groups by screen or by kit part. A filter by review state. Links are 44 px high |
| Check | at 1280 by 800 the three blocks end above 800 px. A press on the Manual pad shows the frame "Manual covers". A section folds. A link is 44 px high or more |
| Files | `catalog/{Home.tsx, main.tsx, compose.ts, catalog.css, catalog.spec.ts}` |

### 13. "Window closed" is one line, not 225 empty frames

| | |
|---|---|
| Today | every row that is not a menu bar row answers "Window closed" with "not there" (`ui/src/controls/spec.ts:249, 370`), and each page draws an empty frame for it (`catalog/FrameView.tsx:130`). 3 of 228 controls are there then |
| After | such a page says it in one line. Only the three `menubar.*` pages draw the frame. The behaviour table keeps its column |
| Check | 225 pages show the line and no frame. The 3 menu bar pages keep the frame |
| Files | `catalog/{FrameView.tsx, Page.tsx, frames.ts, catalog.spec.ts}` |
| When | any time: it shares no file with #416 but the test file |

### 14. One kit part shows a refusal, in the app and in the catalog

| | |
|---|---|
| Today | the app writes a refusal by hand in three places (`ui/src/PlaybackControls.tsx:121, 190`, `ShowFileControls.tsx:103`). The catalog draws it as plain text (`catalog/FrameView.tsx:136`). The engine has 38 refusals (`ui/src/engine-api.ts:104`). No frame shows one |
| After | one kit part draws a refusal. The app's three places use it. Each control that sends a command has a frame "refused", with a refusal from the engine's own list (typed, so `tsc` refuses an invented one) |
| Plan first | a kind of `Status` or a twelfth kit part. `DESIGN.md` and `kit.md` get it |
| Check | the end-to-end row that provokes a refusal (`e2e/live-press.spec.ts:384`) finds it by its role and text, through the kit part. The catalog's refusal test stays green (`catalog.spec.ts:554`). Every control with a command has the frame |
| Files | `ui/src/kit/`, `kit.css`, `controls/spec.ts`, `PlaybackControls.tsx`, `ShowFileControls.tsx`, `ui/src/style.css`, `catalog/{FrameView.tsx, act.ts}`, `scripts/layers.mjs` for a new file |

### 15. The catalog shows every control while Blackout is held

| | |
|---|---|
| Today | 14 situations (`ui/src/controls/situations.ts:5-20`), none for Blackout |
| After | a 15th: "Blackout held". Every row answers it, most with "as usual" |
| Plan first | the expected answers as a table, from `docs/design/who-wins.md` and `docs/design/theory.md`, not from the code: a pad pressed under Blackout, a fader moved, haze (Blackout never moves it), Identify |
| Check | every play row has an answer (`ui/src/controls.test.mjs`). The pages draw the frame. Where the app can do it today (a pad under Blackout), the plan names the end-to-end row on the real engine that proves the answer |
| Files | `controls/situations.ts`, `controls/spec.ts`, every file under `controls/rows/`, `catalog/{frames.ts, samples.ts}`, generated docs |
| Not in | "a shared address", "several cells picked" and scenes of several controls: they wait for #395 and #397 |

## F02, part by part

| Part of F02 | Where it is done |
|---|---|
| Removed and changed marks | ticket 10 |
| 22 engine commands missing | done: #396 slice 1 |
| 64 universes | #255 (open, no label). The catalog's number follows the engine by a test |
| Step controls from the fixture file, for the owner's five fixtures: more whites, amber, UV, named ranges, the "guarded" group for strobe, haze and sound | #397 (design: `397-design.md`), after #393, #395 and #396 slice 2 |
| Kit refusal | ticket 14 |
| Naming | ticket 8 |

## Waits, not ready

| What | Waits for |
|---|---|
| XY: degrees, a colour name, fine steps (F07) | #396 slice 2 (the wire gives travel and fine pairs), then #397 |
| Fader: fine steps of a 16-bit pair (F07) | #396 slice 2 |
| Situations "a shared address", "several cells picked", scenes of several controls (F10) | #395, #397 |
| A control to arm a laser (F02) | a spec first: no row exists, the rule is `r-laser-safe` in `docs/plan/requirements.md:34` |
| Tilt that is a position below 192 and a spin above (the owner's Beam Ball) | a question for the #397 plan |

## Collisions with the lanes

| Shared | With | Rule |
|---|---|---|
| `ui/src/kit/{Pad.tsx, kit.css}`, `PlaybackControls.tsx`, `catalog/{Live.tsx, look.ts, samples.ts, specimens.tsx, uses.ts, catalog.spec.ts}`, `controls/{machines.ts, rows/console.ts, rows/dmx.ts, inventory.json}`, `e2e/live-press.spec.ts` | #416 (lane B, third in the landing queue) | plans now. Code branches from `main` after #416 has landed. Tickets 2, 9 and 13 may start now: they meet #416 in `kit.css` and the test file only, on other lines |
| `docs/design/controls.md`, `docs/design/kit.md` (generated) | every ticket here, #416, #396 slice 2, #397, #398 | never merged by hand: written again after each merge of `main` |
| `ui/src/controls/rows/*.ts` | tickets 4, 7, 8, 10, 15. Later #397 (`looks.ts`), #398 slice 6, #400 (`inout.ts`) | one sweep at a time. Tickets 8 and 10 before #400 and #397 |
| `ui/src/catalog/FrameView.tsx` (Learn) | ticket 3, later #405 | ticket 3 first |
| `ui/src/connection.ts`, `ui/src/main.tsx` and the rows for "who holds the engine's port" | #442 (the window half of #398 slice 6, opened by the lead on 2 Dec), #373 | #442 goes behind ticket 7 (#433): it builds on the one banner |
| `ui/src/controls/commands.ts`, `controls.test.mjs` | #396 slice 2 (lane B) | no ticket here edits `commands.ts` |
| `ui/src/kit/kit.css` | tickets 1, 2, 3, 6, 8, 9, 11 | one file, other lines. Ticket 11 last: it touches most rules |
| The product screens #228 to #233 (Console, Now strip, pads, faders) | they build from these specs | #230 after ticket 1, #231 after tickets 6 and 9 |
| Engine lanes: #415, #423, #368, #393, #395, #403, #404 | none: no file under `ui/` | |

No ticket here has Rust, so none has a mutants run: each landing is CI only, and fits between two engine landings in the queue.

## Who takes what

Decided by the lead on 2 Dec: a fourth builder.

| Who | Takes | Note |
|---|---|---|
| `dev-ux` (lane D, Opus 5.5) | all 15, in the order of the list. First: #429, #439, #435 (they do not wait for #416) | brief: `.claude/decisions/crew/dev-ux.md` |
| `ux-review-2` | every plan and every sha of lane D | it runs the app and judges screenshots |
| planner | each plan and sha against this file and the lanes. The landing turn | as for the other lanes |
| `dev-codex-3` (lane C) | keeps #423 and #398. Later #400 (after #436) and #405 (after #430) | |
| `dev-codex` (A), `dev-codex-2` (B) | nothing here | #393 and #396 slice 2 gate #397. #368 is a security fix |

## For the lead: asked and answered on 2 Dec (mail 436)

| # | Question | Answer |
|---|---|---|
| 1 | #402 overlaps four tickets here | closed into #428, #431, #433 and #436. Its part with no home: "44 px targets on the old mockups" |
| 2 | #374 is older than Q4, and two of its gates contradict Q4 | part 1 is built with #430, parts 2 to 4 with #432, which closes #374 |
| 3 | Q2 says "cell and segment mean fixture parts only". The code has four more meanings of "cell" | #434 also changes the words that a person reads in the catalog and its docs. The type `Cell` in code and the segment of a curve stay |
| 4 | Q1: is "said once" for every control that is off because the engine is gone | yes, all 149 |
| 5 | Q3 says "live faders". The kit has one fader | one behaviour for every fader |
| 6 | `research/ux-catalog/` is 10 MB | the report, the 10 annotated shots and the scripts are committed with the first ticket (#429) |
| 7 | A second builder | a fourth builder, `dev-ux`, takes all of #426 |
