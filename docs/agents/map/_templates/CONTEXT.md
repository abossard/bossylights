---
type: catalog
title: Map templates
description: Holds blank starters for object and process cards.
accuracy: 99
accuracy_basis: The templates start from the installed skill and add this map's required fields.
confidence: 99
confidence_basis: The schema and quality check cover the added fields.
---

# Map templates

This folder holds blank card starters.
The two starters extend the pinned `icm-architect` templates with this map's score fields.

## Inputs

- Reference (every run): `../_meta/schema.md`

## Process

1. Copy the matching starter.
2. Replace every placeholder before the card leaves `status: stub`.

## Outputs

- `object.md` starts an object card.
- `process.md` starts a process card.

## Check

A filled card has no brace placeholders.
