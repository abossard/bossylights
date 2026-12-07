# Axiomatic Design on one page

The shared terms of the five axiomatic skills. Each term links to its node in the [knowledge graph](graph/INDEX.md), where the sources are cited by slide and page.

## What and how

[Design](graph/nodes/design.md) is the interplay between what we want to achieve and how we achieve it. The work passes through [four domains](graph/nodes/four-domains.md), and each one is the "how" of the one before it.

| Domain | Holds | In software ([our reading](graph/nodes/sw-domains.md)) |
|--------|-------|-------------|
| Customer | [CA](graph/nodes/customer-attribute.md): what the customer wants | A need in the customer's words |
| Functional | [FR](graph/nodes/functional-requirement.md): what the design must do | Behaviour seen from outside, with a range |
| Physical | [DP](graph/nodes/design-parameter.md): what is chosen so that the FR holds | A module, interface, data structure, algorithm or setting |
| Process | [PV](graph/nodes/process-variable.md): what produces the DP | Code, pipeline, infrastructure, owning team |

- An **FR** starts with a verb, holds one function, names no means, and carries a [design range](graph/nodes/design-range.md): the bounds within which it counts as satisfied. The FRs of one level are a minimum set and are independent of each other.
- A **DP** is a noun: the thing chosen for one FR. Each FR gets one DP.
- A [constraint](graph/nodes/constraint.md) bounds the acceptable solutions and gets no DP. An input constraint comes with the task. A system constraint comes from a DP chosen earlier.
- An [essential FR](graph/nodes/essential-fr.md) is on the first level. It comes straight from the needs, before any solution exists, and a person confirms it ([human gate](graph/nodes/human-gate.md)). A [derived FR](graph/nodes/derived-fr.md) is on a lower level and exists because of a chosen DP.

## Axiom 1: keep the FRs independent

Write the [design matrix](graph/nodes/design-matrix.md) with FRs as rows and DPs as columns. Put an X where a change to that DP can push that FR out of its range, and a 0 elsewhere.

| Form | Class | Meaning |
|------|-------|---------|
| Diagonal | [uncoupled](graph/nodes/uncoupled-design.md) | Each DP sets its own FR. Any order works. Acceptable. |
| Triangular | [decoupled](graph/nodes/decoupled-design.md) | Independent when the DPs are set in one [sequence](graph/nodes/dp-sequence.md). Acceptable, and the sequence must be recorded. |
| Anything else | [coupled](graph/nodes/coupled-design.md) | Setting one FR disturbs another. Violates the axiom. |

Fewer DPs than FRs is always coupled ([Theorem 1](graph/nodes/theorem-1-insufficient-dps.md)). More DPs than FRs is [redundant](graph/nodes/redundant-design.md). Equal numbers with independence is [ideal](graph/nodes/ideal-design.md).

## Axiom 2: minimize the information content

For each FR compare the design range with the [system range](graph/nodes/system-range.md): what the chosen design delivers, as a distribution. The probability P of success is the share of the system range inside the design range. The [information content](graph/nodes/information-content.md) is `I = log2(1/P)` bits, summed over independent FRs. Among designs that pass Axiom 1, the one with the fewest bits is best. No overlap means infinite bits: the design cannot work.

## Zigzagging

[Zigzag](graph/nodes/zigzagging.md) between the domains: choose the DPs for one level of FRs, check the matrix, and only then write the next level of FRs, which follow from the chosen DPs. Check the matrix at every level.

## Answering a person

Lead with the answer to what was asked, in the person's own words for things, and at the length that the question deserves. The method is how you got there. Keep its terms (FR, DP, bits, the names of the tests) out of the answer unless the person uses them or needs them to check your work. Put the matrix, the tool's output or the full record after the answer, or in the file that was asked for, and leave no other file behind.

A person who asks about their own design needs evidence from their own files. Cite a slide or a page only when the person asked about the theory, because they cannot open a slide that you name.

When you do explain the theory, keep the voices apart. A statement about it comes from a node and carries that node's citation, such as "deck, slide 22" or "Homay 2026, page 8". A node of type `bridge` is this repository's reading for software, so present it as ours. Where the sources are silent, say so.

## Tool

`python3 tools/adx.py` next to this file: `matrix` classifies a design matrix, `info` computes bits, `frlint` asks questions about FR statements, `graph search <words>` and `graph neighbors <id>` look things up in the graph. Each reads Markdown tables, so a table in a design document is also the tool's input.
