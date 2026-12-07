---
type: catalog
title: Map metadata
description: Holds the closed schema for map notes.
accuracy: 100
accuracy_basis: Every listed field has a direct use in the map.
confidence: 99
confidence_basis: The schema covers all planned note types and review fields.
---

# Map metadata

This folder holds stable rules for the map.

## Inputs

- Reference (every run): `schema.md`

## Process

1. Read the schema before you add a note type or field.
2. Change the schema and its affected template in the same pull request.

## Outputs

- `schema.md` defines valid notes, scores, citations, and status values.

## Check

A new note type exists in the schema before any note uses it.
