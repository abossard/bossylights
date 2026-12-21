Item {ID}: {TEXT}

Identify the smallest set of observable outcomes still missing. Do not design or implement the change. Write only the answer file.

{ONE_CHECKOUT}

Check the code and evidence for each clause. If everything works, return "needs_owner" with the evidence in "question". Keep the original item as the one required entry in "slices" with a name, text and size. Otherwise, cover only the missing behavior.

- Keep one testable behavior together. Group clauses that use the same control, command and data. Do not split the modes or levels of one setting. A change that adds state must also save and reopen it with the same DMX output.
- If one agent can deliver it in about an hour, return one slice with the item text. Otherwise give 2 to 8 slices in build order. The first connects an operator action to DMX output. Each later slice adds one visible behavior.
- Give each slice a unique name in capitals with hyphens, such as OUT-USB-PRO. Describe the action and result in one or two sentences. Name the requirement and design parameter. Use `harness/out/axiomatic/SUMMARY.md` if available. Otherwise use the design order in the handover or `DECISIONS.md`. Add no coupling above the diagonal.
- Choose "normal" unless a new engine model, a new algorithm or a fault that is hard to detect requires "hard". Work in both the engine and the UI does not by itself require "hard".

Feedback: {FEEDBACK}
