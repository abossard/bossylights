# Step 0: Deeper Task Framing

```mermaid
flowchart LR
  RAW["Raw sources<br/>live DOM, kit CSS/TSX,<br/>.qxf fixtures, engine-api.ts,<br/>PlaybackControls.tsx"] --> AUDIT["Deep catalog audit<br/>4 lenses, falsifiable probes"]
  AUDIT --> OUT["research/ux-catalog/REPORT.md<br/>ranked top 10 + annotated shots<br/>+ owner decision tables"]
```

## 1. What a top professional would do here that is not asked for

| Gap in the original ask | What a top lighting-HMI and design-system lead does instead |
|---|---|
| Treats the catalog as a widget showcase to polish | Audits the catalog as a **dual-purpose contract**: (a) the build gate (`#102`) that prevents downstream UI bugs, and (b) a **first-look teaching surface** that explains Running Order, Manual > Show > Autopilot, Hold vs Release, and channel metadata in 30 seconds |
| Assumes the 228 rows match today's rules | Hunts **structural drift** between pre-`#239` mockup rows and current rules: channel-manager model, fixture-metadata-driven controls, `"cells"` not `"heads"`, no VJ features for now, 1,024 universes / 16 outputs, Identify-only safety, shared-address clashes, and unclosed `remove`/`change` verdicts still displayed as live specs |
| Tests isolated widgets in single-fact cells | Tests **failure boundaries**: compound live-booth states (LIVE + Blackout + Hold + Output lost), kit-to-product divergence (`ui/src/kit/` vs `PlaybackControls.tsx` vs `Live.tsx`), dimmed-booth contrast and colour-vision deficiency (CVD) across all 9 colour tokens, layout shift across state words, and real pointer/touch/keyboard/cancel timing |
| Ignores the catalog's own UX as a review tool | Audits the catalog shell itself for an ADHD, visual-first owner: above-the-fold mental model on `#/`, 228-row sidebar scannability, review workflow closure (`catalog-reviews.json`), and visual-vs-prose ratio |

## 2. The rawest material to start from (not digested docs)

| Raw material | Why start here instead of digested docs (`controls.md`, `kit.md`, prior reviews) |
|---|---|
| Live rendered catalog (`vite ui/src/catalog`) in real Chromium at `1280x800`, `1024x768`, and `820px` | Rendered pixels, computed boxes, real loaded fonts, pointer/hold/drag/keyboard behaviour, and overflow cannot hide in a live DOM |
| `ui/src/kit/*.tsx` + `ui/src/kit/kit.css` + `DESIGN.md` | The real reusable primitives, ARIA roles, hit targets, focus rings, and token math vs declared design rules |
| `ui/src/catalog/*` (`Home.tsx`, `KitPage.tsx`, `Page.tsx`, `FrameView.tsx`, `Live.tsx`, `act.ts`, `compose.ts`, `look.ts`, `specimens.tsx`, `catalog.css`, `catalog.spec.ts`) | Exact simulator, state mapping, first-look IA, and what the current Playwright suite checks vs misses |
| `ui/src/controls/*` (`spec.ts`, `situations.ts`, `machines.ts`, `commands.ts`, `rows/*.ts`) | Raw behaviour data before Markdown generation |
| `ui/src/PlaybackControls.tsx` + `ui/src/engine-api.ts` + `crates/engine-core/src/` | Real product consumer of `kit/` and generated Rust wire contract (commands, refusals, health, blackout latch/hold, universe limits) |
| Owner's 5 real `.qxf` fixture files (`research/rig-viz/fixtures/*/*.qxf`) + `crates/fixture-library/` | Real multi-cell, hybrid spot/wash, UV strobe, pixel bar, and DMX hazer channels to test whether catalog controls truly derive from fixture metadata |
| `docs/design/catalog-reviews.json` | Unfiltered owner ratings and comments still unclosed in the repo |

## 3. Specific methods and tools

| Method | Tool / artifact | What it produces |
|---|---|---|
| Live visual + DOM geometry & contrast sweep | Playwright (Chromium) read-only probe script against `vite ui/src/catalog` | Exact bounding boxes (44 px live targets), horizontal overflow, state-transition width delta (CLS), computed WCAG 2.1 AA contrast + dim-screen + simulated protanopia/deuteranopia/tritanopia token separation, loaded font check, and clean screenshots |
| Live gesture & keyboard stress probe | Playwright pointer, >350 ms hold, `pointercancel`, drag, Escape, Space, Tab/Arrow checks | Proof of interaction, focus-order, aria-disabled, refusal, and Learn-interception defects across primitives and frames |
| Cross-source contract & rule diff | Node / `jq` read-only audit script over `controls/`, `kit/`, `engine-api.ts`, `PlaybackControls.tsx`, `.qxf` XML | Exact counts and locations of: VJ-scoped controls, `"head"` vs `"cell"` leaks, hardcoded fixture properties vs `.qxf` channels, `remove`/`change` catalog debt, command/limit drift (`64` vs `1024`), and kit reuse gaps |
| Heuristic & live-booth ergonomic audit | Nielsen's 10 Heuristics, Norman's Conceptual Model (Gulf of Execution/Evaluation), Fitts's Law, Wickens' Cognitive Load (ADHD visual-first rubric), WCAG 2.1 AA | Named heuristic/evidence per defect, never generic opinion |
| Annotated visual evidence & decision tables | Playwright PNG captures annotated with callout overlays (`research/ux-catalog/shots/`) + Mermaid/wireframe diffs + side-by-side owner option tables | Ready-to-approve visual specs with S/M/L effort for Claude builders |

## 4. What, other than you or me, shows the result is right

| External verification signal | Falsifiable bar |
|---|---|
| Reproducible DOM & pixel evidence | Every visual, contrast, hit-target, overflow, font, ARIA, and gesture finding cites a measured number and an annotated screenshot from the live catalog |
| `.qxf` fixture-to-catalog mapping test | Every channel/cell/segment/function across the owner's 5 real `.qxf` files is mapped against catalog controls; gaps are shown directly by fixture channel, not hand-waved |
| Engine-API and `PlaybackControls.tsx` parity diff | Every contract mismatch names the exact symbol in `engine-api.ts` / `PlaybackControls.tsx` vs `controls/` / `kit/` |
| 30-second First-Look Comprehension rubric on `#/` | Above the fold, without prose walls, a first-time viewer can read: (1) the 3 ranks and who wins, (2) Primitive vs Control, (3) visual marks (solid / dashed / NOW / colour), and (4) approved vs needs-decision status |
| Baseline suite gap proof + review closure | `npm run test:catalog` runs as baseline; every finding explains what the current tests missed, closes every open comment in `docs/design/catalog-reviews.json`, and gives testable red-then-green criteria for a builder |

---

## Rewritten Prompt

Audit and refine the Bossylights storyboard catalog (`ui/src/catalog/`, `ui/src/kit/`, `ui/src/controls/`) from raw sources only (live rendered Chromium DOM at `1280x800`, `1024x768`, and `820px`; `ui/src/kit/` and `DESIGN.md`; `ui/src/controls/`; `ui/src/PlaybackControls.tsx`; `ui/src/engine-api.ts`; the owner's 5 real `.qxf` fixtures in `research/rig-viz/fixtures/`; and `docs/design/catalog-reviews.json`), staying strictly research-and-design-only under `research/ux-catalog/`.

1. **Live empirical sweep**: Run Playwright against `npm run catalog` across Home, all 11 primitive pages, and representative + edge-case control pages (plus automated checks over all 228 controls) to measure 44 px live hit targets, width stability across states, WCAG 2.1 AA + dark-booth + CVD token separation, font loading, ARIA/keyboard/touch/pointercancel semantics, and layout overflow.
2. **First-look teaching & catalog IA**: Evaluate whether `#/`, the sidebar, primitive shelves, and control pages teach Bossylights' mental model (Running Order, Manual > Show > Autopilot, Hold vs Release, metadata-driven controls) visually in under 30 seconds for an ADHD visual-first owner, and redesign what fails.
3. **Rule & raw-truth alignment**: Diff the catalog's 228 controls, 11 primitives, 14 situations, 9 state machines, and 104 commands against current standing rules (fixture-metadata-driven controls tested on the 5 `.qxf` fixtures, `"cells"` not `"heads"`, no VJ features for now, 1,024 universes, Identify only, shared-address clashes, unclosed `remove`/`change` verdicts, and `PlaybackControls.tsx` / `engine-api.ts` parity).
4. **Deliverables under `research/ux-catalog/`**:
   - Every finding backed by an annotated screenshot, what is wrong, why (named heuristic, WCAG/Fitts/Norman rule, or raw measurement), a concrete proposal with builder-ready verification criteria, and effort (`S`/`M`/`L`).
   - Every owner trade-off as a side-by-side options table with the recommendation marked.
   - `research/ux-catalog/REPORT.md` leading with a visual summary and ranked Top 10, followed by owner decisions and supporting evidence. Visual first, few words, no em dashes.
