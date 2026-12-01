---
id: process-design-equation
type: equation
title: Process design equation
summary: {DP} = [B]{PV}. The matrix [B] relates the DPs to the process variables that produce them and has the same form as the design matrix [A].
sources: suh-ch10 s13 s70
---

Slide 13, "Design of Processes", writes the mapping from the physical domain to the process domain as an equation:

```
{DPs} = [B] {PVs}
```

The deck adds one sentence: "[B] is the design matrix that defines the characteristics of the process design and is similar in form to [A]."

In this equation the [design parameters](design-parameter.md) take the place that the FRs have in the [design equation](design-equation.md): they are what must be achieved. The [process variables](process-variable.md) are how they are achieved.

Because [B] has the form of [A], it can be diagonal, triangular or full. The deck uses exactly these three forms for [B] in its table on slide 70.

The two equations chain:

```
{FRs} = [A] {DPs}
{DPs} = [B] {PVs}
```

Their product [A][B] is the [concurrent engineering matrix](concurrent-engineering-matrix.md). It shows whether a product design and a process design fit together.

## Links

- contrasts-with: [design equation](design-equation.md)
- requires: [design parameter](design-parameter.md), [process variable](process-variable.md)
- part-of: [concurrent engineering matrix](concurrent-engineering-matrix.md)
