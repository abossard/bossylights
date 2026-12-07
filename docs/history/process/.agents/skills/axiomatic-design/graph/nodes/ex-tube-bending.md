---
id: ex-tube-bending
type: example
title: Example: shaping of hydraulic tubes
summary: A tube bending machine has two FRs, bend to a prescribed curvature and keep the cross-section circular, and so needs two DPs: differential roller rotation and the groove profile.
sources: suh-ch10 s49-s52
---

The task is to design a machine and a process that bend titanium hydraulic tubes. Slide 49 states the FRs formally:

- FR1: bend a titanium tube to prescribed curvatures.
- FR2: maintain the circular cross-section of the bent tube.

Slide 50 then asks: "Given that we have two FRs, how many DPs do we need?" The deck answers by showing a design with two DPs (slide 52):

- DP1: differential rotation of the bending rollers to bend the tube.
- DP2: the profile of the grooves on the periphery of the bending rollers.

Slides 51 and 52 draw the apparatus. The tube passes between two sets of counter-rotating grooved rollers. The first set is fixed and its two rollers turn at the same speed. The second set is flexible: it can swing about a pivot axis, and its two rollers turn at different speeds. The difference in speed bends the tube (DP1 for FR1). The deck pairs the profile of the grooves (DP2) with the circular cross-section (FR2).

The deck does not write the design matrix for this case. It points to Example 1.6 of Suh 2001.

The case prepares the rule that the deck states later. With fewer DPs than FRs a design is always coupled ([Theorem 1](theorem-1-insufficient-dps.md)). With the same number of each, the design can be an [ideal design](ideal-design.md) if the FRs stay independent.

## Links

- illustrates: [functional requirement](functional-requirement.md), [design parameter](design-parameter.md), [Theorem 1](theorem-1-insufficient-dps.md)
