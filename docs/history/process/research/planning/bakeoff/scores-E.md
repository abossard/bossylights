# Scores, case E (`#/console.*` at 9f75f2a)

Checked in code and in the running catalog (port 5195, Playwright, 1280 px).

## 1. Ground truth rows

| Row | Defect | X | Y | Z |
|---|---|---|---|---|
| E1 | autopilot.on "Waits for LIVE" in every state, Alone off vs ready | found (item 2) | found (item 3) | found (item 2) |
| E2 | kept pad focus ring invisible | missed | missed | missed |
| E3 | offline pad/fader/XY: no aria-disabled, reason not linked, tabindex -1 | missed | found (items 5, 6, 7) | missed |
| E4 | fader track and XY edge contrast | missed | missed | missed |
| E5 | speed segments 40 px | missed | found (item 9) | missed |
| E6 | speed: first arrow picks, focus to BODY | found (item 3) | found (item 1) | found (item 1) |
| E7 | drawer says "Button" where row says "Pads" | missed | missed | missed |
| E8 | page tabs focus ring clipped | missed | missed | missed |
| O7 (owner) | autopilot.style native dropdown too ugly | missed | missed | missed |

## 2. Per report

### X

| # | What | Decision | Evidence |
|---|---|---|---|
| 1 | off reason invisible | extra-real | release/stop "Engine not connected": `.k-btn.is-filled` kept while disabled, reason rgb(28,26,23) on transparent bg (`kit.css:113`, `Live.tsx:65`) |
| 2 | Waits for LIVE always | match E1 | seen in all 17 frames |
| 3 | arrow drops focus | match E6 | `Picker.tsx:67-72` picks, never focuses |
| 4 | first vs Cue 2 | extra-real | cue.move frame "first": "It is the first" beside "Cue 2 of 4" (samples.ts:53 has no per-state sub) |
| 5 | empty page name | extra-real | `Field.tsx:56` sends any value on Enter, no trim, no limit |
| 6 | unsaved typed text | extra-real | only Enter commits, no blur handling, no sign (`Field.tsx:53-58`) |
| 7 | Running always 3 | extra-real | `samples.ts:32` value 3 in every frame incl. Alone and Nothing patched |
| 8 | three spoken names | extra-real | on/off frames no aria-label; disabled frame named "ready, starts with LIVE" (`Button.tsx:90-94`) |
| 9 | resize no value | extra-real | `Handle.tsx:34` focusable separator, no aria-valuenow |
| 10 | Pick a look option | extra-real | `samples.ts:52` placeholder is first option |
| 11 | Surprise half sentence | extra-real | page shows "Sends nothing: it changes" with no object (`FrameView.tsx:79`, `Page.tsx:66`, empty `ui`) |
| 12 | learn only outline | cannot tell | learn is a catalog stage outline (`catalog.css:86`); whether the specimen must announce it is unclear |

### Y

| # | What | Decision | Evidence |
|---|---|---|---|
| 1 | arrow drops focus | match E6 | same as truth |
| 2 | learn fader keyboard dead | extra-real | `FrameView.tsx:30-34` plays only on click; slider and XY divs never get a click from Enter or Space |
| 3 | Waits for LIVE, pressed | match E1 | sub in every state, ready pressed, disabled named "ready" |
| 4 | Pick a look option | extra-real | `samples.ts:52`; repeat pick blocked at `Picker.tsx:135` (`name !== props.picked`) |
| 5 | fader off a11y | match E3 | tabindex -1, reason not linked (plus extras) |
| 6 | XY off a11y | match E3 | no aria-disabled, tabindex -1, no describedby |
| 7 | pad off name | match E3 | aria-label hides off reason (`Pad.tsx:65`) |
| 8 | activedescendant on button | extra-real | `Picker.tsx:165` on a plain button, not allowed on role button |
| 9 | speed 40 px | match E5 | plus missing tempo line |
| 10 | stages overflow | extra-real | measured client/scroll: drawer.add 256/312, running.fold 256/272, page.move 279/285, cue.move 279/293 |
| 11 | Back states, dashed ignored | extra-real | `console.ts:327` off only for live-off; `Live.tsx:65` ignores `variant: "dashed"` (samples.ts:166) |
| 12 | edit controls in Alone | extra-real (part) | main claim is intended (`frames.ts:32` "Alone, it is drawn where it exists"); release/stop chips under "nothing held" are real (`samples.ts:33-34`) |

### Z

| # | What | Decision | Evidence |
|---|---|---|---|
| 1 | arrow drops focus | match E6 | same as truth |
| 2 | Waits for LIVE always | match E1 | incl. Alone "autopilot off" vs ready pressed |
| 3 | spoken name differs | extra-real | as X8 |
| 4 | Surprise cut sentence | extra-real | as X11 |
| 5 | edit controls in Alone | false alarm | intended: `frames.ts:32` comment, Alone draws a control where it exists |
| 6 | Running shows things | extra-real | `samples.ts:32-34` chips and count in Alone and Nothing patched |
| 7 | Edit surface drops focus | extra-real | Enter on Edit surface: activeElement BODY |
| 8 | Go/Back disagree | extra-real | `console.ts:327` Back off only in live-off, on in LIVE on etc. |
| 9 | tempo line missing | cannot tell | row's feedback describes the target; may be a planned piece, not a catalog defect |
| 10 | resize no value | extra-real | as X9 |
| 11 | fold Learn contradiction | extra-real (part) | Learn claim wrong ("On a controller" is feedback, not mapping); Alone overflow real (256/272) |
| 12 | tabs no panel | extra-real | `Picker.tsx` tabs have no aria-controls, no tabpanel |

## 3. Totals

| | X | Y | Z |
|---|---|---|---|
| rows found (defect rows, of 8) | 2 | 4 | 2 |
| rows found (owner rows, of 1) | 0 | 0 | 0 |
| rows missed (defect rows) | 6 | 4 | 6 |
| items extra-real | 9 | 6 | 8 |
| items false alarm | 0 | 0 | 1 |
| items cannot tell | 1 | 0 | 1 |
| items duplicate | 0 | 0 | 0 |
