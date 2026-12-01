---
id: abstraction-level
type: heuristic
title: The right level of abstraction
summary: Formulate at the level that yields independent essential FRs. One level too concrete freezes a solution into the FRs; one level too coarse only repeats the customer's story.
sources: homay-2026 p10 p11 p12
skills: axiomatic-formulate
---

The paper gives abstract thinking the central role in [problem formulation](problem-formulation.md). Abstract thinking attends to the general, superordinate characteristics of a thing. At this stage abstract information is worth more than concrete details, which may become irrelevant once the design has progressed.

The question is how far to go. The paper names an error on each side.

| Level | What happens | Node |
|-------|--------------|------|
| Too concrete | Details enter too early. A design choice ends up inside an FR, and the designer meets imaginary complexity. | [premature detail](premature-detail.md), [how in the what](how-in-what.md), [imaginary complexity](imaginary-complexity.md) |
| Right | The needs are decomposed into independent functions, and detailed considerations are deferred. | [essential FR](essential-fr.md) |
| Too coarse | One FR that merely restates the business narrative, or that mixes the what and the how of the business domain and the functional domain. | [narrative restatement](narrative-restatement.md) |

The paper states the target in one sentence: "The only acceptable level at this stage is the level that results in capturing essential FRs." (page 11) The goal is to decompose the customer attributes into independent FRs, and rephrasing them does not reach it.

**Check.**

1. Does the list only repeat the need in other words? Then it is too coarse: decompose it.
2. Does an FR exist only because of one way of building the system? Then it is too concrete: it is a [derived FR](derived-fr.md), and it will appear later under the DP that causes it.

**The paper's example.** A flying object needs lift, thrust and maneuver. Landing is left out at this level because it comes from decomposing lift ([flying object](ex-flying-object.md)).

The paper compares this with identifying fundamental properties in physics and chemistry, such as what makes a substance behave as a fluid whatever it is made of. It cites Suh for the judgment that this step is the most difficult part of the design process.

## Links

- part-of: [problem formulation](problem-formulation.md)
- fixes: [premature detail](premature-detail.md), [how in the what](how-in-what.md), [narrative restatement](narrative-restatement.md)
