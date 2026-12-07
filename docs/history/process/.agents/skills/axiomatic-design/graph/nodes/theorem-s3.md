---
id: theorem-s3
type: theorem
title: Theorem S3: a wrong first level cannot be repaired below
summary: If the first-level FRs are formulated incorrectly, no design decision at a lower level can rectify the error.
sources: homay-2026 p9
skills: axiomatic-formulate
---

The paper cites Theorem S3 from Suh's book on complexity (2005, page 48):

If the first-level FRs are formulated incorrectly, the error cannot be rectified through lower-level design decisions.

The paper gives the theorem in these words and does not quote Suh's own statement or a proof. The deck does not mention it.

**Where the paper uses it.** The theorem closes the section on identifying [essential FRs](essential-fr.md). The [non-substitutability test](non-substitutability-test.md) says how to find them, and the theorem says why the search deserves the effort. [Zigzagging](zigzagging.md) produces a correct decomposition only when the essential FRs are right.

**What it means for the order of work.** Every [derived FR](derived-fr.md) exists because of an essential FR and the DP chosen for it. A wrong essential FR is therefore inherited by the whole branch under it. The paper does not describe the repair. From the theorem it can only happen at the top: go back to [problem formulation](problem-formulation.md), correct the FR, and decompose again.

The theorem is the counterpart, for errors, of what the paper says about coupling at the first level ([ontological asymmetry](ontological-asymmetry.md)). The deck warns against a related habit in its list of common mistakes: [concentrating on symptoms rather than the cause](mistake-symptoms-not-cause.md).

## Links

- supports: [ontological asymmetry](ontological-asymmetry.md)
- requires: [essential FR](essential-fr.md)
