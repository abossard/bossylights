---
name: axiomatic-select
description: Choose between candidate designs with the Information Axiom. For each requirement compare the range that is acceptable with the range that each candidate delivers, and prefer the candidate with the least information content in bits. Use when comparing libraries, vendors, architectures, configurations or plans against requirements with tolerances, service levels or budgets, when a decision needs more than a list of pros and cons, or when the user asks which option is most likely to meet the requirements.
---

# Select with the Information Axiom

You know the method. These are the moves that get skipped without a reminder.

1. **One row per requirement with its acceptable range.** Ask for a missing range. Mark one you had to assume.
2. **Label where each candidate's range comes from:** `measured` (own test, own load), `stated` (vendor or author) or `estimated`.
3. **Set aside a coupled candidate,** or say that its total understates the difficulty. Bits add only for independent requirements.
4. **Compute with the tool, not by hand:** `python3 ../../axiomatic/tools/adx.py` (path relative to this file; resolve it first, the shell starts in the user's project), as `adx.py info <file>`.

   ```markdown
   | FR              | Design range | A           | B        | Evidence             |
   |-----------------|--------------|-------------|----------|----------------------|
   | Render time (s) | <= 3         | N(2.4, 0.5) | 0.8..4.0 | A measured, B stated |
   ```

   Ranges: `a..b` (read as uniform), `<= x`, `>= x`, `x +/- t`, `N(mean, sd)`. Use `N` or a measured share for anything with a long tail.
5. **Decide and say what would change the decision.** Fewest bits wins. No overlap on one requirement rules a candidate out. Use no weights. Then name the runner-up, the requirement that costs the winner most, and each `stated` or `estimated` cell that would reverse the ranking, with the value at which it does.

Answer first, in the person's own words: which option, how likely it is to meet everything, and what could reverse it. Give probabilities; mention bits only if the person uses them. Put the table after the answer.

A worked choice: [rendering invoices](../../axiomatic/examples/select-invoice-renderer.md).
