---
type: schema
title: Process map schema
description: Defines types of cards, fields, citations, and scores for evidence.
accuracy: 100
accuracy_basis: The rules come from the pinned ICM method and the requested review fields.
confidence: 99
confidence_basis: The schema is closed and the tools can inspect required fields.
---

# Process map schema

Each note has one home.
Names use kebab-case.
Generated index files are never edited by hand.

## Note types

| `type:` | Location | Job |
|---|---|---|
| catalog | a folder root | route to one card type |
| object | `objects/<cluster>/` | name a noun, rule, owner, or durable file |
| process | `processes/` | show one repeated movement |
| effect | `effects/` | route one stated change to its first-order hits |
| source | `sources/` | show source coverage and evidence gaps |
| schema | `_meta/` | define the map shape |
| tool | `_tools/` | name a check that the map runs |
| template | `_templates/` | define a blank card shape |

## Required fields

Every Markdown note has these frontmatter fields:

| Field | Value |
|---|---|
| `type` | one value from the table above |
| `title` | a short name for an index |
| `description` | one short sentence |
| `accuracy` | an integer from 0 to 100 |
| `accuracy_basis` | the direct check that supports the value |
| `confidence` | an integer from 0 to 100 |
| `confidence_basis` | the breadth or stability of the evidence |

Object and process cards also carry `universe`, `status`, and `entity`.
Evidence cards carry `source_commit` and `captured_at`.

## Score meanings

| Score | Accuracy | Confidence |
|---|---|---|
| 100 | A direct source check matches every claim | Every known source was read and checks agree |
| 90 to 99 | One small inference has a direct lead | Broad evidence agrees, but one gap remains |
| 75 to 89 | Several claims need interpretation | Evidence is partial or one source conflicts |
| 50 to 74 | The claim is a reasoned proposal | Important sources or checks are absent |
| 0 to 49 | The claim is not verified | The claim must not guide a change |

Scores are evidence about the note, not a grade for a person.
Do not average scores across a folder.
A folder score measures its own route and contract, not every file below it.

## Citation rules

- A repository claim cites `` `path:line` ``.
- An issue claim cites the full GitHub issue or comment URL.
- A card with no citation cannot use `status: verified`.
- A conflict names the current source that wins and the older source that loses.
- A direct quote keeps the source words and the source URL.

## Status

| `status:` | Meaning |
|---|---|
| stub | route exists, evidence is not complete |
| verified | date, commit, citations, and scores are present |
| stale | evidence changed and the card needs review |
| proposal | a source-backed change waits for owner approval |
