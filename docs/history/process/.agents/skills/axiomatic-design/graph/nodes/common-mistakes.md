---
id: common-mistakes
type: pitfall
title: Common mistakes made by designers
summary: The deck's closing list of five: too few DPs, a decoupled design that is not recognized, more DPs than FRs, no robust design, and work on symptoms instead of the FRs.
sources: suh-ch10 s81
skills: axiomatic-review
---

The last slide of the deck is headed "1.8 Common Mistakes Made by Designers" and lists five. The slide is a bare list. Each mistake has a node that gathers what the rest of the deck says about it.

| No. | Wording of slide 81 | Node |
|-----|---------------------|------|
| i | "Coupling Due to Insufficient Number of DPs (Theorem 1)" | [Theorem 1](theorem-1-insufficient-dps.md) |
| ii | "Not Recognizing a Decoupled Design" | [not recognizing a decoupled design](mistake-unrecognized-decoupled.md) |
| iii | "Having more DPs than the number of FRs" | [more DPs than FRs](mistake-excess-dps.md) |
| iv | "Not creating a robust design -- not minimizing the information content through elimination of bias and reduction of variance" | [no robust design](mistake-not-robust.md) |
| v | "Concentrating on Symptoms rather than Cause -- Importance of Establishing and Concentrating on FR" | [symptoms instead of cause](mistake-symptoms-not-cause.md) |

The five fall into three groups:

- Mistakes i, ii and iii concern the [Independence Axiom](independence-axiom.md). Two are about the number of DPs and one is about reading the [design matrix](design-matrix.md).
- Mistake iv concerns the [Information Axiom](information-axiom.md).
- Mistake v concerns the [functional requirements](functional-requirement.md) themselves.

The paper adds mistakes that are made while the first FRs are written. They extend mistake v: [premature detail](premature-detail.md), [how in what](how-in-what.md), [compound FR](compound-fr.md), [narrative restatement](narrative-restatement.md) and [FRs from user requirements](frs-from-user-requirements.md).

A review of an existing design can use the five as a checklist: count the DPs against the FRs, try to reorder the matrix, look for DPs that no FR needs, compare the system range with the design range, and ask which FR each reported problem belongs to.

## Links

- part-of: [Axiomatic Design](axiomatic-design.md)
- requires: [design matrix](design-matrix.md)
