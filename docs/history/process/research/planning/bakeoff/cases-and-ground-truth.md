# Bake-off cases with ground truth

Helper for the planner, 2 Dec. Read only: issues, comments, `git show` on `origin/main`.

## Ranking

| # | Case | Sha | Defects | Found by | Contamination | Seen in |
|---|---|---|---|---|---|---|
| 1 | A. Top bar pages | `9f75f2a` | 10 (+6 owner, leaky) | Codex gpt-6.2-sol, reproduced by 3 Opus 5.5 verifiers; owner ratings | Opus verified the list; no Gemini, no Fable | running catalog, most also in code |
| 2 | E. Console pages | `9f75f2a` | 8 (+1 owner, leaky) | Codex gpt-6.2-sol, Opus verifiers | same as A | running catalog |
| 3 | D. Patch pages | `9f75f2a` | 9 | Codex gpt-6.2-sol, Opus verifiers (2 rows Opus-found) | same as A, slightly more Opus | running catalog, some in `act.ts`/`samples.ts` |
| 4 | B. Kit primitive pages | `c9a6820` | 12 | Gemini 4 Neon audit (#426), lead's cut, ux-review-2 note; 1 also by the #360 review | **Gemini wrote it, ux-review-2 verified every fix** | code and catalog |
| 5 | C. Top bar and page chrome | `c9a6820` | 9 (4 owner) | owner ratings + Gemini audit | Gemini wrote 5; owner text is in the tree | running catalog |
| 6 | F. Kit a11y and status page | `756000c` | 5 | #360 "rubber-duck" review (model not named) | none known | code and catalog |

Pick: **A, E, D** (ground truth not written by a contestant, same sha, three scopes that do not overlap). Add **B** only as a marked control case to measure the Gemini bias.

## How to run any case (applies to all)

| Point | What |
|---|---|
| Catalog command | at both shas `npm run ui` is the **product app** (5174). The catalog is `npm run catalog` = `vite ui/src/catalog --open`, port **5175**, strictPort. Use `CATALOG_REVIEWS=off npx vite ui/src/catalog` |
| Why `CATALOG_REVIEWS=off` | without it the dev server reads `docs/design/catalog-reviews.json` and each page's review box shows the owner's rating and comment (`ui/src/catalog/reviews-file.mjs:66-71`). That gives the owner defects away |
| Leaks in the tree | `docs/design/catalog-reviews.json` at both shas holds the owner comments (top bar, `console.autopilot.style`). At `c9a6820`, `research/ux-review/` holds Gemini's #391 review (incl. `issues/11-topbar-overflow-44px-targets-and-catalog-reviews.md`). The brief bans `research/`; add `docs/design/catalog-reviews.json` to the ban, or score owner rows apart |
| Fresh browser | reviews are also kept in the browser store; a fresh profile is clean |

---

## Case A. Top bar pages at `9f75f2a`

1. **Sha** `9f75f2a17c0252489e9f576aa6a0ecf42d5bcb36` (19 Nov). #188 says the findings were "reproduced one by one by three Opus 5.5 verifiers on commit 9f75f2a". Only `ca77e0f` (engine) touched `ui/` between it and the first fix. Spot checks at the sha: `FrameView.tsx:37-45` Space hold listens on the frame only; `Picker.tsx:86` `scrollIntoView` on the page; `catalog.css:100` `minmax(520px, 1fr)`; `kit.css:274` tabs `overflow-x: auto`.
2. **Scope** every catalog page whose address starts with `#/top.` (about 20: live, trouble, tap, tempo source, blackout, undo, redo, workspaces, learn, learn cancel, now strip, show and its menu, indicators).
3. **Ground truth**

| # | Defect | Source | Found by |
|---|---|---|---|
| A1 | `top.blackout`: Space held, then released outside the frame or the window loses focus: Blackout never lets go | [#188](https://github.com/abossard/bossylights/issues/188) UX-01 | Codex, Opus reproduced |
| A2 | `top.workspaces`: first arrow picks, focus falls to BODY, the second arrow does nothing | #188 UX-08 | Codex, Opus |
| A3 | Recording lamp: "armed" looks the same red as "recording" | #188 UX-09 | Codex, Opus |
| A4 | `top.now-strip`: lanes and decks ignore the frame's situation | #188 UX-09 | Codex, Opus |
| A5 | `top.learn`: Escape does not end Learn | [#189](https://github.com/abossard/bossylights/issues/189) UX-06 | Codex, Opus |
| A6 | Undo, Redo, workspace keys do nothing inside the frames (only Space works) | #189 UX-20 (nit) | Codex, Opus |
| A7 | Now strip and Workspaces at 400 px: main area stays 536 px wide | #189 UX-21 | Codex, Opus |
| A8 | Workspaces frames at 1,280 px: tabs cut at "Pa" | #189 UX-22 | Codex, Opus |
| A9 | Picking a tab scrolls the whole page away | #189 UX-24 | Codex, Opus |
| A10 | `top.tempo.source`: the row contradicts itself (feed name vs "Not there") | #189 UX-26 | Codex, Opus |
| A11 | Focus ring on a tab clipped to a 3 px sliver | [#189 comment](https://github.com/abossard/bossylights/issues/189#issuecomment-7031421575), [#191](https://github.com/abossard/bossylights/issues/191) F-ring ("already so before #189") | **Opus round-4 verifier** |
| A12 | `top.indicator.dj` and `top.indicator.autopilot` say "On" in the no-song frame while LIVE is off | [#188 comment](https://github.com/abossard/bossylights/issues/188#issuecomment-7030233836) "Not done" | **Opus round-3 verifier** (sha of that probe is later, `e91c437`) |
| O1-O6 | Owner, rated in the catalog: now strip "craped texte" 2/5; Blackout "needs stable width" 4/5; DJ lamp "green, orange or red" 4/5; Autopilot indicator "yellow back ground when on" 4/5; Cancel Learn "just pressing learn again" 1/5; "Learn itself should be learnable" | `docs/design/catalog-reviews.json` (in the tree at this sha: leak) | owner |

4. **Fix** `17379a6` (A1-A4), `6bd8dde` (A4 round 2), `e0aedcf` (A5-A10), `c01de21` (A11). Owner rows: now strip `91ff58d` (#428), DJ lamp `f80b77b` (#431); Blackout width #433 and Cancel Learn #436 still open.
5. **Contamination** Discovered by Codex gpt-6.2-sol ([#102 comment](https://github.com/abossard/bossylights/issues/102#issuecomment-7024550147): "224 routes, 2 widths, light and dark, 33 findings"). Three Opus 5.5 verifiers reproduced every row on this sha; A11 and A12 were found by Opus. No sign that Gemini or a Fable agent reviewed this sha. Gemini's #402 (1 Dec) restates the owner rows O1-O6 at a later sha.
6. **Seen** in the running catalog (keys, focus, widths 400 and 1,280 px). A1, A5, A7, A9 also by reading `FrameView.tsx`, `Picker.tsx`, `catalog.css`.

---

## Case E. Console pages at `9f75f2a`

1. **Sha** `9f75f2a17c0252489e9f576aa6a0ecf42d5bcb36`, same evidence as A. Spot checks: `samples.ts:36` `console.autopilot.on` carries `sub: "Waits for LIVE"` in every state; `kit.css:248` segments `calc(var(--target) - 4px)` = 40 px.
2. **Scope** every catalog page whose address starts with `#/console.` (30 pages).
3. **Ground truth**

| # | Defect | Source | Found by |
|---|---|---|---|
| E1 | `console.autopilot.on` says "Waits for LIVE" in every state; frame "Alone" says autopilot off while the button shows ready and pressed | #189 UX-25 | Codex, Opus |
| E2 | Kept pad: focus ring invisible, the kept outline wins over focus | #189 UX-14 | Codex, Opus |
| E3 | Offline pad, fader, XY: no `aria-disabled` on XY, reason not linked, fader and XY `tabindex=-1` so a keyboard user skips them without hearing why | #189 UX-17 | Codex, Opus |
| E4 | Fader track 1.72:1 and XY edge 1.36:1 against the stage | #189 UX-13 (nit for fader and XY) | Codex, Opus |
| E5 | `console.speed` segments 40 px, not 44 | #189 UX-15 (nit) | Codex, Opus |
| E6 | `console.speed`: first arrow picks, focus falls to BODY | #188 UX-08 | Codex, Opus |
| E7 | Drawer says "Button" where the row says "Pads" | #189 UX-29 | Codex, Opus |
| E8 | Console page tabs: focus ring clipped | #191 F-ring | Opus round-4 verifier |
| O7 | `console.autopilot.style`: "native dropdown is too ugly" 3/5 | `docs/design/catalog-reviews.json` (leak) | owner |

4. **Fix** `17379a6` (E6), `e0aedcf` (E1-E5, E7), `c01de21` (E8). O7: #402 asked for kit pickers; now #432 (open).
5. **Contamination** as A.
6. **Seen** in the running catalog (focus, keyboard, contrast, frame "Alone"). E1 and E5 also in code.

---

## Case D. Patch pages at `9f75f2a`

1. **Sha** `9f75f2a17c0252489e9f576aa6a0ecf42d5bcb36`, same evidence as A. Spot checks: `samples.ts:114` `patch.universes.search` labelled "Search lights"; `act.ts:121-124` a step sends the button's word.
2. **Scope** every catalog page whose address starts with `#/patch.` (36 pages).
3. **Ground truth**

| # | Defect | Source | Found by |
|---|---|---|---|
| D1 | `patch.grid.light` offline: chips, bars, handles look enabled and say no reason | #188 UX-02 | Codex, Opus |
| D2 | `patch.grid.light`: arrows and Shift+arrows send nothing, drags send "where it landed", readouts never change | #188 UX-05 | Codex, Opus |
| D3 | `patch.panel.add`: no frame for a used universe | #188 UX-11 | Codex, Opus |
| D4 | `patch.add.next`: clash frame says "On a clash", its row says "Pick a free address" | #188 UX-11 | Codex, Opus |
| D5 | Number fields: "Banana" + Enter sends, empty + Enter erases the value, Tab never saves; no refused state | #188 UX-31 | Codex, Opus |
| D6 | `patch.panel.size` takes Banana, 0, -3; universes unbounded | [#188 round 2](https://github.com/abossard/bossylights/issues/188#issuecomment-7028604508) B3 | **Opus verifier** |
| D7 | `patch.details.address` stepper: Higher sends nothing, the value does not step | #189 UX-19 | Codex, Opus |
| D8 | Colour order shows 3 of 6; wiring and model cards have no pictures | #189 UX-27 | Codex, Opus |
| D9 | `patch.universes.search` labelled "Search lights", the row says "Search universes" | #189 UX-29 | Codex, Opus |

4. **Fix** `17379a6`, `6bd8dde`, `e91c437` (D1-D6), `e0aedcf` (D7-D9).
5. **Contamination** as A; D6 Opus-found. Left out: #191 F-row (Item.row overflow), not confirmed at this sha.
6. **Seen** in the running catalog (type into fields, press steppers, read the "sends" line). D7-D9 also in `act.ts` and `samples.ts`.

---

## Case B. Kit primitive pages at `c9a6820`

1. **Sha** `c9a682098fa566f2437b154f36d58e6de29c87a6` (2 Dec, 02:15). Every ticket of the #426 cut says "Line numbers at main c9a6820". Spot checks at the sha: `Field.tsx:52,54` reason in both buttons; `Button.tsx:125` `aria-pressed = state() !== "off"`; `Fader.tsx` no `aria-orientation`, no wheel; `kit.css:196-198` thumb `margin-bottom: -7px`; `kit.css:244` tabs; `specimens.tsx:268` `HTP`, `LTP`; `Status.tsx:39` lamp without `data-fill`.
2. **Scope** catalog pages `#/kit/Field`, `#/kit/Picker`, `#/kit/Status`, `#/kit/Fader`, `#/kit/Button`, plus `#/console.fader` and `#/dmx.universe`.
3. **Ground truth**

| # | Defect | Source | Found by |
|---|---|---|---|
| B1 | Stepper that is off prints its reason twice and wraps to two rows | [#429](https://github.com/abossard/bossylights/issues/429) | Gemini audit F05 |
| B2 | Tabs and segments: an off option shows no reason | #429 | Gemini audit F05 |
| B3 | Off tab looks like an unpicked tab (same colour, no mark) | [#429 verification](https://github.com/abossard/bossylights/issues/429#issuecomment-7334429545) | **ux-review-2** |
| B4 | A Status lamp that is off draws a solid ring, like "ready" | [#430](https://github.com/abossard/bossylights/issues/430) a; cause found by the lead's check (`research/planning/426-tickets.md:60`) | Gemini audit F08, lead |
| B5 | Fader does not say it is vertical | #430 b; also [#374](https://github.com/abossard/bossylights/issues/374) | Gemini audit F08; #360 review |
| B6 | A toggle in "ready" says pressed | #430 c | Gemini audit F08 |
| B7 | Learn cannot pick a Fader or XY by keyboard (`console.fader`) | #430 d | Gemini audit F08 |
| B8 | Universe tabs 30 px wide (`dmx.universe`) | #430 e | Gemini audit F08 |
| B9 | A tap on a fader track jumps the value (owner decision Q3 says no jump) | [#435](https://github.com/abossard/bossylights/issues/435) | Gemini audit F07, owner decision |
| B10 | No wheel; 1 % pointer steps, a 0-255 fader cannot reach every value | #435 | Gemini audit F07 |
| B11 | Fader thumb hangs 5-7 px outside the track at 0 and 100 | #435 | Gemini audit F07 |
| B12 | Picker page says "HTP, LTP", banned words | [#431](https://github.com/abossard/bossylights/issues/431) e | Gemini audit F09 |

4. **Fix** `89f8d2d` (B1, B2, #446), `d147bc9` (B9-B11, #449), `d343b48` (B4-B8, #453), `f80b77b` (B12, #458). B3 open (#437/#432).
5. **Contamination: strong.** #426 says "UX audit of the catalog (Copilot, Gemini 4 Neon)"; ux-review-2 (Gemini 4 Neon) reviewed every plan and verified every fix of these tickets. B9 is the written spec at this sha (`docs/design/controls.md:1329` "A press on the track jumps the level"): a reviewer who follows the docs will not flag it.
6. **Seen** in code for all; in the catalog for B1-B4, B8-B12.

---

## Case C. Top bar and page chrome at `c9a6820`

1. **Sha** `c9a682098fa566f2437b154f36d58e6de29c87a6`. Spot check: `kit.css:368` strip pills `flex: 1 1 0`.
2. **Scope** catalog pages `#/top.now-strip`, `#/top.indicator.dj`, `#/top.trouble`, `#/top.blackout`, `#/top.learn.cancel`, `#/console.pad`, at 1,024 and 1,280 px.
3. **Ground truth**

| # | Defect | Source | Found by |
|---|---|---|---|
| C1 | Now strip cuts "Cued: Sunrise, Mira" at 1,024 px | [#428](https://github.com/abossard/bossylights/issues/428); owner 2/5 "craped texte" | owner, Gemini audit F04 |
| C2 | Frame "alone" says nothing held, no song, and shows a held look and a cued song | #428 | Gemini audit F04 |
| C3 | DJ lamp has only ready/on/off, no orange or red | #431 d; owner 4/5 | owner |
| C4 | `top.trouble` row promises a red lamp, has none | #431 c | Gemini audit F09 |
| C5 | Rating label "4 of 5" stacks one word per line | #431 a | Gemini audit F09 |
| C6 | A refusal (`.c-refused`) and menus have no style | #431 b | Gemini audit F09 |
| C7 | Every non-menu-bar page draws an empty "Window closed" frame | [#439](https://github.com/abossard/bossylights/issues/439) | Gemini audit F10 |
| C8 | Blackout grows 32 px when off; top bar 1,785 px in a 1,024 px window | [#426](https://github.com/abossard/bossylights/issues/426) F03, [#433](https://github.com/abossard/bossylights/issues/433); owner 4/5 "needs stable width" | owner, Gemini audit |
| C9 | Cancel Learn is a second button for what Learn already does | owner 1/5, [#436](https://github.com/abossard/bossylights/issues/436) | owner |

4. **Fix** `91ff58d` (C1, C2), `f80b77b` (C3-C6), `259bb74` (C7). C8 #433 and C9 #436 open.
5. **Contamination** Gemini wrote C2, C4-C8; ux-review-2 verified the fixes. Owner rows C1, C3, C8, C9 leak through `docs/design/catalog-reviews.json` and the review box unless `CATALOG_REVIEWS=off`.
6. **Seen** in the running catalog only (widths, frames, chrome).

---

## Case F. Kit accessibility and the status page at `756000c`

1. **Sha** `756000c979665d8318d04e296e910a1a195b8ece`, the pin of the #360 review.
2. **Scope** `#/kit/Fader`, `#/kit/Picker`, `#/console.autopilot.style`, `#/top.workspaces`, and the product page (`npm run ui`, needs an engine).
3. **Ground truth** [#374](https://github.com/abossard/bossylights/issues/374): fader without orientation; list picker trigger is no combobox (`aria-controls` null, listbox without id); a tab group whose picked tab is off has 0 Tab stops; arrows start from the value, not the focused option. [#373](https://github.com/abossard/bossylights/issues/373): a `/version` that never answers leaves "connecting" forever, no live region. Found by the #360 "rubber-duck" domain review (Subagent D, model not named).
4. **Fix** `d343b48` (orientation only); the rest open (#432, #373).
5. **Contamination** none known.
6. **Seen** in code and DOM; few defects, mostly screen-reader semantics. Weakest case.

## Not verified

- The full Codex report (33 findings) is not in the repo or the local notes; only the 31 confirmed rows in #188 and #189.
- A3, A4, A12, D1-D9, E2-E4 were not reproduced by me in a browser; I rely on the verifiers' "reproduced on 9f75f2a" and on code spot checks.
- A11 and E8 (focus ring clipped): #191 says "already so before #189", not "at 9f75f2a"; the `overflow-x: auto` rule is there at the sha.
- Whether ux-review-2 is the same pane that ran the #426 audit: the issue names only "Copilot, Gemini 4 Neon".
- Whether an old sha installs and runs cleanly today (`npm install` in the worktree).
