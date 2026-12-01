---
id: sw-coupling-signals
type: bridge
title: Signs of coupling in code
summary: Our reading for software. Symptoms that suggest a coupled design, the matrix pattern behind each, and the kind of change that removes it. A sign is a reason to fill in the matrix, not a finding.
sources: bridge
skills: axiomatic-review
---

This node is our reading. The deck lists five [common mistakes](common-mistakes.md) and the paper adds mistakes in the first FRs. The table says where each one tends to show in a codebase. Treat a sign as a prompt to fill in the [design matrix](sw-design-matrix.md). The matrix, with evidence for each mark, is the finding.

| Sign in the code or the history | Pattern in the matrix | Source idea | Change that removes it |
|---------------------------------|-----------------------|-------------|------------------------|
| One setting tunes two behaviours: a batch size that sets both throughput and latency, one timeout for connecting and for reading. | Two rows, one column. | [Theorem 1](theorem-1-insufficient-dps.md) | Add a DP so that each FR has its own. |
| Two modules always change together, and each also serves another requirement. | Marks on both sides of the diagonal. | [Coupled design](coupled-design.md) | Cut one path, or move the shared decision into one DP. |
| A cycle of imports or calls between modules or services. | A loop that no reordering removes. | [Coupled design](coupled-design.md) | Break the cycle at the mark that the tool names. |
| A fix for one requirement breaks another, and the next fix breaks the first again. | A loop. | [Coupling shrinks the design range](coupling-shrinks-design-range.md) | As above. |
| Changes work only when they ship in a certain order, and nobody wrote the order down. | A triangle that was never recognized. | [Unrecognized decoupled design](mistake-unrecognized-decoupled.md) | Keep the design. Record the [DP sequence](dp-sequence.md). |
| An option, layer or abstraction that no requirement needs. | A column without a row. | [More DPs than FRs](mistake-excess-dps.md) | Remove it, or name the FR that it serves. |
| A requirement that passes only on a good day: a flaky test, a tail latency near the limit. | The matrix is fine, the ranges barely overlap. | [Not robust](mistake-not-robust.md) | Move the mean or cut the variation. See [information content in software](sw-information-content.md). |
| The same incident returns after each patch. | The FR was never stated. | [Symptoms, not cause](mistake-symptoms-not-cause.md) | State the FR, then find its DP. |
| Two features write the same mutable state, or one depends on when the other runs. | An X that no interface shows. | [Coupled design](coupled-design.md) | Give the state one owner. See [related lenses](sw-related-lenses.md). |
| A requirement names a technology, so every design has to contain it. | An FR that is really a DP. | [How inside what](how-in-what.md) | Restate the FR. Keep the technology as a candidate DP or as an input constraint. |

Two cautions. Shared code is not coupling when the FRs that use it cannot disturb each other through it: a pure function with a stable contract is a 0, not an X. And a decoupled design is acceptable. Reordering work is cheaper than restructuring code, so check for a triangle before proposing a redesign.

## Links

- interprets: [common mistakes](common-mistakes.md), [coupled design](coupled-design.md), [Theorem 1](theorem-1-insufficient-dps.md)
- requires: [reading a design matrix for software](sw-design-matrix.md)
