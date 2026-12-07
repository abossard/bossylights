---
name: regen
description: Regenerate the files that Bossylights generates from code (engine-api.ts, controls.md, kit.md, inventory.json) and check them. Use after `git merge origin/main` shows a conflict in one of them, after any change to crates/wire, an engine-core type on the wire, ui/src/controls/ or mockups/src, and before `npm run verify`.
---

# Regenerate the generated files

Never merge these files by hand. Take either side of the conflict, then regenerate.

| File | Comes from | Command |
|---|---|---|
| `ui/src/engine-api.ts` | `crates/wire`, `crates/engine-core` | `UPDATE_TS=1 cargo test -p wire typescript_types_match_the_rust_types` |
| `ui/src/controls/inventory.json` | `mockups/src` | `node scripts/write-inventory.mjs` |
| `docs/design/controls.md` | `ui/src/controls/*.ts`, `inventory.json` | `node scripts/write-controls-doc.mjs` |
| `docs/design/kit.md` | `ui/src/controls/{spec,table}.ts`, `ui/src/catalog/compose.ts` | `node scripts/write-kit-doc.mjs` |

## Steps

1. In a conflict: `git checkout --theirs -- <file>` for each generated file (either side is fine, it is overwritten).
2. Run the four commands above, in this order.
3. Check: `cargo test -p wire && node --test scripts/inventory.test.mjs`. Both green.
4. `git diff --stat`: only generated files and your own edits changed. A change in a generated file that your diff cannot explain means `main` moved: read it, do not revert it.
5. Commit the generated files together with the change that caused them.

## Do not

- Edit a generated file by hand, not even one line.
- Regenerate without merging `origin/main` first when you are about to land.
