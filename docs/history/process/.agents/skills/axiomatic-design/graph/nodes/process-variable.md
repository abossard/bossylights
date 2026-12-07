---
id: process-variable
type: concept
title: Process variable (PV)
summary: How a DP is produced. PVs are the key variables in the process domain that characterize the process that can generate the specified DPs.
sources: suh-ch10 s4 s7 s13
---

The deck defines the term on slide 7: "Process variables (PVs) are the key variables (or other equivalent term in the case of software design, etc.) in the process domain that characterizes the process that can generate the specified DPs."

PVs fill the last of the [four domains](four-domains.md). In this last step the [design parameters](design-parameter.md) are the what and the PVs are the how.

The deck's table (slide 4) says what PVs are in each field:

| Field | Process variables |
|-------|-------------------|
| Manufacturing | process variables that can control design parameters (DPs) |
| Materials | processes |
| Software | sub-routines, machine codes, compilers, modules |
| Organization | people and other resources that can support the programs |
| Systems | resources (human, financial, materials, etc.) |
| Business | human and financial resource |

The relation between DPs and PVs has its own equation, the [process design equation](process-design-equation.md) (slide 13):

```
{DPs} = [B] {PVs}
```

The product and the process must fit together. The [concurrent engineering matrix](concurrent-engineering-matrix.md) joins the two equations and shows which pairs of product design and process design keep the FRs independent.

## Links

- part-of: [four domains](four-domains.md)
- requires: [design parameter](design-parameter.md)
