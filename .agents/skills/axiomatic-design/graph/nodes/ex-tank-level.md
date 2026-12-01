---
id: ex-tank-level
type: example
title: Example: tank level
summary: A need to always know a tank level becomes one essential FR that carries the function, the input constraint and the design range: measure the level continuously within 10 to 50 ms.
sources: homay-2026 p9 p10
skills: axiomatic-formulate
---

The paper uses this case to show when an essential FR is complete ([acceptance of essential FRs](fr-acceptance.md)).

**The need.** A customer needs a system that continuously reports the tank level, so that the current level is always known. The system must update quickly enough, between 10 ms and 50 ms, to support monitoring and control without delay.

**Taken apart.**

| Part | In this case |
|------|--------------|
| The what | Measuring the tank level |
| The [input constraint](input-constraint.md) | Continuous execution |
| The [design range](design-range.md) | 10 ms to 50 ms |

**The essential FR.**

"FR1: Measure the tank level continuously within 10 ms to 50 ms."

The FR names no sensor, no bus and no display. It says what must be achieved and how well. The statement holds one function, and the constraint and the range qualify that one function.

**What comes next.** The FRs of the next level are formulated from the design parameters that the designer selects, and they may take in [system constraints](system-constraint.md). The paper notes that, in principle, every higher-level design decision generates system constraints.

## Links

- illustrates: [acceptance of essential FRs](fr-acceptance.md), [essential FR](essential-fr.md), [input constraint](input-constraint.md), [design range](design-range.md)
- contrasts-with: [compound FR](compound-fr.md)
