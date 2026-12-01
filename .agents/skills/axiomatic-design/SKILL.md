---
name: axiomatic-design
description: Explain and apply Suh's Axiomatic Design from a cited knowledge graph that covers functional requirements and design parameters, the Independence and Information Axioms, design matrices, zigzagging, and essential and derived FRs. Use when the user names axiomatic design or one of these terms, asks why requirements interfere with each other or how to judge a design objectively, wants a design carried from needs to a chosen solution, or when it is unclear which of the axiomatic skills fits.
---

# Axiomatic Design

| The person wants | Use |
|------------------|-----|
| Needs turned into requirements | `axiomatic-formulate` |
| Requirements turned into an architecture or an order of work | `axiomatic-decompose` |
| A choice between candidates | `axiomatic-select` |
| A verdict on an existing design or code | `axiomatic-review` |
| All of it | The four in that order. Go past formulate only with requirements that a person confirmed. |

## Explaining the theory

Answer from what you know, at the length the question deserves. Use the notes only for what you cannot know or must not guess:

- **A citation.** Each note in [the graph](../../axiomatic/graph/INDEX.md) names the slide of the MIT deck or the page of Homay's 2026 paper that it restates. Find a note with `python3 ../../axiomatic/tools/adx.py` (path relative to this file; resolve it first, the shell starts in the user's project), as `adx.py graph search <words>`.
- **Homay's terms,** which are recent: [essential FR](../../axiomatic/graph/nodes/essential-fr.md), [derived FR](../../axiomatic/graph/nodes/derived-fr.md), [Theorem S3](../../axiomatic/graph/nodes/theorem-s3.md).
- **This repository's reading for software,** in the notes whose names start with `sw-`. Present it as ours, not as the sources'.
- **What the deck leaves open.** It asks about the beverage can, the knob and the mayor of Boston and gives no answer. Say so and do not supply one.

Cite a slide or page only when the person wants sources. A person who wants to study reads [the map](../../axiomatic/graph/MAP.md).
