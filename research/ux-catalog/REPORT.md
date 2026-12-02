# UI/UX Catalog Audit and Refinement Report

Baseline: `npx playwright test -c ui/src/catalog` passed `189 / 189` checks. Live Chromium probes (`1280x800`, `1024x768`, `820px`), contrast/CVD math, `engine-api.ts` diffs, `PlaybackControls.tsx` parity, and the owner's 5 real `.qxf` fixtures exposed 10 structural and visual gaps.

```mermaid
flowchart LR
  H["F01 First look & IA<br/>0 live controls on Home"] --> G["Catalog as teaching<br/>+ #102 build gate"]
  D["F02 Spec & .qxf drift<br/>7 remove, 22 API cmds missing"] --> G
  L["F03-F05 Layout & width<br/>1,785 px top bar, Now strip,<br/>broken Steps"] --> K["Kit primitives<br/>reused by product UI"]
  E["F06-F08 Booth safety<br/>1.72:1 borders, Fader jump,<br/>Learn keyboard & ARIA"] --> K
  C["F09-F10 Chrome & matrix<br/>7 missing CSS classes,<br/>missing Blackout/Clash/Cell"] --> G
```

## Audit Snapshot

| Source checked | Measured result |
|---|---|
| Live catalog routes swept (`1280x800`, `1024x768`, `820px`) | `240` routes (`Home`, `11` primitives, `228` controls), `0` console errors |
| Controls shifting width across states | `62` of `228` (up to `+150 px`; Blackout `+32 px` offline) |
| Top Bar Row 1 width sum (`alone` / `offline`) | `1,785 px` / `2,195 px` (target shell: `1,024 px`) |
| Controls failing WCAG 1.4.11 (`< 3:1` edge) | `110` plain buttons + segments/cards/pictures/tiles (`--line` = `1.72:1`) |
| ARIA & keyboard failures | `14` vertical sliders missing orientation, `5` ready toggles with `aria-pressed="true"`, Learn unreachable by keyboard on Fader/XY/Picker |
| Engine contract drift (`commands.ts` vs `engine-api.ts`) | `104` catalog names vs `37` real commands; `22` real commands missing |
| Undefined CSS classes in catalog TSX | `7` (`.c-refused`, `.c-menu`, `.c-unsaved`, `.c-menubar`, `.c-homepage`, `.c-copy`, `.c-drawing`) |
| Standing rule check (`VJ`, `heads`, `HTP/LTP`, `em dashes`) | `0` VJ leaks, `0` em dashes in catalog, `1` forbidden `HTP/LTP` specimen (`specimens.tsx:268`), `0` multi-cell/segment controls, `Item.cell`/`Picker.segments` terminology collision |

---

## Ranked Top 10

| Rank | ID | Finding | Key measurement | Effort |
|---:|---|---|---|---|
| 1 | **F01** | First-look `#/` teaches none of Bossylights' concepts; 239-link sidebar is unusable | `0` live controls on Home; `8,453 px` sidebar (`15.5` scroll pages, `32 px` links) | **M** |
| 2 | **F02** | Catalog drifted from `#239` channel model, real `.qxf` fixtures, and `engine-api.ts` | `7` `remove` + `40` `change` ghosts live; `22` real commands missing; `UNIVERSES=64` vs `1,024`; `0` cell/segment or 16-bit controls | **L** |
| 3 | **F03** | Top Bar width paradox: 4 lamps reserve `756 px` while Blackout still jumps `+32 px` | Row 1 sum = `1,785 px` (`4 x 189 px` lamps + `224 px` Learn); `62` non-lamp buttons jump when off | **M** |
| 4 | **F04** | Now strip (`top.now-strip`) still crushes deck text (owner `2/5`) and contradicts its fact | Deck 2 chopped to `"Cued: Sunris..."` (`115 -> 94 px`) beside empty `"nothing"` lanes | **S** |
| 5 | **F05** | `Field.steps` breaks into 2 mangled rows with duplicate reason when off | `"Engine not connected"` shown twice; `x2` wraps under `/2` (`kit-field.png`) | **S** |
| 6 | **F06** | Dark-booth visibility, WCAG 1.4.11 edge contrast, and CVD token collisions | `--line` = `1.72:1`; fader fill = `1.23:1`; `12 px` dashed lamp merges solid; Manual+Clash = `1.12:1` (tritanopia dist `24`) | **M** |
| 7 | **F07** | Live-booth control ergonomics: Fader tap-jump & overhang, XY `hue 8 / strength 80`, Pad `kept` clip | Fader jumps on `pointerdown`, thumb overhangs `5 px`; `XY.position` = `5.4°/step` on `540°` mover | **M** |
| 8 | **F08** | Kit accessibility & Learn keyboard gaps across `228` routes | Keyboard cannot Learn Fader/XY/Picker; `14` sliders lack `aria-orientation`; split disabled focus; `30 px` DMX tabs | **S** |
| 9 | **F09** | Catalog chrome defects: crushed `"4/of/5"`, unstyled refusals/menus, offline Google Fonts, `HTP/LTP` | Rating label `12 x 51 px`; `.c-refused`/`.c-menu`/`.c-unsaved` have `0` CSS; `top.trouble` lacks promised lamp; `0` offline fonts | **S** |
| 10 | **F10** | Situation matrix misses Blackout, Clash, Multi-cell, and Refusal while emitting `225` empty `"Window closed"` cards | `98.7%` of `Window closed` frames are noise; `38` real `Refusal` types have no kit slot | **M** |

---

## Detailed Findings

### F01: First-Look Teaching Gap on `#/` and 239-Link Sidebar

![F01 First-Look Teaching Gap](shots/annotated/F01-home-first-look.png)

| Field | Detail |
|---|---|
| **What is wrong** | `#/` opens with `247` words of text, `3` monochrome tables, and `0` live controls, diagrams, or Running Order colours. `"The kit"` stretches to `y=861`, pushing `"A page, frame by frame"` below the `800 px` fold. The sidebar dumps `239` flat links (`32 px` tall, `8,453 px` total = `15.5` scroll pages), with `79` under `Button action`. Counters still show `"16 rated"` and `"7 remove / 40 change"` even after `#102` approval. |
| **Why (heuristic & evidence)** | **Norman's Conceptual Model** and **Owner Standing Rule** ("the first look must teach the concepts while it shows them; visual first, few words"). **Wickens' Cognitive Load**: an ADHD visual learner cannot absorb Manual > Show > Autopilot, Hold vs Release, or Primitive -> Control from a text spreadsheet. **Fitts's Law**: `32 px` sidebar links fail the `44 px` touch rule. |
| **Proposal** | Replace `#/` above the fold with a live **"How Bossylights Reads in 15 Seconds"** strip (zero prose walls): (1) 3 live interactive rank chips/pads (`Manual` pink > `Show` cyan > `Autopilot` marigold) with a live `NOW` flag and `Release` button showing Hold vs Release; (2) a visual 4-mark legend (`Solid = now`, `Outline = ready`, `Dashed = off / waiting`, `Paper = primary / selected`); (3) a compact visual primitive gallery (1 mini live specimen per primitive, clicking straight to `/kit/<P>`). Group the sidebar by **Screen (with collapsible sections)** or **Primitive** via a 2-option toggle, make sidebar items `44 px` high, and add a filter for `Needs decision` / `Approved` / `All`. |
| **Builder check** | Playwright at `1280x800` asserts `#/` renders live `Pad`, `Button`, and `Status` specimens above `y=800`, interactive click demonstrates Manual covering Autopilot, sidebar group toggle collapses `Button action`, and nav links measure `>= 44 px` high on touch viewport. |
| **Effort** | **M** |

Proposed `#/` above-the-fold layout:

```mermaid
flowchart TB
  subgraph ABOVE["Above the fold on #/ (1280 x 800, 0 prose walls)"]
    direction TB
    A["1. Who wins (live mini demo)<br/>Press Manual pink pad -> covers Show cyan & Autopilot marigold -> Release brings them back"]
    B["2. Four visual marks (live Status specimens)<br/>Solid = now | Outline = ready | Dashed = off/waiting | Paper = NOW / primary"]
    C["3. 11 Primitives visual grid (1 live control tile each -> click opens /kit/Primitive)"]
  end
  ABOVE --> D["Below fold: Screen coverage matrix + Review export"]
```

---

### F02: Catalog Drift from `#239` Channel Model, Real `.qxf` Fixtures, and `engine-api.ts`

![F02 Spec Drift](shots/annotated/F02-removed-and-drift.png)

| Field | Detail |
|---|---|
| **What is wrong** | (1) `7` controls marked `remove` (`top.learn.cancel`, `console.surprise`, `looks.back`, `patch.fixtures.order`, `dmx.output.row`, `inout.tempo.tap`, `inout.out.test`) and `21` `"In the mockup..."` descriptions still render as live catalog specs. (2) `commands.ts` lists `104` invented pre-build names; `22` of the `37` real Rust `Command` variants in `ui/src/engine-api.ts` are absent (`Patch`, `PatchStrip`, `Move`, `Unpatch`, `SetProperty`, `UpdateGrab`, `PutStep`, `PutPattern`, `PutSequence`, `SetMixRules`, `SetInternalTempo`, `SetAcceptableDelay`). (3) `spec.ts` hardcodes `UNIVERSES = 64` vs the owner's `1,024` universes (`owner-rules.md`). (4) `looks.step.*` hardcodes `24` property controls while omitting capabilities present in the owner's 5 real `.qxf` fixtures (table below), omits Laser safety arm/disarm (`r-laser-safe`), and omits a kit refusal slot (`PlaybackControls.tsx` had to roll its own `<p class="refusal" role="alert">`). (5) **Terminology collision**: the owner's rule is `"cells" not "heads" (a segment = cells addressed together)`, yet the kit uses `Item.cell` for a DMX channel square and `Picker.segments` for segmented buttons, with zero fixture cell/segment control. |
| **Why (heuristic & evidence)** | **Single Source of Truth / Nielsen #2 (Match System and Real World)**. Issue `#102` makes the catalog the build gate for real UI tickets; stale commands, removed controls, and missing `.qxf` controls guarantee rework on every screen ticket. |
| **Proposal** | (1) Archive the `7` removed controls out of the live index into a collapsed `"Removed (7)"` audit drawer and rewrite the `40` `change` rows in present tense (drop `"In the mockup..."`). (2) Generate or type-check catalog `commands.ts` against `ui/src/engine-api.ts` with an explicit `built` vs `planned` badge. (3) Update `UNIVERSES` in `spec.ts` when `engine-core` raises `MAX_UNIVERSES` (keep test lock). (4) Replace the `24` hardcoded `looks.step.*` pages with **metadata-compiled control archetypes** (Colour multi-emitter, Position + 16-bit fine + hybrid spin, Named-range picker, Continuous channel fader, Cell/Segment scope bar, Maintenance action) proven against the 5 `.qxf` fixtures, plus a Laser Arm interlock control (`r-laser-safe`) and a `Status` / inline refusal slot in `ui/src/kit/`. (5) Rename `Item.cell` -> `Item.channel` and `Picker.segments` -> `Picker.choices` (or `Picker.buttons`) so `"cell"` and `"segment"` mean ONLY fixture cells and segments across the entire codebase (see Owner Decision Q2). |
| **Builder check** | Automated contract test verifies `0` `remove` controls in active catalog routes, every `engine-api.ts` `Command` appears in `commands.ts`, every channel across the 5 `.qxf` files maps to a catalog archetype, and `PlaybackControls.tsx` imports refusal UI from `ui/src/kit/`. |
| **Effort** | **L** |

**Raw `.qxf` Fixture Falsification Table (Owner's 5 Real Fixtures vs Current Catalog)**

| Fixture (`.qxf`) | Real channels & structure | Catalog coverage today | Gap exposed |
|---|---|---|---|
| **Varytec Hero Spot Wash 140** (23ch) | 2 optical engines (`Spot` + `Wash`), 16-bit `Pan/Tilt` + fine, `Color wheel` (14 slots + split + CW/CCW spin), 2 gobo wheels + shake + rotation, `Focus`, `Prism`, `RGBW`, `CTO`, `Reset` | Partial (`looks.step.dimmer.part`, `colour.slot`, `gobo`, `prism`, `patch.details.reset`) | No 16-bit fine aim on `XY`; no multi-engine grouping (`Spot` vs `Wash`); `XY.colour` is RGB-only (no `White` emitter control) |
| **Eurolite LED IP PIX Strobe Frost** (35ch) | `4` Warm White segments + `4` Cold White segments + `8` RGB segments + `Strobe white` + `Strobe RGB` + `Frost` + `W-CTO` (`3200K-6600K`) + `Background RGB` | Fails | No **cell / segment selector** (`"cells"`, `"segment = cells addressed together"`); no Warm+Cold white dual emitter or Kelvin CTO control |
| **Stairville Beam Ball 100 Quad LED** (49ch, authored by owner) | 16-bit `Pan/Tilt`, `Tilt` mixes `0..191` fixed position AND `192..255` endless CW/CCW spin; `10` RGBW cells (`LED 1..10`); `Master Dimmer`; `Strobe`; `Reset` | Fails | No 10-cell / 2-side segment picker; `XY.position` assumes `0..100` linear tilt and cannot represent hybrid fixed-position + endless-rotation `Tilt` channel |
| **Cameo Thunderwash 600 UV** (4ch) | `UV Dimmer`, `Strobe`, `Flash duration (1ms-510ms)`, `Sound` | Partial (`looks.step.channel` fallback) | No UV emitter badge; `Sound` safety rule ("never moves unless look or hand sets it") is untested in catalog frames |
| **Stairville Hz-200 DMX** (2ch) | `Haze (0-100%)`, `Fan Speed (0-100%)` | Partial (`dmx.channel.fader`) | No "Haze / direct channel hold" Console fader specimen showing immunity to Blackout and Master |

---

### F03: Top Bar Width Paradox (`1,785 px` Sum) While Non-Lamp Controls Still Jump

![F03 Top Bar Width Paradox](shots/annotated/F03-width-explosion-and-shift.png)

| Field | Detail |
|---|---|
| **What is wrong** | Two opposite bugs from the same mechanism (`linesOf()` in `compose.ts`): (1) All 4 LIVE indicators hold `.k-ghost` for `"Engine not connected"`, blowing each lamp to **`189 px`** (`756 px` for 4 lamps alone!). `top.learn` holds `"Move a control on the hardware"` inside the button, blowing `"Learn"` to **`224 px`** (`239 px` offline). Measured Top Bar Row 1 sum = **`1,785 px`** (`2,195 px` offline, excluding logo, 38 px tempo, beat dots, Master fader, and gaps) for a **`1,024 px`** target screen. (2) Conversely, `linesOf()` skips `off` reasons on non-lamps, so **`62` buttons jump horizontally** when disabled: `top.blackout` (`111 -> 143 px`, `+32 px`), `console.running.release-all` (`105 -> 143 px`, `+38 px`), `top.tap` (`57 -> 143 px`, `+86 px`), `dmx.channel.full` (`57 -> 207 px`, `+150 px`). |
| **Why (heuristic & evidence)** | **Fitts's Law & Spatial Constancy** (a shifting button mid-show causes mis-taps in the dark) and **Owner's `top.blackout` review (`4/5`)**: `"needs stable width"`. Reserving `"Engine not connected"` inside every individual top-bar widget breaks the entire `1,024 px` layout because the catalog tests controls in isolation and never sums the bar. |
| **Proposal** | (1) Separate **shell-wide faults** (`Engine not connected`) from **per-control off reasons**: when the engine disconnects, the top-bar Trouble chip/banner owns `"Engine not connected"` once; individual top-bar controls dim/disable cleanly with `aria-describedby` pointing to the banner instead of printing `"Engine not connected"` 12 times. (2) Move Learn's step instructions (`"Pick a control"`, `"Move a control on the hardware"`) out of the `Learn` button's `sub` into the Learn bar (as `top.learn`'s own `feedback.screen` already states), shrinking `top.learn` from `224 px` to `~72 px`. (3) Shrink the 4 LIVE lamps from `189 px` to `~86-98 px` each (holding only `Ready` / `Armed` / `On`), bringing Row 1 under `1,024 px`. (4) Center `.k-btn-text` or cap `holds` width on live buttons like `Blackout` and `Release all` so they never jump across normal states AND don't leave a hollow right margin. |
| **Builder check** | Add a composite **"Shell Top Bar at 1024 px"** layout test in `catalog.spec.ts` asserting `sum(Row 1 widths) <= 1024 px` with `0` horizontal overflow and `deltaWidth === 0` across all live state transitions on `Blackout`, `LIVE`, `Release all`, and the 4 lamps. |
| **Effort** | **M** |

---

### F04: Now Strip (`top.now-strip`) Still Crushes Deck Text and Contradicts Its Frame Fact

![F04 Now Strip Crushed](shots/annotated/F04-now-strip-crushed.png)

| Field | Detail |
|---|---|
| **What is wrong** | Owner rated `top.now-strip` **`2/5`** (`"craped texte in the preview, not so cool"`), and it is still broken. In `kit.css:323`, every lane and deck pill gets `flex: 1 1 0` (equal 20% width slices). Empty `"nothing"` lanes waste space while Deck 1 (`Playing: Night drive, Kaito`, `147 px`) and Deck 2 (`Cued: Sunrise, Mira`, `115 px`) get crushed to `94 px` (`"Cued: Sunris..."`) at `1024x768`. Second bug: the `Alone` frame's own fact states `"nothing held, no song"`, yet renders `Manual: Warm wash` and `2: Cued: Sunris...`. |
| **Why (heuristic & evidence)** | **Nielsen #1 (Visibility of System Status)** and **#4 (Consistency)**: a lighting operator glancing at the Now strip from Patch or Looks needs to read the active song title, not `"Sunris..."`, and the catalog's `Alone` frame must match its stated usual state. |
| **Proposal** | Change `.k-item[data-kind="strip"]` layout from uniform `flex: 1 1 0` to **content-weighted flex**: empty `"nothing"` lanes and `"Stopped"` decks take `flex: 0 1 auto` (compact), active running lanes get `flex: 1 1 auto`, and the `Playing` / `Cued` deck gets `flex: 2 1 180px` with full song title priority (dropping redundant `"Playing:"` prefix since the solid paper fill already means Playing per `DESIGN.md`). Align `top.now-strip` `Alone` sample to empty lanes + stopped decks so it matches `"nothing held, no song"`, and show running lanes + decks in the `holding` and `song` frames. |
| **Builder check** | Playwright at `1024x768` asserts `scrollWidth <= clientWidth` (zero ellipsis truncation) on the playing deck title in `top.now-strip` `song` frame, and asserts `Alone` shows no held look and no cued/playing song. |
| **Effort** | **S** |

---

### F05: `Field.steps` Collapses Into Two Mangled Rows With Duplicate Reason When Off

![F05 Field.steps Broken](shots/annotated/F05-steps-off-broken.png)

| Field | Detail |
|---|---|
| **What is wrong** | When `Field.steps` is disabled (`off="Engine not connected"`), `Field.tsx:48-50` passes `off` into **both** the `less` and `more` `<Button>` children. Each button grows to fit `"Engine not connected"`, repeating the exact same reason twice and causing `.k-steps` (`flex-wrap: wrap`) to kick the `more` button onto a second line below `less`, leaving the `Measure / 4 beats` reading orphaned on row 1. Related kit bug: `Picker.segments` and `Picker.tabs` accept `option.off` and disable the button, yet render **no reason text at all** (`Picker.tsx:104`). |
| **Why (heuristic & evidence)** | **Gestalt Law of Proximity / Symmetry** and Bossylights' core rule: `"Off means: with its reason"`, once, clearly attached to the control. Broken wrapping destroys alignment inside Patch (`Address`, `Order`) and Looks (`Measure`, `Width`). |
| **Proposal** | In `Field.tsx`, when whole-control `props.off` is set, disable both step buttons cleanly **without** per-button reason text (`aria-disabled` / `disabled`) and render **one single** `<span class="k-reason">{props.off}</span>` underneath the horizontal `[less] [value] [more]` row (matching `Fader`, `XY`, `Picker`, and `Field.text`). Reserve per-button `lessOff` / `moreOff` only for single-limit stops, displayed below the stepper row rather than inflating one button asymmetrically. In `Picker.tsx`, render `option.off` on `segments` and `tabs` too (or disallow per-option `off` on them via types). |
| **Builder check** | Playwright on `/kit/Field` (`steps, off`) and `/patch.details.address` (`no-engine`) asserts all 3 stepper parts share one horizontal baseline (`max(top) - min(top) <= 4 px`) and `"Engine not connected"` appears `count === 1`. |
| **Effort** | **S** |

---

### F06: Dark-Booth Visibility, WCAG 1.4.11 Borders, and Colour-Vision (CVD) Collisions

![F06 Contrast and CVD](shots/annotated/F06-contrast-and-cvd.png)

| Field | Detail |
|---|---|
| **What is wrong** | Computed WCAG 2.1 + CVD measurements across `kit.css` reveal 5 visibility failures on dimmed booth displays: (1) **`--line` (`#46413a`) = `1.72:1` vs `--bg` (`1.55:1` vs `--s1`)**, failing WCAG 1.4.11 (`>= 3:1` for UI boundaries) on `110` plain `Button`s, `Picker.segments/cards/pictures`, `Item.tile/chip`, `Item.row:disabled`, and disabled outlines (`#189` added `--edge` `3.44:1` only to Field/Fader/XY/List). (2) **Fader fill** (`--s2` on `--s1`) = **`1.23:1`** (barely visible on `kit-fader.png`). (3) **Plain Block** (`--s2` on `--bg`) = **`1.36:1`** (`kit-block.png`). (4) **`Block` `manual, clash`** stacks `--danger` (`#ff4a3d`) directly on `--layer-manual` (`#ef3e7b`) = **`1.12:1`** (`tritanopia RGB dist = 24`, nearly invisible!). (5) **`ok` (`#5fcf80`) vs `mute` (`#c4bbad`)** = **`1.03:1`** (`deuteranopia dist = 41`), and **`picked` vs `lifted` Block** differ only by a `2 px` inner ink line. |
| **Why (heuristic & evidence)** | **WCAG 2.1 SC 1.4.11 (Non-Text Contrast >= 3:1)**, **SC 1.4.1 (Use of Colour)**, and dark-booth viewing conditions (off-axis laptop screen at 20% brightness + ~8% male red-green CVD prevalence). |
| **Proposal** | (1) Promote `--edge` (`#756e62`, `3.44:1`) to every interactive control border (`Button`, `Picker.segments/cards/pictures`, `Item.tile/chip`, disabled outlines at `3:1` with `dashed` style distinguishing off from on); keep `--line` (`1.72:1`) strictly for non-interactive dividers and grid lines. (2) Raise Fader fill contrast to `>= 3:1` against `--s1` (e.g. `#6b6459` or a `4 px` paper/manual-pink spine inside the fill). (3) Separate `clash` from fill with a **`2 px` `--ink` separator + diagonal hazard hatch or `CLASH` pill** so red never touches pink directly. (4) Pair `ok` / `warn` / `danger` lamps with distinct words (`Linked` / `Searching` / `Lost`) and shape/icon cues, never colour alone. (5) Differentiate `lifted` blocks with a `2 px` dashed outer halo + `"Moving"` label or diagonal corner tick so `picked` and `lifted` are instantly distinct. |
| **Builder check** | Automated contrast test over computed CSS tokens asserts `>= 3.0:1` for every interactive component border and fader fill against its container, and asserts clash bars carry an `--ink` separator (`>= 4.5:1` separation from fill). |
| **Effort** | **M** |

---

### F07: Live-Booth Control Ergonomics (Fader, XY, Pad)

![F07 Fader Ergonomics](shots/annotated/F07-fader-ergonomics.png)

| Field | Detail |
|---|---|
| **What is wrong** | (1) **`Fader.tsx:32`** calls `follow(e)` immediately on `pointerdown` anywhere on the track, jumping Master/Haze/Dimmer to `0%` or `100%` from an accidental brush in the dark. Thumb overhangs track by **`5 px`** at `0%` (crowding `"Master"`) and `100%` (`kit-fader.png`). `FaderProps` has **no `held` (Manual pink) state** (unlike `XY`) and **no 16-bit coarse+fine precision**. (2) **`XY.tsx`** reads `"Colour: hue 8, strength 80"` (non-standard `"strength"` and arbitrary `0-100` hue instead of `0-360°` + plain colour name like `"Warm orange"`), and `XY.position` moves in `1%` steps (`5.4°` per step on a `540°` moving head, impossible to focus an `18°` beam). (3) **`Pad.tsx` (`kit-pad.png`)**: `kept` `box-shadow: inset 0 0 0 3px` is hidden behind `.k-pad-field` along the top edge (looks like an open U-cup), and the `9 px` white `mapped` corner square vanishes against white look swatches. |
| **Why (heuristic & evidence)** | **Nielsen #5 (Error Prevention)**, **Fitts's Law / Dark-Booth Motor Control**, and **Bossylights Theory (`theory.md` idea 2: "coarse + fine move as one 16-bit value")**. |
| **Proposal** | (1) Inset fader thumb travel (`calc(7px + (100% - 14px) * value)`) so thumb never overhangs track; add optional `held?: boolean` (pink thumb/fill when held by hand) and `precision?: "8bit" | "16bit"` (Shift+drag or slow-drag fine gear). Decide tap-to-jump vs drag-only/thumb-catch for live faders (Owner Decision Q3). (2) On `XY.colour`, show plain colour name + `hue 29°, sat 80%` (or hex/RGB); on `XY.position`, support Shift+drag / fine gear (`0.1%` or 16-bit) and fixture-metadata degrees (`pan 335°, tilt 76°`) when known. (3) Render Pad `kept` border on `::after` (above `.k-pad-field`) so the pink frame is complete on all 4 sides, and give `.k-mapped` a `2 px` `--ink` double-frame or corner notch so it reads on `#ffffff` swatches too. |
| **Builder check** | Playwright asserts `thumb.top >= track.top` at `100%` and `thumb.bottom <= track.bottom` at `0%`, `Pad` `kept` border paints above `.k-pad-field`, and `Fader` supports `held` pink visual state. |
| **Effort** | **M** |

---

### F08: Accessibility, `12 px` Dashed Ring Failure, and Learn Keyboard Gaps

![F08 Accessibility and Lamp Ring](shots/annotated/F08-aria-and-lamp-ring.png)

| Field | Detail |
|---|---|
| **What is wrong** | (1) **`Status.lamp` `dashed` ring (`kit-status.png`)**: at `12 px` diameter with `2 px` border and `border-radius: 50%`, Chromium merges CSS dashes into a **solid circle indistinguishable from `outline`** (only strikethrough text tells `Ready` from `Off`!). (2) **Learn mode keyboard failure**: `FrameView.tsx:106` intercepts only `pointerdown` and `click`; pressing `ArrowUp`/`ArrowRight`/`Enter`/`Space` on `Fader`, `XY`, or `Picker` in Learn mode sends **nothing** (keyboard users cannot map 62 controls!). (3) **14 Faders** omit `aria-orientation="vertical"` (defaulting screen readers to horizontal). (4) **5 three-state toggles** (`top.indicator.*`, `console.autopilot.on`) emit `aria-pressed="true"` for BOTH `ready` AND `on` (`Button.tsx:113`). (5) **Split-brain disabled focus**: `Fader` and `XY` keep `tabindex="0" aria-disabled="true"` so keyboard users hear why they are off, while `Button`, `Pad`, `Picker`, `Field`, `Item`, `Block`, `Handle` drop keyboard focus when off. (6) **Sub-44 px targets**: `dmx.universe` tabs measure `30-34 px` wide (`< 44 px`), and `Picker.segments` `small` measures `26 px` tall (`spec.ts` promises `30 px`). |
| **Why (heuristic & evidence)** | **WCAG 2.1 SC 1.4.1 (Non-Colour Cue)**, **SC 2.1.1 (Keyboard)**, **SC 4.1.2 (Name/Role/Value)**, and **SC 2.5.8 (Target Size)**. |
| **Proposal** | (1) Render `Status.lamp` `dashed` (off) as a crisp **`12x12` inline SVG** (4 clean dashes or an `×`/slash-circle) so `solid` (`On`), `ring` (`Ready`), and `dashed/slashed` (`Off`) are unmistakably distinct at `12 px`. (2) Intercept `keydown` (`Enter` / `Space`) in Learn capture phase so every focusable control (`Fader`, `XY`, `Picker`, `Button`, `Pad`) can be Learned from the keyboard. (3) Add `aria-orientation="vertical"` to `Fader.tsx`. (4) Use `aria-pressed="mixed"` (or `aria-pressed={state() === "on"}` + explicit state in `aria-label`) for `ready` toggles so `ready` and `on` differ programmatically. (5) Standardize disabled focus policy across all 11 primitives (Owner Decision Q4). (6) Give `Picker.tabs` `min-width: 44px` (fixes `dmx.universe` 1-digit tabs) and set `Picker.segments[data-size="small"]` `min-height: 30px` to match `spec.ts`. |
| **Builder check** | Playwright asserts Learn-mode `Enter` sends `StartLearn` on `Fader`, `XY`, and `Picker`; all 14 Faders expose `aria-orientation="vertical"`; `ready` toggles never emit `aria-pressed="true"`; `dmx.universe` tab widths `>= 44 px`; SVG off-lamp renders 4 distinct dash arcs. |
| **Effort** | **S** |

---

### F09: Catalog Chrome Defects, Unstyled Refusals/Menus, Offline Fonts, and `HTP/LTP` Leak

![F09 Catalog Polish Bugs](shots/annotated/F09-catalog-chrome-bugs.png)

| Field | Detail |
|---|---|
| **What is wrong** | Six small bugs degrading trust and readability right inside the catalog: (1) **`.c-rating-says` crushed to `12 x 51 px`** (`"4\nof\n5"` stacked 1 word per line at `1280x800` because 5 x `44 px` buttons eat `236 px` of the `258 px` column). (2) **`7` CSS classes referenced in TSX have zero CSS rules** (`catalog.css`), notably `.c-refused` (refusals render as plain `14 px` white body text with zero red danger cue), `.c-unsaved` (failed save warning unstyled), and `.c-menu` (transparent `0 px` border/padding menu in `menubar.item`). (3) **`top.trouble`** promises `"Red outline, red lamp"` in `feedback.screen` yet renders **`hasLamp: false`**. (4) **`top.indicator.dj`** (owner rated `4/5`: `"light can be green. orange or red"`) still has only `ready`/`on`/`off` states on its own control page (missing `searching`/`lost` states shown on `/kit/Button`). (5) **`specimens.tsx:268`** displays **`HTP | LTP`** (explicitly forbidden by `r-words` and `who-wins.md`: `"Latest | Highest"`). (6) **`index.html`** loads `Big Shoulders Display` and `Archivo` from `fonts.googleapis.com`; offline (real gig laptop / Tauri / CI) `loadedFamilies` drops to **`[]`** (relates to `#377`). |
| **Why (heuristic & evidence)** | **Nielsen #4 (Consistency)**, **#8 (Aesthetic & Minimalist Design)**, **`r-words`**, and **Issue `#377`**. |
| **Proposal** | (1) Put `.c-rating-says` above or below the 5 rating buttons (or widen `.c-review` column / `flex-wrap: wrap` with `white-space: nowrap`). (2) Style `.c-refused` (red border/text + `role="alert"`), `.c-unsaved` (amber/danger banner), and `.c-menu` (`--s1` opaque slab, `2 px --line` border, `8 px` padding). (3) Add `Status.lamp` (`danger`) to `top.trouble` (or remove `"red lamp"` from its spec). (4) Add `searching (warn)` and `lost (danger)` states to `top.indicator.dj` to close the owner's `4/5` comment. (5) Replace `["HTP", "LTP"]` in `specimens.tsx:268` with `["Latest", "Highest"]`. (6) Self-host woff2 fonts in `ui/public/fonts/` (or reuse licensed fonts) and remove Google Fonts `<link>`. (7) Group the 8 header tags on `Page.tsx` into 2 scannable clusters (Identity + Props). |
| **Builder check** | Playwright asserts `.c-rating-says` stays single-line (`height <= 24 px`), `.c-refused` has danger styling, `document.fonts` loads `Big Shoulders Display` and `Archivo` with external network aborted, `grep` finds `0` `HTP`/`LTP` in `ui/src/`, and `top.trouble` matches its spec. |
| **Effort** | **S** |

---

### F10: Situation Matrix Misses Live-Booth Reality While Emitting `225` Empty Boxes

![F10 Situations and Menu](shots/annotated/F10-situations-and-menu.png)

| Field | Detail |
|---|---|
| **What is wrong** | `SITUATIONS` tests 14 isolated `usual + 1 fact` columns. **Critical live-booth situations are missing**: (1) **Blackout active** (what happens when you press a Pad, drag a Fader, hold Haze, or press Identify while Blackout is latched? `theory.md` specifies Identify is hidden by Blackout, Haze stays, held looks survive under Blackout; none of this is shown in the catalog!). (2) **Shared-address clash** (the owner's one exception to "no invalid project state", `owner-rules.md`). (3) **Multi-cell / segment selected** (`"cells" not "heads"`). (4) **Engine refusal** (`38` real `Refusal` variants in `engine-api.ts`, e.g., `PlayFull`, `Overlaps`, `QueueFull`, `LookInUse`, `WorkLimit` have no visual frame or kit primitive). Meanwhile, **`Window closed`** produces **`225` identical empty dashed `"Not there"` frames** across `228` controls (`98.7%` noise; only the 3 `menubar.*` controls exist when the window is closed). |
| **Why (heuristic & evidence)** | **DESIGN.md "Function First"** ("Every mark on screen answers a question... a mark that answers none is noise and goes") and **Safety-Critical HMI Verification** (testing only single isolated variables hides the live-show states where operators panic). |
| **Proposal** | (1) Collapse `Window closed` into a 1-line note on screen controls (keep full frame only on `menubar.*`, removing `225` redundant boxes). (2) Add **`Blackout active`** as a core situation column across all `play` and `Patch` controls. (3) Add a compact **"Live refusal"** state frame on every control that sends an engine command (using a shared kit refusal banner, closing the `PlaybackControls.tsx` gap). (4) Add a **"Compound Booth Scenarios"** strip (3-4 interactive mini compositions: `LIVE + Blackout + Hold`, `Output lost mid-show`, `Shared-address clash`, `Multi-cell segment edit`) so builders verify multi-control interactions, not just widgets in isolation. |
| **Builder check** | `controls.test.mjs` verifies every `play` control answers `blackout-active`, `Page.tsx` hides identical `gone` boilerplate behind a compact summary row, and every command-sending control previews refusal feedback. |
| **Effort** | **M** |

---

## Owner Review Closure (`docs/design/catalog-reviews.json`)

Every sub-5 rating from the owner's own review file, checked against the live catalog today:

| Control | Owner rating & comment | Live status today | Tracked in |
|---|---|---|---|
| `top.now-strip` | **2/5** `"craped texte in the preview, not so cool"` | **Still broken**: Deck 2 chops to `"Cued: Sunris..."` at `1024 px` | **F04** |
| `top.learn.cancel` | **1/5** `"just presing learn again disabled learn"` | Marked `remove`, **still live** as a catalog route | **F02** |
| `console.surprise` | **3/5** (no comment) | Marked `remove`, **still live** as a catalog route | **F02** |
| `console.autopilot.style` | **3/5** `"native dropdown is too ugly"` | **Fixed**: custom `Picker.list` rendered cleanly | Closed |
| `top.blackout` | **4/5** `"needs stable width"` | **Partial**: stable on/off (`111 px`), **jumps `+32 px`** (`143 px`) offline | **F03** |
| `top.indicator.dj` | **4/5** `"light can be green. orange or red to expose the status"` | **Partial**: added on `/kit/Button` shelf, **missing** on `top.indicator.dj` page | **F09** |
| `top.indicator.autopilot` | **4/5** `"yellow back ground when on"` | **Fixed**: marigold fill on `on` state (`compose.ts`) | Closed |

---

## Questions for the Owner

### Q1. How should the Top Bar fit inside `1,024 px` when offline? (F03)

| Option | Behaviour | Top Bar Row 1 width | Trade-off |
|---|---|---:|---|
| **A. Shell-level offline banner** *(Recommended)* | Trouble chip/banner owns `"Engine not connected"` once. Lamps reserve only `Ready`/`Armed`/`On` (`~92 px` each). Learn prompt moves to Learn bar (`~72 px`). | **`~920 px`** (fits `1,024 px` with zero shift) | One central reason instead of repeating `"Engine not connected"` on 12 buttons |
| **B. Keep per-button offline text, wrap Row 1** | Keep `189 px` lamps + `224 px` Learn; allow Top Bar Row 1 to wrap onto 2-3 lines at `1,024 px`. | `1,785-2,195 px` (wraps) | Eats `110-165 px` of vertical stage height and shifts controls below |
| **C. Truncate/shrink labels below `13 px`** | Keep per-button text inside `1,024 px` by shrinking text. | `~1,020 px` | Violates `DESIGN.md` **The 13 Rule** |

### Q2. Should we resolve the `cell` / `segment` naming collision in the kit? (F02)

Owner rule: `"cells"` not `"heads"` (`segment` = cells addressed together). Today `kit/` uses `Item.cell` (DMX channel square) and `Picker.segments` (segmented buttons).

| Option | Kit names | Fixture domain names | Trade-off |
|---|---|---|---|
| **A. Rename kit kinds** *(Recommended)* | `Item.channel`, `Picker.choices` (or `Picker.buttons`) | `cell`, `segment` (exclusive to fixtures) | Zero vocabulary collision across code, docs, and catalog; small one-time rename in `ui/src/` |
| **B. Keep kit names as-is** | `Item.cell`, `Picker.segments` | `cell`, `segment` (overloaded) | Builders and specs constantly disambiguate "fixture segment" vs "Picker.segments" |

### Q3. Should a live `Fader` jump on track tap, or guard against dark-booth brush taps? (F07)

| Option | Gesture on Master / Haze / Dimmer faders | Risk in a dark booth | Trade-off |
|---|---|---|---|
| **A. Drag from thumb or hold-drag relative** *(Recommended for live play faders; keep tap-jump optional for editor faders)* | Live Console/DMX faders require grabbing the thumb (or relative drag anywhere on track); editor faders allow track tap | Eliminates accidental `0%`/`100%` blast from brushing screen | Slightly slower for intentional big jumps unless paired with Zero/Full buttons |
| **B. Tap anywhere jumps immediately (current)** | `pointerdown` on track sets value immediately | One stray palm/finger jumps Master or Haze straight to `100%` or `0%` | Fastest single-tap jump, highest live-show hazard |
| **C. Double-tap track to jump, single drag moves relatively** | Single touch drags relative to current value; double-tap jumps | Safe against single stray touch | Less discoverable without a quick hint on the Fader page |

### Q4. Should disabled controls stay keyboard-focusable so screen-reader and keyboard users can hear why they are off? (F08)

Today `Fader` and `XY` keep `tabindex="0" aria-disabled="true"`, while `Button`, `Pad`, `Picker`, `Field`, `Item`, `Block`, `Handle` use native `disabled` (unfocusable).

| Option | Behaviour across all 11 primitives | Accessibility & consistency | Trade-off |
|---|---|---|---|
| **A. Focusable `aria-disabled="true"` on all primitives** *(Recommended)* | Every disabled control stays reachable by Tab and announces its off-reason (`"Edit surface, off: Locked while LIVE is on"`) | Matches Bossylights' core rule ("every off control says why") for keyboard/screen-reader users too; 100% uniform | Extra Tab stops on dense screens like DMX (mitigated by arrow-key roving tabindex in grids/groups) |
| **B. Native `disabled` everywhere (skip on Tab)** | Drop `tabindex="0"` from `Fader` and `XY` so no disabled control takes focus | Faster keyboard Tab traversal | Keyboard and blind users never hear why a control is off |

### Q5. What should happen to the `7` `remove` controls and `40` `change` review badges now that `#102` is approved? (F02)

| Option | Catalog presentation | Clarity for builders | Trade-off |
|---|---|---|---|
| **A. Archive `remove` controls + promote `change` rows to clean present-tense specs** *(Recommended)* | Live catalog shows only active controls (`221` + new metadata/cell/laser specs); `"Removed (7)"` moves to a collapsed audit log on Home; `change` wording becomes clean spec | Builders never accidentally implement a removed control or read obsolete `"In the mockup..."` notes | Loses inline historical diff on each page (still preserved in git and `findings.ts`) |
| **B. Keep all `228` with `remove`/`change` tags forever** | Current behaviour | High risk of builders misreading struck-through or mockup-era rows as active | Preserves review history inline on every control page |

---

## Supporting Artifacts (`research/ux-catalog/`)

| File | What it holds |
|---|---|
| `research/ux-catalog/00-deeper-task.md` | Step 0 deepening answers and rewritten prompt |
| `research/ux-catalog/contract-audit.json` | Raw machine-readable diff of `controls/`, `commands.ts`, `engine-api.ts`, `catalog-reviews.json`, and the 5 `.qxf` fixtures |
| `research/ux-catalog/live-audit.json` | Raw Chromium telemetry across all `240` routes (`1280x800`, `1024x768`, `820px`), WCAG/CVD token matrix, ARIA, width shifts, offline fonts, and Learn keyboard probes |
| `research/ux-catalog/deep-audit.json` | Measured Top Bar Row 1 box widths, ReviewBox crush metrics, `top.trouble` DOM, `Field.steps` and `menubar.item` probes, and disabled focus matrix |
| `research/ux-catalog/baseline-playwright.log` | Baseline `189 / 189` pass log from `npx playwright test -c ui/src/catalog` |
| `research/ux-catalog/shots/annotated/F01..F10*.png` | 10 annotated screenshots cited above |
| `research/ux-catalog/shots/*.png` | Raw unannotated Chromium captures across Home, all 11 `/kit/*` pages, and 34 key control pages |
| `research/ux-catalog/audit-contracts.mjs`, `audit-live.mjs`, `audit-deep.mjs`, `annotate-shots.mjs` | Reproducible read-only audit scripts |
