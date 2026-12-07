# Retired process excerpts

These sections came from product files on 7 December 2026. They remain here because the active files now describe the product only.

## `README.md`

The road to version 1 and what is in work: the owner's cockpit. How the work is run: `docs/agents/orchestration.md`.

## `PRODUCT.md`

`<!-- impeccable:product-schema 1 -->`

## `docs/design/screens.md`

The composition to match is `.impeccable/mocks/decision/model-pick.html`.

## `docs/design/theory.md`

**How we build it** (owner, 2026-11-21)

| Decision | Why | Where |
|---|---|---|
| One current theory with this table; old plans and reviews in docs/history | the theory is why the program is the way it is | Q1, Q3, Q4 |
| The owner approves the theory on a picture page | visual first | Q7 |
| Order: theory, then the cleanup review against it, then the channel cut | build on an agreed theory | Q5 |
| Before code, an Opus explain-back questions the plan against the theory (behaviour or module edge changes only) | catch a wrong plan before it is code | Q2, Q6 |
| Anything with states gets its table in a design doc before code; tests walk every row | the cutover and pairing loops ended only when written down | Q15 |
| Expected answers in tests come from a source other than the code | an oracle that repeats the code proves nothing | Q13 |
| A cleanup may fix behaviour where the theory says the code is wrong, bytes listed in the commit | the theory wins | Q11 |
| Large review: Opus reads and proves, Claude applies, Opus confirms; one cleanup ticket per area | every finding proven and confirmed | Q9, Q10, #297 |
| One simple verification command, the same locally, in CI and for people | CI was red for 3 days unseen | Q12 |
| Short-lived WIP branch per ticket in its own worktree, squashed onto main after the review; branch deleted the same day | big work stays safe and off the shared main | Q14, Q19, Q20 |

## `docs/design/effects.md`

| File | Lines | Change |
|---|---|---|
| `.claude/decisions/crew/plans/screens-recut.md` | 102, 110, 232 | S13 and S21 cut again as E5 |
