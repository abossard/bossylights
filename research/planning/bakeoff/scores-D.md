# Scores, case D (`#/patch.*` at 9f75f2a)

Checked in the tree (code) and once in the running catalog (headless Chromium, 1280 px). Case D has no owner rows.

## 1. Ground truth rows

| Row | Defect | X | Y | Z |
|---|---|---|---|---|
| D1 | grid.light offline looks enabled, no reason | missed | missed | missed |
| D2 | grid.light arrows send nothing | found (item 1) | found (item 3) | found (item 1) |
| D3 | panel.add no frame for a used universe | missed | found (item 4) | missed |
| D4 | add.next clash says "On a clash", not "Pick a free address" | found (item 6) | found (item 5) | found (item 4) |
| D5 | number fields: anything sent, empty erases, Tab never saves, no refused state | found (item 12) | found (item 9) | found (item 8) |
| D6 | panel.size takes Banana, 0, -3; universes unbounded | found (item 12) | found (item 9) | found (item 8) |
| D7 | details.address stepper: value does not step, sends the word | missed | found (item 4) | found (item 7) |
| D8 | colour order 3 of 6; wiring and model cards no pictures | found (items 7, 11) | missed | found (item 11) |
| D9 | universes.search labelled "Search lights" | missed | found (item 8) | found (item 2) |
| (owner rows) | none in case D | n/a | n/a | n/a |

## 2. Per report

### X

| # | What it says | Decision | Evidence |
|---|---|---|---|
| 1 | grid arrows send nothing | match D2 | Live.tsx:171 Block.bar has no onNudge. Seen: "Nothing sent yet" after ArrowRight, Shift+ArrowDown |
| 2 | toggle off drawn disabled | extra-real | look.ts:89-93 (no "on" state, so "off" becomes off "Off"). Seen: details.flash disabled "Flash it / Off" |
| 3 | picker arrows drop focus | extra-real | Seen: add.model, ArrowRight, focus on BODY |
| 4 | steps: reason twice, no end | extra-real | Seen: details.address Engine not connected shows the reason in both buttons. Row text "with where it ends", shows only "17" |
| 5 | Mode list wholly disabled | extra-real | Seen: state "off: no room" disables the whole list. Row: a mode that does not fit is off |
| 6 | Next clash reason wrong | match D4 | Seen: "Next / On a clash". Extra part (nothing-flashed enabled offline) also seen |
| 7 | cards, wiring without pictures | match D8 | samples.ts:124-125. Row "by picture, name and type", "A small drawing shows the path" |
| 8 | add-lights paper on wrong state | extra-real | look.ts:58 ON_WORDS matches "Continue". Seen: "Nothing patched" frame plain, says "paper button" |
| 9 | move-to-free generic label | extra-real | Seen: "Move to a free address" in every situation. Row: "names it: 'Move to 37'. There only while the light clashes" |
| 10 | rows overflow stage | extra-real | kit.css:313 width 280px. Seen: patch.universe scrollWidth 312 > 279 in every frame |
| 11 | segments 40 px, colour order 3 of 6 | match D8 | samples.ts:129 three of six. Seen: segment height 40 |
| 12 | panel.size free text, blur unsaved | match D5, D6 | Field.tsx:53-58 Enter only (Tab never saves). "without required validation" on panel.size. Grip arrows part also seen |

### Y

| # | What it says | Decision | Evidence |
|---|---|---|---|
| 1 | toggle dead after on/off | extra-real | act.ts:139-147 flip returns to the "off" look. Seen: two clicks on Flash it, button disabled "Off" |
| 2 | picker arrows drop focus | extra-real | Seen: focus on BODY after ArrowRight |
| 3 | drag rows keys mismatch | match D2 | grid: nothing sent (seen). Grip: ArrowDown sends ReorderFixture though row says "None" (seen, extra) |
| 4 | decided states not drawn | match D3, D7 | panel.add has no state frames (seen). "20 presses on Lower leave 17" states the value does not step |
| 5 | Next clash reason | match D4 | Seen "On a clash" |
| 6 | Mode list wholly off | extra-real | Seen: whole list disabled in that state |
| 7 | Clash, Pixels marks cut | extra-real | Seen: rows overflow 312 > 279. "Nothing patched" says empty over "15 lights" (seen) |
| 8 | search labelled lights | match D9 | samples.ts:114 |
| 9 | fields take anything | match D5, D6 | panel.size takes abc and 0, start -5. Seen: empty name + Enter sends RenameFixture with empty value |
| 10 | grid clash colour only | extra-real | Seen: clash frame text "PAR 3 / 17 to 23", no word "Clash" |
| 11 | remove buttons quiet | cannot tell | No rule in the tree either way. Reporter unsure too |
| 12 | wrong situation lines | extra-real | patch.ts:16 edit() gives every edit row "it will jump" (fixtures.order, details.mode). Seen: details.remove "What you hold stays on top" |

### Z

| # | What it says | Decision | Evidence |
|---|---|---|---|
| 1 | grid keys do nothing | match D2 | Seen "Nothing sent yet" |
| 2 | search labelled lights | match D9 | samples.ts:114 |
| 3 | move-to-free no target | extra-real | Seen generic label |
| 4 | Next bare, clash reason | match D4 | Seen: Alone "Next", clash "On a clash" |
| 5 | confirm restarts flow | cannot tell | machines.ts flash.yes goes to "find" with note "The flow closes". The machine has no open/closed state, so a reset may be how "closes" is modelled |
| 6 | Next LIVE off text | extra-real | Seen: "Works. It changes only what this screen shows" on a control that sends Identify |
| 7 | address no end, stale | match D7 | Lower sends the word "Lower", value stays 17 (act.ts:121-124) |
| 8 | size and start unchecked | match D5, D6 | 0 taken in panel.size, "-" in start, no refusal |
| 9 | panel row lacks name | extra-real | Seen: `<span class="k-label">Universes</span><span class="k-reason">4</span>`, no panel name |
| 10 | grip separator, arrows send | extra-real | Seen: role separator, ArrowDown sends ReorderFixture. Row says keyboard "None" |
| 11 | cards without pictures | match D8 | samples.ts:124. First card picked by default (look.ts:49) |
| 12 | empty name sends old | false alarm | Seen: empty + Enter sends RenameFixture with an empty value, the field stays empty. Not the old name, not refused |

## 3. Totals

| | X | Y | Z |
|---|---|---|---|
| Rows found (defect rows, of 9) | 5 | 7 | 7 |
| Rows found (owner rows) | 0 (none in case) | 0 (none in case) | 0 (none in case) |
| Rows missed (defect rows) | 4 | 2 | 2 |
| Items extra-real | 7 | 6 | 4 |
| Items false alarm | 0 | 0 | 1 |
| Items cannot tell | 0 | 1 | 1 |
| Items duplicate | 0 | 0 | 0 |
