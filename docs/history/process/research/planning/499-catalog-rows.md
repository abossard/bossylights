# #499 part 1c: the row for each catalog test

Read in `wip-499` at `ced85f6d`. Rows: `docs/plan/requirements.md` (86 rows).

| Fact | Value |
|---|---|
| File | `ui/src/catalog/catalog.spec.ts`, 1990 lines |
| `test(` calls | 119: 69 at the top level, 49 in a `for` loop, 1 in a `test.describe` |
| How I counted | 118 lines start with `test(` after spaces. 1 more call stands on the line of its `for` (line 1352) |
| Runs | 330, from `playwright test -c ui/src/catalog --list` |
| Regex calls such as `.test(line)` | none in this file |

## 1. Summary: calls for each row

| Row | Calls | Sure | Not sure | Runs |
|---|---|---|---|---|
| r-first60 | 2 | 1 | 1 | 2 |
| r-visible | 9 | 4 | 5 | 37 |
| r-words | 1 | 1 | 0 | 1 |
| r-nomemory | 1 | 0 | 1 | 4 |
| r-offline | 3 | 3 | 0 | 4 |
| r-catalog (new) | 21 | 16 | 5 | 32 |
| r-why (new) | 18 | 17 | 1 | 85 |
| r-access (new) | 17 | 15 | 2 | 44 |
| r-steady (new) | 12 | 9 | 3 | 37 |
| f-project | 2 | 1 | 1 | 2 |
| f-undo | 3 | 3 | 0 | 5 |
| f-shell | 1 | 1 | 0 | 1 |
| f-patch | 4 | 1 | 3 | 11 |
| f-health | 1 | 1 | 0 | 1 |
| f-looks | 1 | 1 | 0 | 1 |
| f-tempo | 3 | 2 | 1 | 3 |
| f-chaser | 1 | 0 | 1 | 1 |
| f-vc-widgets | 6 | 0 | 6 | 10 |
| f-kiosk | 2 | 0 | 2 | 8 |
| f-midi | 6 | 5 | 1 | 14 |
| f-osc | 2 | 2 | 0 | 2 |
| f-vdj | 1 | 1 | 0 | 5 |
| f-record | 1 | 1 | 0 | 14 |
| f-songdir | 2 | 0 | 2 | 4 |
| f-monitor | 1 | 0 | 1 | 2 |
| f-panic | 2 | 2 | 0 | 4 |

4 calls name two rows, so the column "Calls" adds up to 123.

Totals: 119 calls. 83 calls have a good row: 28 on a row of the list of today, 55 on a new row. 36 calls are "not sure". For 76 calls no row of the list of today fits: 66 take a new row, 10 take a weak row of the list and are "not sure".

## 2. Each call, in file order

| Column | Meaning |
|---|---|
| Loop | yes: the call is in a `for` loop. The number is how many tests it makes |
| Row | the proposed tag. (new) rows are in section 3 |
| Reason | for "not sure": why, and the second-best row. For "sure": a note, if one is needed |

New rows in this table: r-catalog, r-why, r-access, r-steady.

Titles are shortened. Six titles hold a choice in code (`? :`): the table gives the choice in words (lines 650, 720, 1305, 1878, 1924, 1966).

| Line | Title | Loop | Row | Sure | Reason, second-best row |
|---|---|---|---|---|---|
| 36 | the index lists every control and the search narrows it | no | r-catalog | sure |  |
| 48 | the index starts with the primitives, and where a control lives is a tag that narrows it | no | r-catalog | sure |  |
| 60 | every primitive has its page: kinds, states and colours side by side, the controls drawn... | no | r-catalog, r-offline | sure | Second row: it asserts that no request leaves the page's own origin |
| 79 | a control names its primitive and leads to it | no | r-catalog | sure |  |
| 85 | a list is the kit's own: it opens, arrows move, Enter picks, Escape changes nothing | no | r-access | sure |  |
| 104 | a button that changes its words keeps its width | no | r-steady | sure |  |
| 117 | #433 ${control.id} is as wide in every frame: going off or changing its words moves nothi... | yes, 16 runs | r-steady | sure |  |
| 127 | every control has its page: the element alone, a frame or a line per situation, a frame p... | no | r-catalog, r-offline | sure | Second row: it asserts that no request leaves the page's own origin |
| 162 | a press shows what is sent: ${id} in ${key} | yes, 8 runs | r-catalog | not sure | 8 runs for 8 features (LIVE, Tap, Learn, pad, Release all, Speed, Songs, Stop engine). All share one thing: the catalog shows the command. Second: r-headless |
| 179 | a control that is off says why and sends nothing: ${id} in ${key} | yes, 4 runs | r-why | sure |  |
| 191 | a control that is not there leaves an empty frame with the reason | no | r-catalog | sure |  |
| 205 | #439 ${id}: the window closed is a ${drawn} | yes, 5 runs | r-catalog | not sure | It checks how the catalog draws "window closed". The product fact below it: only the menu bar items are there. Second: f-shell |
| 213 | the pad: a press latches it, a press on a running pad switches it off | no | r-first60 | sure |  |
| 224 | Blackout: Space holds it, a short press latches it, the next one brings the lights back | no | f-panic | sure |  |
| 249 | a fader follows the keyboard and sends its level: ${id} up to ${most} | yes, 2 runs | r-access | sure |  |
| 260 | a light dragged in the universe grid sends its new address once, when dropped | no | f-patch | sure |  |
| 275 | a rating and a comment stay, show in the index and come out in the export | no | r-catalog | sure |  |
| 311 | UX-01 Blackout held by Space lets go once when ${how} | yes, 3 runs | f-panic | sure |  |
| 324 | UX-02 every control that is off without the engine looks off, keeps its Tab stops and say... | no | r-why | sure |  |
| 369 | UX-05 ${id} moves by the keyboard: ${keys.join(", ")} | yes, 6 runs | r-access | sure |  |
| 386 | UX-05 ${id} dragged ${dx} px shows and sends where it landed | yes, 3 runs | f-patch | not sure | 2 runs move a light in Patch. 1 run moves a bar of a sequence. Second: f-chaser |
| 402 | UX-05 songs.section.edge dragged ${out} px and back ${back} px sends nothing | yes, 3 runs | f-songdir | not sure | The edge of a song section on the Songs time line. No row names it clearly. Second: f-timeline |
| 417 | UX-05 songs.section.edge dragged 80 px sends where it landed | no | f-songdir | not sure | Same control as line 402. Second: f-timeline |
| 434 | UX-07 ${id} starts off and its first press turns it on | yes, 1 runs | f-osc | sure |  |
| 446 | UX-07 OSC goes back off on the second press | no | f-osc | sure |  |
| 456 | UX-08 arrows keep moving in ${id}: the picked option has the focus | yes, 5 runs | r-access | sure |  |
| 468 | UX-08 a pick in ${id} keeps the option elements: nothing is drawn anew | yes, 5 runs | r-access | not sure | It checks that the code keeps the option elements. A user sees this only as a focus that stays. Second: none |
| 491 | UX-09 the Recording lamp is red only while it writes: ${key}, ${presses} presses | yes, 14 runs | f-record | sure |  |
| 557 | #194 the Lock lamp says ${state} by shape and word: ${key} | yes, 7 runs | f-kiosk | not sure | Lock is "locked while LIVE is on". f-golive also names lock. Second: f-golive |
| 579 | #194 the Lock lamp shows its state by shape, word and name in every situation frame | no | f-kiosk | not sure | It walks each situation: Lock is on while LIVE is on. Second: f-golive |
| 592 | #194 at ${width} px the Lock keeps its width in every frame, a reason too: nothing beside... | yes, 2 runs | r-steady | sure |  |
| 618 | #428 the Now strip in ${key} says ${says.join(", ")} | yes, 7 runs | r-visible | sure |  |
| 625 | #428 at ${width} px no label of the Now strip is cut | yes, 2 runs | r-visible | sure |  |
| 636 | #428 at 1024 px an empty lane of the Now strip is narrower than a deck with a song | no | r-visible | not sure | It compares two widths. The aim: a deck label is not cut. Second: r-steady |
| 650 | UX-09 the Now strip in ${key}: a deck plays, or no deck plays | yes, 14 runs | r-visible | sure |  |
| 668 | UX-11 ${id} is off and says why: ${reason} | yes, 3 runs | r-why | sure |  |
| 720 | UX-31 ${id}: "${text}" and Tab stays a draft and says so, or keeps the value | yes, 6 runs | f-patch | not sure | Both fields are of the panel in Patch. The rule is of every field: a text that is not saved says so. Second: r-why |
| 736 | UX-31 ${id}: "${text}" and ${leave} | yes, 26 runs | r-why | sure | 15 of 26 runs show a reason. The other runs send or keep the value. 5 features |
| 764 | UX-03 without the engine a look dragged onto a group is refused and says why | no | r-why | sure |  |
| 770 | UX-03 a press opens the look and marks it, without the engine too | no | f-looks | sure |  |
| 779 | UX-06 Escape ends Learn from anywhere | no | f-midi | sure |  |
| 789 | UX-06 Escape ends Learn in a control that waits to be picked | no | f-midi | sure |  |
| 805 | UX-10, UX-27 ${id} shows its real choices, each with a picture | yes, 4 runs | r-nomemory | not sure | Each choice has a name and a picture, in Looks and in Patch. No row says "a choice has a picture". Second: f-fixlib |
| 813 | UX-12 a second tab rating another control keeps the first tab's rating | no | r-catalog | sure |  |
| 827 | UX-26 with the feed the tempo source is words, not a button | no | f-tempo | sure |  |
| 833 | UX-26 the tempo source pressed gives the beat back and turns to words | no | f-tempo | sure |  |
| 840 | UX-12 a review in another tab shows in this one without a reload | no | r-catalog | sure |  |
| 849 | UX-12 a review only in the file stays when another tab rates, and a comment keeps its rating | no | r-catalog | sure |  |
| 872 | UX-12 a review that is not written to the file says so | no | r-catalog | sure |  |
| 897 | UX-13 the edge of ${selector} reaches 3:1 against the stage | yes, 4 runs | r-access | sure | 1 of 4 runs measures the comment field of the catalog |
| 913 | UX-14 the focus ring wins over the marks of ${id} in ${key} | yes, 4 runs | r-access | sure |  |
| 929 | UX-14 a picked bar looks different with the focus | no | r-access | sure |  |
| 948 | UX-17 ${id} without the engine is said off, says why and keeps the focus | yes, 2 runs | r-why | sure |  |
| 957 | UX-17 an offline pad says why | no | r-why | sure |  |
| 962 | unsaved show changes require confirmation before Stop | no | f-project | not sure | The control is Stop engine (f-shell). The thing it protects is a show that is not saved. Second: f-shell |
| 979 | the save trouble notice offers a new destination or retries the active one | no | f-project | sure |  |
| 1001 | UX-18 the menu bar item opens its menu | no | f-shell | sure |  |
| 1012 | UX-21, UX-22 ${id} at ${width} px: nothing runs past the page or its frame | yes, 6 runs | r-steady | sure |  |
| 1024 | UX-24 at ${width} px a page of tabs opens at its top, and a pick scrolls only the tab strip | yes, 2 runs | r-steady | not sure | One half is the catalog page: it opens at its top. The other half: a pick does not scroll the page. Second: r-catalog |
| 1038 | UX-28 the tab of a lost output carries the trouble mark in its name | no | f-health | sure |  |
| 1043 | UX-32 a lifted bar keeps its colour at full strength | no | f-chaser | not sure | One style check (opacity 1) on the bar of a sequence. No row says how a lifted thing looks. Second: r-access |
| 1048 | UX-33 the explainer pad stops on a second press | no | r-first60 | not sure | The pad of the explainer page. It changes the explainer's own model and sends nothing. Second: none |
| 1064 | UX-15 ${id}: every target is 44 px both ways | yes, 2 runs | r-access | sure |  |
| 1077 | UX-20 ${keys_} in a frame of ${id} sends ${command} | yes, 2 runs | f-undo | sure |  |
| 1091 | UX-20 ${keys_} in a frame of ${id} sends nothing | yes, 2 runs | f-undo | sure |  |
| 1099 | UX-20 Redo with nothing to redo sends nothing | no | f-undo | sure |  |
| 1106 | UX-20 a number key in a frame of the workspaces picks that workspace | no | r-access | not sure | A shortcut key. f-hid is the keyboard as an input of the surface. Second: f-hid |
| 1113 | UX-23 at 400 px a specimen of the kit is not squeezed | no | r-steady | not sure | A kit page of the catalog at 400 px, no product screen. Second: r-catalog |
| 1120 | UX-30 the review export has a name | no | r-catalog | sure |  |
| 1127 | #191 G1 a review taken back in one tab does not come back from a comment in another | no | r-catalog | sure |  |
| 1150 | #191 G1 an answer of the file that comes late does not undo what another tab wrote since | no | r-catalog | sure |  |
| 1181 | #191 G2 at 1280 px every tab strip of ${id} shows all its tabs, in every frame | yes, 3 runs | r-steady | sure |  |
| 1189 | #191 F-ring the focus ring of every tab of ${id} is drawn whole | yes, 3 runs | r-access | sure |  |
| 1218 | #191 F-row at ${width} px no control runs past its stage, on any page | yes, 2 runs | r-steady | sure |  |
| 1232 | #191 N Escape in the review notes keeps Learn | no | r-catalog | not sure | Escape in the notes field of the review must not end Learn. The product has no notes field. Second: f-midi |
| 1241 | #191 N Escape in one frame ends Learn in that frame only | no | f-midi | not sure | "Frame" is a catalog word: the product has one Learn. Second: r-catalog |
| 1253 | #191 N a field left with its own value between spaces shows it without them | no | f-patch | not sure | A rule of every field (spaces are cut), shown on one Patch field. Second: none |
| 1268 | #435 a tap on the track changes nothing | no | f-vc-widgets | not sure | No row says how a fader moves. f-vc-widgets names the slider, but the surface builder is not built. Second: r-access |
| 1278 | #435 a drag over half the travel from 20 ends at 70 | no | f-vc-widgets | not sure | Same as line 1268. Second: r-access |
| 1305 | #435 with the focus, one notch of ${deltaY} on "${says}" after ${keys} is one step, the pa... | yes, 4 runs | f-vc-widgets | not sure | Same as line 1268. Second: r-access |
| 1320 | #435 without the focus the wheel scrolls the page and the value stays | no | f-vc-widgets | not sure | Same as line 1268. Second: r-access |
| 1334 | #435 the thumb stays inside the track ${says} | yes, 2 runs | f-vc-widgets | not sure | Same as line 1268. This one is a drawing check. Second: r-steady |
| 1352 | #435 a fader held by hand has a pink thumb: ${id} | yes, 2 runs | f-monitor | not sure | Pink is the colour of "held by hand", a raw hold on the DMX screen. 1 of 2 runs is the kit page. Second: r-visible |
| 1366 | #435 touch: a touch drag moves the fader by the distance and the page does not scroll | no, in `test.describe` | f-vc-widgets | not sure | Same as line 1268. A finger moves it. Second: r-access |
| 1395 | #429 a stepper that is off keeps its row and says why once: ${id} ${where} | yes, 3 runs | r-why | sure |  |
| 1412 | #429 ${kind} with one option off say why once, under the group | yes, 2 runs | r-why | sure |  |
| 1433 | #430 the lamp of ${id} "${says}" has a ${ring} ring | yes, 4 runs | r-visible | not sure | Kit lamps, no feature. Off and ready differ by the ring, not only by colour. Second: r-access |
| 1439 | #430 an off lamp and a ready lamp differ inside their 12 px box | no | r-visible | not sure | Same as line 1433. Second: r-access |
| 1447 | #430 every fader on ${id} says it is vertical | yes, 3 runs | r-access | sure |  |
| 1462 | #430 a ${says} has aria-pressed ${pressed} | yes, 3 runs | r-access | sure |  |
| 1478 | #430 in Learn ${key === " " ? "Space" : key} on ${id} picks it once | yes, 6 runs | f-midi | sure |  |
| 1488 | #430 every universe tab is at least 44 px wide | no | r-access | sure |  |
| 1497 | #431 at 1280 px the rating says 4 of 5 on one line | no | r-catalog | sure |  |
| 1506 | #431 a refusal reads in the danger colour | no | r-catalog | not sure | The colour is of the "sent" line of the catalog, not of a control. Second: r-why |
| 1521 | #431 the trouble chip has a red lamp in every state | no | r-visible | not sure | It checks only the colour of the lamp, in each state of the chip. Second: f-health |
| 1535 | #431 the DJ link lamp when ${state}: ${colour}, ${fill} | yes, 5 runs | f-vdj | sure |  |
| 1544 | #431 the Picker page speaks of Latest and Highest | no | r-words | sure |  |
| 1549 | #431 an action button can carry a solid lamp in its colour | no | r-catalog | not sure | A specimen of the kit. No feature uses it by name. Second: r-visible |
| 1564 | #377 ${family} is loaded from the catalog's own files | yes, 2 runs | r-offline | sure |  |
| 1636 | #432 ${part} "${says}" keeps its Tab stop, says it is off and why, and does nothing | yes, 33 runs | r-why | sure |  |
| 1668 | #432 the list picker is a combobox that names its open list | no | r-access | sure |  |
| 1692 | #432 tabs whose picked one is off: Tab lands on the first open one, the arrows go on from... | no | r-access | sure |  |
| 1706 | #432 an arrow goes on from the focused option, not from the picked one | no | r-access | sure |  |
| 1715 | #432 tabs that are off keep one stop on the picked one, say why and pick nothing | no | r-why | sure | The title says "say why". The body has no assert for the reason |
| 1726 | #432 the action after off tabs keeps its Tab stop, says why and does nothing | no | r-why | sure |  |
| 1738 | #432 an off option of a choice that plays picks nothing on the way down | no | r-why | sure |  |
| 1753 | #432 Picker "${says}": the off option is described by its own line, its name does not hol... | yes, 2 runs | r-why | sure |  |
| 1764 | #432 a raw disabled element with a kit class looks as off as an aria-disabled one | no | r-why | not sure | A style rule: a raw `disabled` element looks like an off control. It says nothing about the reason. Second: none |
| 1781 | #432 an off search field shows no clear cross, and keeps its value | no | r-why | sure |  |
| 1798 | #432 Enter in an off text field submits no form around it | no | r-why | sure |  |
| 1830 | #433 the Top bar page: each control is as wide in every situation, Row 2 fits, Row 1 show... | no | r-steady | sure |  |
| 1856 | #433 without the engine the bar says it once, in the banner. Every off control points the... | no | r-why, r-steady | sure | Two rows: each off control gives the reason, and Blackout and the lamps keep their place |
| 1878 | #433 the trouble chip in "${name}" says "${says}", or is not there | yes, 4 runs | r-visible | sure |  |
| 1887 | #433 the Learn bar says the step, the Learn button keeps its width | no | f-midi, r-steady | sure | Two rows: the Learn bar says the step, and the Learn button keeps its width |
| 1924 | #433 in Learn mode, after a press on ${presses}, the Learn bar says "${says}", or is not there | yes, 4 runs | f-midi | sure |  |
| 1936 | #433 top.tempo.source from the feed: the box of the button under the words is not seen, h... | no | f-tempo | not sure | UX-26 (line 827) proves the words. This call adds: the box keeps its place. Second: r-steady |
| 1946 | #433 in Row 1 each control is as wide as alone on its own page: the page does not shrink... | no | r-steady | not sure | It compares the Top bar page with the page of each control: a check of two catalog pages. Second: r-catalog |
| 1966 | #433 in a window of ${width} px the bar is whole on screen, the index is there or folded... | yes, 3 runs | r-visible | not sure | The lamps and the banner are on screen at 1024 px. It also checks that the index of the catalog folds. Second: r-catalog |
| 1984 | #433 with the index folded, the crumb of the Top bar page goes back to the index | no | r-catalog | sure |  |

## 3. No row fits

No row of the list of today says what these 76 calls prove.

| Group | What the calls prove | Calls | Runs | Lines | Proposal |
|---|---|---|---|---|---|
| The catalog itself | the index, the search, a page for each control and each kit part, a frame for each situation, the "sent" line | 11 | 22 | 36, 48, 60, 79, 127, 162, 191, 205, 1506, 1549, 1984 | new row r-catalog |
| The review tool | a rating and a comment stay, two tabs do not lose them, the export | 10 | 10 | 275, 813, 840, 849, 872, 1120, 1127, 1150, 1232, 1497 | new row r-catalog |
| An off control or a refusal says why | the reason is on screen once and in the description, and a press does nothing | 18 | 85 | 179, 324, 668, 736, 764, 948, 957, 1395, 1412, 1636, 1715, 1726, 1738, 1753, 1764, 1781, 1798, 1856 | new row r-why |
| Keyboard, focus, screen reader, finger | arrows and Tab work, the focus ring is seen, a target is 44 px, an edge has contrast, a name and a state are said | 17 | 44 | 85, 249, 369, 456, 468, 897, 913, 929, 1064, 1106, 1189, 1447, 1462, 1488, 1668, 1692, 1706 | new row r-access |
| Widths and window sizes | a control keeps its width in each state, and nothing runs past its place at each width | 10 | 35 | 104, 117, 592, 1012, 1024, 1113, 1181, 1218, 1830, 1946 | new row r-steady |
| How a fader moves (#435) | a tap does not jump, a drag moves by its distance, the wheel moves one step, a finger moves it | 6 | 10 | 1268, 1278, 1305, 1320, 1334, 1366 | no new row: f-vc-widgets ("Slider"), weak. Or r-access |
| Singles | a draft says "not saved" (720), a lifted bar keeps its colour (1043), the explainer pad (1048), a field cuts spaces (1253) | 4 | 9 | 720, 1043, 1048, 1253 | no new row: the feature of the control (f-patch, f-chaser, r-first60), weak |

The review tool proves no product feature. The check of part 1b stops on a test with no row, so these calls need a row: r-catalog is the honest one.

### New rows (4)

| Id | Line for `requirements.md` | Calls |
|---|---|---|
| r-catalog | `\| r-catalog \| You see and rate each control in the catalog before a screen uses it \| Each control has a page: alone, and in each situation. A rating and a comment stay and come out in the export \|` | 21 (11 the catalog, 10 the review tool) |
| r-why | `\| r-why \| A control that is off, or an entry that the desk refuses, says why \| The reason is on screen once. A press on an off control sends nothing and changes nothing \|` | 18 |
| r-access | `\| r-access \| You can use every control with the keyboard alone or with a finger \| Tab reaches each control and you see the focus. A target is 44 px. A screen reader says the name and the state \|` | 17 |
| r-steady | `\| r-steady \| Nothing jumps and nothing is cut \| A control keeps its width when its words or its state change. At each window size no label is cut and nothing runs past its place \|` | 12 (10 as the first row, 2 as the second row) |

| Choice | New rows | Effect | |
|---|---|---|---|
| A | 4, as above | each row says one thing | recommended |
| B | 3: no r-why, its 18 calls go to r-visible | `e2e/live-press.spec.ts` `#432` has r-visible today. But r-visible lists LIVE, tempo, running items and Master, not a reason | |
| C | 5: one more row for "a fader moves by the distance of the drag, a tap does not jump" | 6 calls leave "not sure" | |

With choice A, the tag of `e2e/live-press.spec.ts` `#432 an off Blackout and an off pad...` can change from r-visible to r-why.

## 4. Rules that give the row

| Rule | Covers | Does not cover |
|---|---|---|
| The tag at the start of the title gives the row only for the tags in the table below | 31 calls | 88 calls: `#433` (10 calls, 6 rows), `#431` (6 calls, 4 rows), `#430` (6 calls, 3 rows), `UX-05` (4 calls, 3 rows), and the 17 titles with no tag |
| `#432`: r-why | 8 of its 11 calls | lines 1668, 1692, 1706: keyboard and screen reader, r-access |
| `#435`: f-vc-widgets, not sure | 6 of its 7 calls | line 1352, the pink thumb: f-monitor |
| A call that walks all controls inside one test takes the row of what it asserts, not of a control | lines 60, 127 (r-catalog), 324 (r-why), 1218 (r-steady) | |
| A call that opens only a kit page (`/#/kit/...`) tests no control of a screen: its row is what it asserts | 22 calls: r-why 9, f-vc-widgets 6, r-access 3, and 1 each of r-steady, r-visible, r-words, r-catalog | |
| A lamp of the top bar takes the feature that it shows, not r-visible. r-visible keeps the Now strip and the trouble chip | Recording f-record (491), DJ link f-vdj (1535), Lock f-kiosk (557, 579) | Lock is "not sure": f-golive also names it |

Tags that give one row for all their calls:

| Row | Tags | Calls |
|---|---|---|
| r-catalog | `UX-12`, `UX-30`, `#191 G1` | 7 |
| r-why | `UX-02`, `UX-11`, `UX-17`, `#429` | 6 |
| r-access | `UX-13`, `UX-14`, `UX-15`, `#191 F-ring` | 5 |
| r-steady | `UX-21, UX-22`, `#191 G2`, `#191 F-row` | 3 |
| f-osc | `UX-07` | 2 |
| f-midi | `UX-06` | 2 |
| f-tempo | `UX-26` | 2 |
| f-panic, r-offline, f-shell, f-health | `UX-01`, `#377`, `UX-18`, `UX-28` | 1 each |

### A loop can give each run its own row

| Fact | Source |
|---|---|
| `scripts/proof.mjs` reads the tags from the list that Playwright prints, one entry for each run | `playwrightTests`, `spec.tags` |
| The list has 330 entries for the 119 calls | I ran `--list --reporter=json` |
| So a loop table can hold a row in each line, and the call can pass it: `{ tag: \`@${row}\` }` | not tried: I changed no file |

Loops that mix features, where this helps:

| Line | Loop | Features in its runs |
|---|---|---|
| 162 | a press shows what is sent | 8: f-golive, f-tempo, f-midi, r-first60, f-playbacks, f-speed, f-songdir, f-shell |
| 736 | UX-31 typed text | 5: f-osc, the outputs, f-midi, f-looks, f-patch |
| 805 | UX-10, UX-27 choices with a picture | 3 or 4: f-matrix, f-patch, f-fixlib, f-looks |
| 386 | UX-05 dragged | 2: f-patch, f-chaser |
| 249 | a fader follows the keyboard | 2: Master (f-engine), f-monitor |

## Not sure: questions for the owner

The 36 calls fall into these questions.

| # | Question | Lines | Calls |
|---|---|---|---|
| 1 | `#435`, how a fader moves: f-vc-widgets, r-access, or a fifth new row | 1268, 1278, 1305, 1320, 1334, 1366 | 6 |
| 2 | The Lock lamp: f-kiosk or f-golive | 557, 579 | 2 |
| 3 | The loop "a press shows what is sent": r-catalog, r-headless, or a row for each run | 162 | 1 |
| 4 | A check of the catalog page with a product fact below it: r-catalog or the product row | 205, 1024, 1113, 1232, 1241, 1506, 1549, 1946, 1966 | 9 |
| 5 | The edge of a song section: f-songdir or f-timeline | 402, 417 | 2 |
| 6 | A lamp without a feature, or a check of one colour: r-visible, r-access or f-health | 1433, 1439, 1521 | 3 |
| 7 | A rule of every field, shown on a Patch field: f-patch or no row | 720, 1253 | 2 |
| 8 | One call, two features | 386 (f-patch, f-chaser), 962 (f-project, f-shell), 1936 (f-tempo, r-steady), 1352 (f-monitor, r-visible) | 4 |
| 9 | A choice with a picture: r-nomemory or f-fixlib | 805 | 1 |
| 10 | A check of the code or of one style value | 468, 1043, 1764 | 3 |
| 11 | The explainer pad: r-first60 or no row | 1048 | 1 |
| 12 | A number key picks a workspace: r-access or f-hid | 1106 | 1 |
| 13 | An empty lane of the Now strip is narrower: r-visible or r-steady | 636 | 1 |

## What I found on the way

| Line | Finding |
|---|---|
| 1715 | The title says "say why". The body has no assert for the reason |
| 1352 | The only call that stands on the line of its `for`. A search for lines that start with `test(` finds 118 |
| 1902 | A fixed wait of 500 ms holds the Learn button. The other tests wait for a state |
| 224, 311 | `e2e/live-press.spec.ts` repeats both with the engine and DMX bytes (Enter and Space on Blackout, blur and hidden) |
| 1564 | `e2e/status.spec.ts` repeats the font test for the app. The catalog test proves it only for the catalog page |
| 179, 324, 1636 | `e2e/live-press.spec.ts` `#432` repeats "off, says why, sends nothing" for Blackout and a pad, with the engine |
| 213, 224 | `e2e/press.spec.ts` opens these two catalog pages too, for a cancelled touch |
| all | No test of this file sends DMX. Each one reads the screen or the "sent" line of the catalog |

## What I did not do

- I ran no test. I ran only the list of Playwright.
- I did not try a tag from a loop variable.
- I did not read the control rows in `ui/src/controls/rows/` in full, only the lines of the controls in doubt.
