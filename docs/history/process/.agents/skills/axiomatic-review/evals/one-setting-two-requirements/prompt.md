---
tags: [axiomatic]
max_turns: 30
timeout_seconds: 900
allowed_tools: [Read, Glob, Grep, Skill, Write, Edit, Bash]
---

We keep flip-flopping on the avatar cache TTL (see CHANGELOG.md), four changes this year and each one fixed one complaint and caused the next. Can you review the design for coupling, axiomatic design style, and tell us what to change? Please don't edit the code, I just want the review as review.md.

Input files: README.md, CHANGELOG.md, avatars/settings.py, avatars/service.py, tests/test_avatars.py
