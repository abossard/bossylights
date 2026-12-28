---
name: package-merge
description: Join finished packages in the merge checkout, find the faults that come only from the combination, and bring the result to main. For the merge agents and the lead.
---
# Merge packages

## Join (merge agent)
1. `harness/batch/merge-package.sh BRANCH BASE` of the main checkout puts a branch into the merge checkout with its own base, and leaves conflict marks. Keep what both sides want. For lists of imports take the names of both sides, and let `cargo fmt` sort them.
2. Never edit `harness/locks.json` or `ui/src/engine-api.ts` by hand. Run `UPDATE_TS=1 cargo test --manifest-path crates/wire/Cargo.toml`, and then `relock.mjs`.
3. Look for what the 2 sides did not know about each other, in `git diff main...HEAD --stat` and the diff of the branch:
   - a new list, map or state of one side that an action of the other side must also change: remove, move, rename, open, undo, unpatch;
   - a new case of an enum that the other side must handle;
   - the same rule two times, or a limit, a stack or a queue that got too small.
4. Repair each such fault in the module that owns the rule, and extend a test that shows it. The merge is one commit, and each repair is one of its own.
5. Run clippy on the full workspace, because `crates/output-orders/tests/real_code` has a copy of the start of the engine. Then the checks of `package-checks` and the browser tests of the places that you joined.

## Repair after a full check
- A test that passes alone is still a fault: find what it waited for. A freeze of the desk is always a fault.
- Change the expected value of a test only when a decision of the owner says so.

## Bring it to main (lead)
1. Look before the start which files really conflict: `git merge-tree --write-tree --name-only --merge-base=BASE main BRANCH`. When a branch took `main` in, its base is that commit of `main`.
2. Put 2 packages in one run when both are ready: it saves a full test run.
3. `chain.py FILE` makes one commit on `main` for each package, with lines `BASE|COMMIT|MESSAGE`. Compare its tip with the checked commit: only texts that came to `main` since then can differ.
4. Close the items in `plan/`, with a line `Proof:`. Move each open point to SMALL-REST. Run `tag-check.mjs`, and then push.
5. While a push runs, change nothing in the main checkout.
6. Update the progress page, tag the old branch, and remove the checkouts with their builds (owner, 2026-12-28: "remove all worktree copies").

## Learned

A line stays only with its evidence. The lead adds a line when an agent proved it, and deletes one that did not help in 3 packages.

- Set `WLED_SIMULATOR` for the full check, or the tests with the LED controller skip a part with no message. (FX-LAYERS, 2026-12-25)
- `npm ci` in a worktree moves the link of the push check. Use `npm ci --ignore-scripts`. (APP-WINDOW, 2026-12-25)
- A new checkout needs `git worktree add ../bossylights-roads/road-to-N road-to-N`, `npm ci --ignore-scripts`, and the songs of `crates/engine-server/tests/audio_hash.rs` in `.music`. (repairs of the Codex review, 2026-12-28)
- `chain.py` needs a base with the same tree as `main`. After a push, merge `main` into the merge checkout first, and take this merge commit as the next base. (WHY-SOURCES and STRIPS, 2026-12-28)
- Join a finished package at once with `noCheck: true`, and run the full check only with the last one: 2 full checks for 5 packages. (2026-12-27)
