# Step 0: Going Deeper Before Reviewing Bossylights

## 1. What a top professional would do here that the brief does not ask for

| Gap in the original brief | What a top professional does instead | Why it matters for Bossylights |
|---|---|---|
| Reads specs and screens as separate documents | **Traces the live product end to end** (real engine binary, Tauri shell, web UI, storyboard catalog, mockups, APC prototype, 3D garage) at real viewport sizes (`640x420`, `1024x768`, `1280x800`) | Docs describe three different eras at once (API v11, channel model v12, 228-control catalog). Only running the artifacts shows what a person actually hits. |
| Treats parametrisation as a code grep | **Runs a 6-layer data-to-pixel chain audit** across the full 1,782-fixture QLC+ corpus and the owner's 5 real garage fixtures (`.qxf` -> `fixture-library` -> `rig` -> `engine-core`/`wire`/`effects` -> `ui/controls`/`kit` -> `rig-viz` & APC) | A fixture rule that works in `rig` still breaks the product if `wire`, `effects`, `controls`, or `screens` hardcode `Rgb`, `gobos[3]`, or fixed step cards. |
| Mixes surface polish with conceptual-model defects | **Separates mental-model and coupling faults from visual polish** using Norman's Gulfs, W3C COGA (ADHD working-memory budget), mode-error statecharts, and formal Axiomatic Design matrices (`adx.py`) | In a dark room at 128 BPM, an operator fails because of hidden mode traps, coupled switches, or contradictory terms, not because of spacing tweaks. |
| Reviews without checking open gate findings | **Maps existing open issues first** (`#357` to `#378`, `#239`, `#102`, `#386`) and raw owner ratings (`docs/design/catalog-reviews.json`) | Prevents filing duplicates of known gate bugs (`#373`, `#374`, `#376`, `#378`) and focuses every issue on unaddressed UX and parametrisation risks. |
| Judges hardware and screen separately | **Cross-checks screen UX against hardware controller UX** (the `#386` APC Mini MK2 duel and the owner's verdict that the Gemini prototype explains itself better at first look) | Bossylights promises that controllers mirror the desk through one command stream. What works at first glance on 64 pads exposes where the 6-screen desktop model over-explains or splits workflows. |

## 2. The rawest material to start from (instead of digested summaries)

| Digested summary (do not rely on alone) | Raw primary material to inspect directly | Location |
|---|---|---|
| `docs/design/channel-model.md`, `theory.md` | All **1,782 raw QLC+ `.qxf` fixture XML files** plus the **owner's 5 real garage fixtures** (`Varytec Hero 140 2in1`, `Stairville Hz-200`, `Cameo Thunderwash 600 UV`, `Stairville Beam Ball 100 Quad-LED`, `Eurolite LED IP PIX Strobe Frost`) | `qlcplus/resources/fixtures/`, `research/rig-viz/fixtures/`, `crates/fixture-library/tests/definitions/` |
| `docs/design/kit.md`, `docs/design/screens.md` | **Live rendered DOM, CSS tokens, computed contrast, bounding boxes, and screenshots** of `ui/src/main.tsx`, `ui/src/catalog/` (11 primitives, 228 controls), `mockups/`, `research/386-apc-midi/gemini/prototype.html`, and `research/rig-viz/` | `ui/src/`, `mockups/src/`, `research/386-apc-midi/`, `research/rig-viz/` |
| `docs/design/modules.md`, `show-file-format.md` | **Actual Rust and generated TypeScript types**: `crates/wire`, `ui/src/engine-api.ts`, `crates/engine-core`, `crates/rig`, `crates/effects`, `crates/looks`, `crates/show-file`, `crates/engine-server`, `shell/src/main.rs`, and `ui/src/controls/commands.ts` | `crates/`, `shell/src/main.rs`, `ui/src/engine-api.ts`, `ui/src/controls/` |
| Gate summaries and roadmap prose | **Unfiltered owner feedback and verbatim ratings**: `docs/design/catalog-reviews.json`, `docs/agents/owner-rules.md`, `research/386-apc-midi/gemini/duel.md`, and live GitHub issues (`#1`, `#102`, `#239`, `#357` to `#378`, `#386`) | `docs/design/catalog-reviews.json`, `gh issue view` |

## 3. Specific methods and tools

```mermaid
flowchart LR
  C["1. Live Corpus & App Capture<br/>read_folder (1,782 .qxf)<br/>Playwright shots + DOM metrics<br/>Schema diff across layers"] --> A["2. Six Blind Angle Subagents<br/>gemini-4-neon (xhigh)<br/>isolated TUIOS windows"]
  A --> J["3. Formal Judging & Synthesis<br/>axiomatic-review (adx.py)<br/>ousterhout-review<br/>simplicity-review"]
  J --> P["4. Publish Visual Issues<br/>stop-slop (readcheck)<br/>dedupe vs #357-#378<br/><= 15 child issues under #391"]
```

| Method / tool | Concrete output |
|---|---|
| `cargo run -p fixture-library --example read_folder -- <1,782 QLC+ fixtures>` + targeted script over the 5 garage fixtures | Exact counts of refused modes, `Other` channels, unpaired fines, emitter types (W/A/UV/WW/CW/CMY), shutters, and pixel layouts |
| Playwright Chromium capture & automated DOM audit script (`research/ux-review/capture.mjs`) | Real PNG screenshots in `research/ux-review/shots/` of live app, catalog kit & controls, mockups (all 6 screens at `1280x800` and `1024x768`), and APC prototype; computed metrics for `<44px` live targets, `<13px` text, overflow, and WCAG contrast |
| Cross-layer schema audit (`jq` / `node` over `engine-api.ts`, `ui/src/controls/`, `crates/rig`, `crates/effects`, `research/rig-viz/scene.json`) | Exact map of what `fixture-library` and `rig` know vs what `wire`, `effects`, `controls`, and `rig-viz` drop or hardcode |
| Cognitive Walkthrough + W3C COGA (ADHD) + Mode-Error Statechart audit | Step-by-step click/gesture counts, working-memory chunks held across screens, mode traps, and unsafe failure paths for 4 real night-of-show scenarios |
| Bossycode formal tools: `adx.py matrix`, `ousterhout-review`, `simplicity-review` | Machine-classified FR/DP coupling matrices (uncoupled, decoupled, or coupled), module depth leaks, and shared-state / effect-timing flaws |
| Bossycode `stop-slop` + `readcheck` on every draft issue | Plain, fast-to-read English with zero em dashes and visual-first structure |

## 4. What, other than you or me, shows the result is right

| Independent proof | What it falsifies |
|---|---|
| **Reproducible CLI & corpus numbers** (`read_folder` over 1,782 `.qxf` files, exact counts from `ui/src/controls/` and `engine-api.ts`) | Eliminates vague claims like "some fixtures may not work" |
| **Captured live screenshots & DOM measurements** in `research/ux-review/shots/` | Proves visual, density, contrast, overflow, and target-size findings on rendered pixels rather than CSS guesswork |
| **External standards** (WCAG 2.2 AA/AAA contrast & 44 px target minimum, W3C COGA cognitive load rules, Akai APC Mini MK2 protocol, DMX/laser stage safety) | Anchors UX severity outside personal taste |
| **Blind multi-angle convergence** (6 isolated `gemini-4-neon` `xhigh` subagents that never see each other) | Findings that independently surface across 2 or more angles distinguish systemic defects from isolated preferences |
| **Machine checks** (`adx.py` coupling classification, `readcheck` prose readability, deduplication check against open issues `#357` to `#378`) | Guarantees structural validity, clean prose, and zero duplicate tickets |
| **Falsifiable fix criteria on every issue** | Every filed issue names a concrete test (real DMX byte, real `.qxf` fixture, real Playwright check, or real user task) that fails today and passes once fixed |

---

## Rewritten Brief (Working Specification for This Review)

### Mission

Conduct a forensic, evidence-backed UX and parametrisation review of Bossylights as a whole product, from cold install to a live 128 BPM show on the owner's real 5-fixture + 4-WLED-row garage rig. Produce at most **15 high-signal, non-duplicate, visual-first GitHub child issues under `#391`** plus a verdict summary in `#391`.

### Phase 1: Shared Raw Evidence Pack (built once before blind angles run)

1. Run `fixture-library`'s `read_folder` across all 1,782 QLC+ `.qxf` fixtures and separately across the 5 real garage fixtures (`research/rig-viz/fixtures/`). Save exact counts to `research/ux-review/evidence/fixture-corpus.txt`.
2. Run a cross-layer parametrisation and command-coverage inventory across `crates/wire` (`ui/src/engine-api.ts`), `crates/rig`, `crates/effects`, `crates/looks`, `crates/show-file`, `ui/src/controls/` (228 controls + 105 commands), `mockups/`, and `research/rig-viz/scene.json`. Save to `research/ux-review/evidence/param-audit.json`.
3. Boot the live servers (under `engine-slot` for the real engine, plus Vite for UI, catalog, and mockups) and run a Playwright capture & DOM metrics script to save real screenshots to `research/ux-review/shots/` and DOM/a11y/contrast/target/overflow measurements to `research/ux-review/evidence/ui-metrics.json`. Stop all helper servers cleanly before finishing Phase 1.

### Phase 2: Six Blind Angle Subagents (`gemini-4-neon`, `xhigh`, isolated TUIOS windows)

Each angle runs in its own fresh Copilot session (`--model gemini-4-neon --reasoning-effort xhigh`), sees the raw codebase and Phase 1 evidence pack, never sees any other angle's output, and writes its structured report to `research/ux-review/angles/A<n>.md`.

| # | Angle | Core questions & raw focus |
|---|---|---|
| **A1** | **First five minutes & cold boot** | Follow a newcomer from opening the Tauri app (`shell/src/main.rs`, `640x420`) and headless engine (`engine-server/src/main.rs`) through connecting USB/DDP, loading the example rig, patching the first real fixture, and making the first beam move. Audit every dead end, refusal message, empty state, and working-memory jump across real UI, catalog, and mockups. |
| **A2** | **Show-building mental model** | Audit patching, fixture groups, looks (steps, sequences, patterns, stacking), effects (`crates/effects`), songs, timelines, and beat timing across `looks.md`, `effects.md`, `show-file-format.md`, `ui/src/controls/`, `mockups/`, and `#386`. Expose concept collisions, hidden coupling between primitives, and gaps when building a real show for the owner's 5-fixture + 4-WLED-row rig. |
| **A3** | **Live play, busking, safety & controllers** | Audit live operation at 128 BPM in a dark room: LIVE switch FR/DP coupling (`adx.py`), who-wins clarity (Manual hold, pad-off, Release, Blackout, Master, Haze, Laser), error recovery, undo boundaries, and the architectural/UX chasm between desktop Console + global Learn (`controls/`, `mockups/`) and real hardware MIDI busking (`research/386-apc-midi/gemini`). |
| **A4** | **End-to-end parametrisation (data vs code)** | Trace all 6 layers from 1,782 `.qxf` files + the 5 garage fixtures to rendered controls and 3D viz. Expose every hardcoded fixture shape (`Light`, `Property`, `gobos[3]`, `Rgb`-only effects, `looks.step.*` static controls, `scene.json` fixture `kind`), dropped emitter/capability, missing metadata-to-control derivation, and hardcoded room/output/tempo assumption. |
| **A5** | **Visual language, kit, plain words & dark-room accessibility** | Audit `DESIGN.md`, `ui/src/kit/` (11 primitives + CSS), `ui/src/catalog/` (228 controls + owner ratings in `catalog-reviews.json`), and `mockups/` using real screenshots and DOM metrics. Check WCAG contrast, `>=44px` touch targets, `>=13px` type floor, dark-room glare, ADHD cognitive load (COGA), colour-only state cues, and plain-words leakage (`r-words`, `GLOSSARY.md`). Exclude already-open `#373` and `#374` except where a broader systemic pattern exists. |
| **A6** | **Product truth & architectural coherence** | Compare owner intent (`PRODUCT.md`, `requirements.md`, `owner-rules.md`, `#1`, `#102`, `#239`, `catalog-reviews.json`, `#386` verdict) against built reality (`crates/`, `ui/`, `shell/`, `mockups/`, `research/`) using `ousterhout-review`, `simplicity-review`, and `axiomatic-review`. Expose where built code, catalog contracts, and design explorations contradict each other or leave the product stuck between two incompatible worlds. |

### Phase 3: Cross-Examination, Formal Judging & Synthesis

1. Read all 6 angle reports, verify every cited `file:line`, screenshot, and command output against the repo, and discard unverified or duplicate claims (checking `#357` to `#378`).
2. Run formal `axiomatic-review` (`adx.py`) on the highest-impact coupling defects, plus `ousterhout-review` and `simplicity-review` checks on module boundaries and state ownership.
3. Group verified findings into **at most 15 cohesive, high-impact themes**, ranked by severity (`severity:high`, `severity:medium`, `severity:low`).
4. Draft every issue visual-first (Mermaid diagram with `<br/>` and no light fills, or structured table first; linked screenshot paths from `research/ux-review/shots/`; exact `file:line` evidence; one clear recommendation; falsifiable verification criterion; no em dashes).
5. Run `stop-slop` + `readcheck` on every issue body and on the `#391` summary before publishing.
6. Create each child issue on GitHub (labelled `needs-triage`, matching `area:*`, `kind:task` or `bug`, `severity:*`, `review:ux` where fitting), link each as a native sub-issue of `#391`, update `#391` with the overall visual verdict and child-issue table, and notify the lead via `tuios send-agent-message`.

### Standing Constraints

- No changes to product code, tests, scripts, or docs outside `research/ux-review/`.
- No `git add`, `git commit`, or `git push`.
- Never ask the owner directly; escalate genuine blockers only to the lead via `tuios ask-agent -s bossy-crew -w d0171f9a`.
- Clean up all temporary background servers before finishing.
