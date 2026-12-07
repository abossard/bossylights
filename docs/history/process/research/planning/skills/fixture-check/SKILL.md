---
name: fixture-check
description: Measure what a change to crates/fixture-library or crates/rig does to real fixtures: the whole QLC+ corpus and the owner's five garage fixtures, before and after. Use in every ticket that changes how a fixture file is read or lowered, and when verifying such a branch.
---

# Check a change against real fixtures

| Set | Folder |
|---|---|
| The owner's five | `research/rig-viz/fixtures/` |
| QLC+ corpus, 1,782 files | `/Users/abossard/Desktop/projects/qlcplus/resources/fixtures` |
| Pinned test files | `crates/fixture-library/tests/definitions/`, `crates/rig/tests/definitions/` |

## Before and after, as one diff

```sh
S=$(mktemp -d)
git worktree add --detach "$S/base" origin/main
for set in garage:research/rig-viz/fixtures corpus:/Users/abossard/Desktop/projects/qlcplus/resources/fixtures; do
  name=${set%%:*}; dir=${set#*:}
  (cd "$S/base" && cargo run -q -p fixture-library --example read_folder -- "$dir") > "$S/$name.before.txt" 2>&1
  cargo run -q -p fixture-library --example read_folder -- "$dir" > "$S/$name.after.txt" 2>&1
  diff "$S/$name.before.txt" "$S/$name.after.txt" > "$S/$name.diff"; wc -l "$S/$name.diff"
done
git worktree remove "$S/base"
```

Use an absolute path for the garage folder when you run the base copy.

## Read the diff

| Line that moved | Ask |
|---|---|
| files read, files failed, modes refused | did a mode of the owner's five get refused? That blocks the owner's rig |
| functions, "other", fine bytes, defaults | is each moved count explained by your plan, with the number it predicted? |
| a count you did not plan to move | find one file that causes it before you go on. Name it in the plan |

## Rules

- The expected numbers come from the plan, written before the run. A number that only matches the code proves nothing.
- A fixture that comes out wrong because its file is wrong: fix the file and send it to QLC+. Never a rule for one model.
- A broken mode is refused with its reason. It is never loaded with a warning.
- Put the numbers in the hand-over: files, modes, what moved, what you did not check (no physical fixture was driven, unless one was).
