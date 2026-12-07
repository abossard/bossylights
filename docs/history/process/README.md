# Legacy process archive

| Area | Archive path |
|---|---|
| Agent instructions and skills | `.agents/`, `.claude/`, `AGENTS.md`, and `CLAUDE.md` |
| ICM process map | `docs/agents/map/` |
| Process manuals and plans | `docs/agents/` and `plans/` |
| Proof, trial, verify, and merge tools | `scripts/`, `proof/`, and `.github/workflows/` |
| Completed process research | `research/` |

This folder keeps the previous process as history. The active repository does not load these files or run these tools.

The archive keeps each original path below `docs/history/process/`. This layout preserves internal relative links and skill symlinks.

Run `node docs/history/process/migrate.mjs --verify` to check the archive.
