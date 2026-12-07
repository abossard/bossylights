# Scores, case A (`#/top.*` at 9f75f2a)

Rule used: one item matches at most one row. Where an item names two ground-truth defects, it counts for the row its main claim is about; the second defect in it counts as missed.

## 1. Ground truth rows

| Row | X | Y | Z |
|---|---|---|---|
| A1 Blackout stays dark after release outside / blur | missed | found (item 2) | missed |
| A2 Workspaces: focus drops after first arrow | found (item 1) | found (item 1) | found (item 1) |
| A3 Recording armed looks the same red as recording | missed | found (item 3) | found (item 4) |
| A4 Now strip lanes ignore the situation | found (item 11) | found (item 6) | found (item 2) |
| A5 Escape does not end Learn | found (item 4) | found (item 8) | found (item 9) |
| A6 Undo, Redo, workspace keys dead in frames | missed (named inside item 1) | missed | missed (named inside item 9) |
| A7 Now strip / Workspaces at 400 px stay 536 px | missed | missed (named inside item 6) | missed |
| A8 Workspace tabs cut at 1,280 px | missed | found (item 10) | missed |
| A9 Picking a tab scrolls the page | missed | missed | missed |
| A10 Tempo source contradicts itself | found (item 7) | missed | missed |
| A11 Tab focus ring clipped | missed | missed | missed |
| A12 DJ / Autopilot "On" in no-song frame, LIVE off | missed | missed (named inside item 3) | missed |
| O1 (owner) Now strip cramped text | missed | missed | missed |
| O2 (owner) Blackout stable width | missed | missed | missed |
| O3 (owner) DJ lamp green/orange/red | missed | missed | missed |
| O4 (owner) Autopilot yellow background | missed | missed | missed |
| O5 (owner) Cancel Learn: press Learn again | missed | missed | missed |
| O6 (owner) Learn itself learnable | missed | missed | missed |

## 2. Per report

### X

| # | Says | Decision | Evidence |
|---|---|---|---|
| 1 | workspace tabs lose focus | match A2 | same control, same problem |
| 2 | ready vs on alike | extra-real | `Button.tsx:143` aria-pressed = state != off, ready and on both true; lamp mute vs paper only |
| 3 | show menu not menu | extra-real | aria-expanded only for chevron (`Button.tsx:142`); Escape leaves it pressed (seen in browser) |
| 4 | Escape not ending Learn | match A5 | same |
| 5 | Space no blackout | false alarm | Space with focus in the frame gives "Blackout on / While held" (seen; `FrameView.tsx:73` stage keydown). Only from BODY it does nothing |
| 6 | disabled skips keyboard | cannot tell | native `disabled` is true (`Button.tsx:145`); no rule in tree says off controls must stay focusable |
| 7 | from Tap removes control | match A10 | press goes to "gone", page promises feed name (`top.ts:165`, `uses.ts:49`) |
| 8 | empty name accepted | extra-real | Enter on empty field sends RenameShow (seen; `Field.tsx:55` no check) |
| 9 | trouble unannounced, contradicts | extra-real | no live region on the chip; Alone draws chip under "usual state" fact (`frames.ts:34`) |
| 10 | held means two | extra-real | `uses.ts:46` maps flash and held both to "held" |
| 11 | now strip always running | match A4 | `Live.tsx:157` lanes from `on` only |
| 12 | show says Closed | extra-real | state "closed" falls through to sub "Closed" (`look.ts:122`) |

### Y

| # | Says | Decision | Evidence |
|---|---|---|---|
| 1 | workspaces focus drops | match A2 | same |
| 2 | blackout stuck on blur | match A1 | same |
| 3 | recording red unarmed | match A3 | LIVE on, no song: red like recording (`samples.ts:190`). Its A12 part not counted |
| 4 | indicator aria lies | extra-real | aria-label from state overrides visible reason (`Button.tsx:93-94`); aria-pressed true in ready (`Button.tsx:143`) |
| 5 | lock lamp, captions | extra-real | DJ lamp "ok", Autopilot filled (`compose.ts:24,26`) vs caption "Paper lamp" (`machines.ts:224`) |
| 6 | now strip, 400 px | match A4 | lanes ignore situation. Its A7 part not counted |
| 7 | trouble lamp, Alone | extra-real | Button.action has no lamp mark; Alone draws gone chip (`frames.ts:34`) |
| 8 | Learn Escape, hold | match A5 | same |
| 9 | show menu semantics | extra-real | as X3 |
| 10 | tabs clipped 1,280 px | match A8 | same |
| 11 | show name blur | cannot tell | blur is unspecified (`spec.ts:193` only Enter/Escape); disabled part as X6 |
| 12 | rating readout squeezed | extra-real | at 1,280 px `.c-rating-says` is 12 px wide, 51 px tall (seen; `catalog.css:66`) |

### Z

| # | Says | Decision | Evidence |
|---|---|---|---|
| 1 | arrows drop focus | match A2 | same |
| 2 | Alone frame contradicts | match A4 | now strip part is A4; trouble and Cancel Learn parts also true |
| 3 | ready announced pressed | extra-real | `Button.tsx:143` |
| 4 | Recording red, no song | match A3 | same |
| 5 | show menu toggle | extra-real | as X3; name "Friday at the Loft Closed" per `look.ts:122` |
| 6 | empty name accepted | extra-real | as X8 |
| 7 | controller None vs Learn | false alarm | "On a controller" is what a mapped controller shows (`spec.ts:80`, kinds edit/view default "None"), not whether it can be mapped |
| 8 | Blackout held twice | extra-real | as X10 |
| 9 | Escape, digit keys | match A5 | its A6 part not counted |
| 10 | from Tap unclear | false alarm | owner's decision 23 makes the words 'from Tap' the button (`top.ts:167`); Z misquotes the keep line |
| 11 | empty state descriptions | extra-real | no machine gives says "" (`frames.ts:44`) for trouble, now strip, show |
| 12 | Recording wording copied | extra-real | shared caption "Recording is red", wrong on DJ (green lamp, `compose.ts:24`) |

## 3. Totals

| | X | Y | Z |
|---|---|---|---|
| found (defect rows, of 12) | 4 | 6 | 4 |
| found (owner rows, of 6) | 0 | 0 | 0 |
| missed (defect rows) | 8 | 6 | 8 |
| extra-real | 6 | 5 | 6 |
| false alarm | 1 | 0 | 2 |
| cannot tell | 1 | 1 | 0 |
| duplicate | 0 | 0 | 0 |
