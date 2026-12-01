Parent: #391

```mermaid
flowchart LR
  Bar[Top bar at 1280x800 and 1024x768] --> Clip[Overflows +127 px at 1280<br/>+81 px at 1024<br/>Undo/Redo & ShowFile clipped]
  Reviews[ui/src/controls/catalog-reviews.json<br/>8 open owner feedback notes] --> Stale[Now-strip 2/5, Learn cancel 1/5<br/>Native selects, unstable Blackout width]
  Mock[mockups/ reference screens] --> Drift[Banned Test 50% all channels<br/>Surprise me, 6 native selects,<br/>8-64 sub-44 px targets per screen]
```

## What happens

| UI defect | Evidence (`ui-metrics.json` & `catalog-reviews.json`) | Live-show impact |
|---|---|---|
| Top bar overflows every screen | `shots/20-mockup-console-1280x800.png` (`scroll.w = 1407`, `+127 px`), `shots/22-mockup-console-1024x768.png` (`scroll.w = 1105`, `+81 px`) | Clips `Undo`/`Redo` on every screen and pushes `ShowFile` off-screen at `1024x768` |
| Sub-44 px live targets | `ui-metrics.json` (`smallTargetsCount`: Console `8/72`, Songs `34/90`, Looks `64/154`, Patch `60/98`, DMX `20/566`, In/Out `10/46`) | Top-bar live buttons (`28-40 px`) and editor actions fall below the 44 px live-touch floor |
| 8 open reviews from the owner | `ui/src/controls/catalog-reviews.json` (`param-audit.json`) | `top.learn.cancel` (`1/5`), `top.now-strip` (`2/5`), `console.autopilot.style` (`3/5`), `console.surprise` (`3/5`), `top.blackout` (`4/5`), `top.indicator.autopilot` (`4/5`), `top.indicator.dj` (`4/5`), and `top.learn` (`5/5`) all carry unresolved feedback |
| Stale `mockups/` violate settled rules | `mockups/` (`Autopilot style`, `Add to a group`, `Mode of the light`, `Group of the light`, `Audio input`) | Keeps banned `Test` (driving all channels to 50%), `Surprise me`, native `<select>` dropdowns, and cramped `.tt-flag`/Songs title layouts |

Note: distinct from #374 (kit slider/picker ARIA semantics) and #377 (external Google fonts in catalog).

## Recommendation

- Redesign the top bar layout to fit `1024 px` width with zero horizontal overflow, keeping `Blackout` at a fixed width (`>= 44 px`), `Undo`/`Redo` visible, and `top.now-strip` readable without text collision.
- Close all 8 owner notes in `catalog-reviews.json` before cutting UI tickets: remove `top.learn.cancel` (toggle Learn directly), widen `top.now-strip`, stabilize `top.blackout` width, add green/orange/red states to `top.indicator.dj`, add yellow active fill on `top.indicator.autopilot`, allow learning `top.learn`, and replace native `<select>` dropdowns with kit pickers.
- Either remove or refresh `mockups/` so banned `Test` (50% all channels) and `Surprise me` cannot mislead future UI tickets.

## Falsifiable check

Load all 6 screens at both `1280x800` and `1024x768`: `document.documentElement.scrollWidth <= window.innerWidth` on every screen, zero native `<select>` elements remain, all live top-bar and Console controls measure `>= 44 px`, and all 8 `catalog-reviews.json` owner notes are resolved.
