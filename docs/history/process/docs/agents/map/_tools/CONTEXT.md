---
type: catalog
title: Map tools
description: Holds the pinned local checks for links, indexes, and graphs.
accuracy: 99
accuracy_basis: Three copied scripts match the pin, and two local scripts have their own checks.
confidence: 99
confidence_basis: The copied bytes are stable and the local checks run in CI.
---

# Map tools

This folder holds three copied scripts from the pinned `icm-architect` skill:
`index.py`, `links.py`, and `viz.py`.
Do not edit those copied files in the map.
`quality.py` and `quality_test.py` are local checks for this repository map.

## Inputs

- Reference (every run): `../../../../AGENTS.md`
- Reference (every run): `../_meta/schema.md`

## Process

1. Run `index.py` after a card changes.
2. Run `links.py` after a link or input path changes.
3. Run `quality.py` after a score or field changes.
4. Run `viz.py` only when a graph is needed.
5. Run `npm run test:process-map` before a pull request.

## Outputs

- `_index.md` files in note shelves.
- a graph file when a caller asks for one.

## Check

`npm run test:process-map` passes.
