---
id: ex-flying-object
type: example
title: Example: flying object
summary: The need for a flying object decomposes into lift, thrust and maneuver. Landing is not essential: it appears one level down, when lift is decomposed for a chosen design.
sources: homay-2026 p11 p12
skills: axiomatic-formulate
---

The paper uses this case to show the [right level of abstraction](abstraction-level.md).

**The need.** A customer needs a flying object.

**The essential FRs.** The designer does not restate the need in the functional domain. The need is decomposed into a set of [essential FRs](essential-fr.md) "such as":

- Lift
- Thrust
- Maneuver

**Why landing is not on the list.** The paper raises the question itself. Its answer: landing "emerges from the decomposition of 'lift' into lower-level FRs that regulate lift". Those lower-level FRs either balance the weight and sustain flight, or reduce lift on purpose, under controlled conditions, for descent and landing.

So landing is a [derived FR](derived-fr.md). Its formulation depends on the means chosen for lift. Depending on the design parameters that satisfy lift, the FRs of the next level might include landing wheels or landing skids.

**What the case teaches (our summary).**

- Too coarse would be a single FR that repeats the need ([narrative restatement](narrative-restatement.md)).
- Too concrete would be a list that already contains landing, wheels or skids.
- The right level names the functions without which the thing does not fly, and leaves the rest to [zigzagging](zigzagging.md).

The paper compares this degree of abstraction with identifying fundamental properties in physics and chemistry, such as the characteristics that make a substance behave as a fluid, whatever it is composed of.

## Links

- illustrates: [abstraction level](abstraction-level.md), [essential FR](essential-fr.md), [derived FR](derived-fr.md), [narrative restatement](narrative-restatement.md)
