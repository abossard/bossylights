---
id: mapping
type: method
title: Mapping
summary: The step from one domain to the next: for each what in the left domain, the designer chooses a how in the right domain. Each mapping can be written as an equation with a matrix.
sources: suh-ch10 s3 s10 s13 s14 s17 s18; homay-2026 p3 p4
---

Slide 3 draws an arrow labelled "Mapping" between each pair of neighbouring [domains](four-domains.md): customer to functional, functional to physical, physical to process. Slide 14 shows the middle arrow alone: {FR} in the functional domain is mapped to {DP} in the physical domain.

Slide 18 says why the mapping is needed: "To satisfy the FR, we have to map FRs in the physical domain and identify DPs." The plot of slide 17 shows only the [design range](design-range.md) of the FR. The [system range](system-range.md) appears on slide 18, after the DPs are identified, and only then can the two be compared.

The paper gives each of the three steps its own name in its Figure 1 (page 3):

| From | To | Name in the paper |
|------|----|-------------------|
| CAs | FRs | mapping (translation) |
| FRs | DPs | decomposition (zigzagging) |
| DPs | PVs | mapping (transformation) |

Two of the mappings have an equation:

```
{FRs} = [A] {DPs}     the design equation (slide 10)
{DPs} = [B] {PVs}     the process design equation (slide 13)
```

See [design equation](design-equation.md) and [process design equation](process-design-equation.md).

The first mapping has no equation. The paper points out that the axioms and the design equations apply only after the top FRs exist, and that none of them guides the designer in translating business needs into those FRs (page 4). That first step is [problem formulation](problem-formulation.md).

The middle mapping is not done once. It is repeated at every level of the hierarchy, which is [zigzagging](zigzagging.md).

## Links

- part-of: [design](design.md)
- judged-by: [design matrix](design-matrix.md)
- requires: [functional requirement](functional-requirement.md), [design parameter](design-parameter.md)
