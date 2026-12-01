# Graph schema

The graph holds what the two sources say about Axiomatic Design, one idea per file. `nodes/` is the only place where the content is written. `INDEX.md`, `graph.json` and `explorer.html` are built from it by `python3 ../tools/adx.py graph build`, so edit a node and rebuild; do not edit the built files.

## A node

A node is `nodes/<id>.md`. The id is the file name, in lower case with hyphens.

```markdown
---
id: decoupled-design
type: concept
title: Decoupled design
summary: A design whose matrix is triangular. The FRs stay independent when the DPs are set in the order that the triangle gives.
sources: suh-ch10 s12 s15 s22; homay-2026 p5
---

Two or three short paragraphs in plain words.

## Links

- is-a: [design matrix](design-matrix.md)
- satisfies: [Independence Axiom](independence-axiom.md)
- requires: [DP sequence](dp-sequence.md)
```

The header takes one `key: value` per line and nothing nested.

| Key | Rule |
|-----|------|
| `id` | Same as the file name. |
| `type` | One of the types below. |
| `title` | The name a person would look up. |
| `summary` | One line, at most 220 characters, that can stand alone in the index. |
| `sources` | Entries separated by `;`. Each entry is a source key and then its locators. |
| `skills` | Optional. The skills that depend on this node, separated by spaces. |

## Types

| Type | Holds |
|------|-------|
| `source` | One of the documents. |
| `axiom` | One of the two design axioms. |
| `concept` | A term and what it means. |
| `equation` | A formula and how to read it. |
| `theorem` | A result that the sources state as following from the axioms. |
| `method` | Steps that a designer carries out. |
| `heuristic` | A test or question that helps a designer judge. |
| `pitfall` | A mistake that the sources warn about. |
| `claim` | A position that a source argues for and that a reader may dispute. |
| `example` | A worked case from a source. |
| `figure` | A picture or table from a source, redrawn. |
| `bridge` | Our reading of the theory for software. Not in the sources. |

## Sources

| Key | Document | Locator |
|-----|----------|---------|
| `suh-ch10` | "Chapter 10: Introduction to Axiomatic Design", an MIT OpenCourseWare slide deck that draws on Suh 2001. | `s1` to `s81`, the page of the PDF. A span is `s20-s22`. |
| `homay-2026` | Aydin Homay, "A Deep Dive into Axiomatic Design, Part I: Problem Formulation", arXiv:2605.25735v1, 25 May 2026. | `p1` to `p14`. |
| `suh-2001` | N. P. Suh, "Axiomatic Design: Advances and Applications", Oxford University Press, 2001. Used only where the deck points to the book for an answer that the deck leaves out. Written from memory, so check the book before relying on it. | Free text, for example `ex1.3`. |
| `bridge` | This repository. | None. |

A `bridge` node cites `bridge` and links to the source nodes that it reads with `interprets`. Every other node cites at least one of the documents. A source node says only what its sources say; the reading for software goes in a bridge node.

## Links

A link is a normal Markdown link to another node file. A typed link is a line under `## Links` in the form `- <relation>: [text](<id>.md), [text](<id>.md)`. A link in running text counts as an untyped `mentions`. Write each link once, on the node where the relation starts. The build adds the opposite direction.

| Relation | Read as |
|----------|---------|
| `is-a` | This is a kind of that. |
| `part-of` | This is one piece of that. |
| `maps-to` | This is translated into that in the next domain. |
| `requires` | This cannot be done or computed without that. |
| `satisfies` | This meets that axiom or rule. |
| `violates` | This breaks that axiom or rule. |
| `judged-by` | That is the instrument that tells whether this holds. |
| `leads-to` | This causes that. |
| `fixes` | This is a remedy for that. |
| `refines` | This says the same as that, more exactly. |
| `contrasts-with` | Learn this next to that; they are easy to confuse. |
| `illustrates` | This example shows that idea. |
| `depicts` | This figure draws that idea. |
| `interprets` | This bridge node reads that idea for software. |
| `supports` | This is evidence or an argument for that claim. |
| `disputes` | This argues against that claim. |

## Figures

A figure node embeds its drawing with `![alt](../../visuals/<name>.svg)`, or holds a Markdown table when the source figure is a table. The drawings in `../visuals/` are redrawn, never copied from the PDFs. Other nodes may embed the same drawing.

## Writing rules

- Write full sentences in plain words. `../../skills/stop-slop/SKILL.md` describes the style.
- Use your own words. Quote a source only where the exact wording matters, such as the two axioms, in quotation marks and with the locator.
- Keep the body under 60 lines. Split a node that needs more.
- Use no em dashes.
- Where the deck has a typing error, give the corrected reading and say so under "Deck erratum".

## Check

```bash
python3 ../tools/adx.py graph lint
```

The lint fails on a missing key, an unknown type, relation or source key, a locator outside the document, a link that points to no node, a drawing that does not exist, a node with no typed link, an em dash, and a body over 60 lines. It warns when the graph falls into separate pieces.

The lint proves that a locator lies inside its document. It does not prove that a quotation stands there. For that, run the quote check with your own copies of the two PDFs, which are not in this repository:

```bash
python3 ../tools/quote_check.py --deck ch10_axiomatic.pdf --paper 2605.25735v1.pdf
```

It looks for every phrase that a note puts in quotation marks on the slides or pages that the note cites. A phrase from a slide that holds only an image cannot be found that way. Compare it with the slide yourself and add a line to `quotes-checked-by-eye.tsv`.
