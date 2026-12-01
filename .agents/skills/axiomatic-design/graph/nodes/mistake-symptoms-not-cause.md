---
id: mistake-symptoms-not-cause
type: pitfall
title: Mistake v: symptoms instead of cause
summary: The designer treats what goes wrong with a design instead of asking which FR it should satisfy. The deck's answer is to establish the FRs and keep attention on them.
sources: suh-ch10 s23 s81; homay-2026 p9
skills: axiomatic-review axiomatic-formulate
---

Slide 81 lists the mistake as "Concentrating on Symptoms rather than Cause -- Importance of Establishing and Concentrating on FR".

The deck gives this one line. The line sets symptoms against cause and then says where to look for the cause: in the [functional requirements](functional-requirement.md). Two things are asked of the designer. The first is to establish the FRs, which means to write them down. The second is to concentrate on them, which means to judge each problem by the FR that it belongs to.

The deck's own treatment of the [electrical connector](ex-electrical-connector.md) follows this advice. Slide 23 asks: "What is wrong with conventional connectors?" The answer is not a list of defects. It is one statement about the FRs: "It violates the Independence Axiom ... It is a coupled design."

The paper gives the reason why the FRs come first. If the first-level FRs are formulated incorrectly, "the error cannot be rectified through lower-level design decisions" (page 9). That is [Theorem S3](theorem-s3.md). Work on symptoms is work at the lower levels, and it cannot repair a fault at the top.

How to write the top FRs well is the subject of [problem formulation](problem-formulation.md).

**Check.** For each reported problem, name the FR that is not being met. If no FR can be named, the FRs are not yet established.

## Links

- part-of: [common mistakes](common-mistakes.md)
- requires: [functional requirement](functional-requirement.md)
