# Plan #398 slice 3: the show locator

Parent plan: `plans/398.md` (tables B, C). Lane B files (`crates/engine-server`), built in lane C on the planner's ok (12-02).
No wire change: `ShowFile`, `Unopened`, `Request`, `Reply`, `API_VERSION` stay. No tick, no `engine-core` change.

```mermaid
flowchart LR
  Flag["--show-locator L"] --> Read{read L<br/>at most 128 KiB + 2}
  Read -- not there --> Default["L's folder / Show.bossylights"]
  Read -- one absolute<br/>.bossylights path --> Named[that path]
  Read -- cannot read --> CR["LeftAlone(CannotRead)<br/>no autosave"]
  Read -- anything else --> BR["LeftAlone(Broken 1:1 or 2:1)<br/>no autosave"]
  Default --> Open["show::open, as --show today"]
  Named --> Open
  SaveAs["SaveShowAs p"] --> W1[write p, no clobber]
  W1 -- ok --> W2["write L: L.saving, sync,<br/>rename, sync folder"]
  W2 -- ok --> Kept[Kept, destination p]
  W2 -- fails --> Undo["remove p<br/>SaveFailed(CannotWrite)"]
```

## The locator file

| | |
|---|---|
| Holds | one absolute path ending `.bossylights`, then `\n`. Written by the engine only |
| Read as | text, one trailing `\n` dropped, then the same check as `SaveShowAs` (`Destination::try_from`: absolute, `.bossylights`, no NUL, at most 128 KiB) |
| Then | `startup_path`, `show::open`: every row of today's `--show` |

## B. At start

| # | Locator | Engine opens | `ShowFile` | Files after |
|---|---|---|---|---|
| B1 | not there | `<folder of L>/Show.bossylights` | as `--show` (`Kept` or `LeftAlone`) | L not written |
| B2 | one valid path | that path | as `--show` | L unchanged |
| B3 | cannot read (a folder, no rights) | nothing: empty patch | `LeftAlone { why: CannotRead }` | nothing written |
| B4a | a second line (anything after the first `\n`) | as B3 | `LeftAlone { why: Broken { line: 2, column: 1 } }` | nothing written |
| B4b | empty, relative, not `.bossylights`, NUL, not UTF-8 | as B3 | `LeftAlone { why: Broken { line: 1, column: 1 } }` | nothing written |
| B4c | longer than the longest path (128 KiB) and its `\n`, whatever follows (a second line too) | as B3 | `LeftAlone { why: Broken { line: 1, column: 1 } }`: checked first, so the read bound does not change it | nothing written |
| B5 | `--show` given too | process exits 2 with the usage line | | |

Column is always 1: the locator has one field, a spot inside it says nothing more.
B3, B4: stderr names L and what the person does (planner 12-02). The window still says "the show file": its words for a locator go to #442.

## C. Saves with a locator

The locator changes only on `SaveShowAs`. `Destination::Current` (edit, `RetrySave`, `Stop`) never touches it.

| # | Event | Show file | Locator | Reply | After |
|---|---|---|---|---|---|
| C1 | edit or `RetrySave` | as today | not touched | as today | as today |
| C2 | `SaveShowAs p` | written (no clobber) | written | `Accepted` | `Kept`, destination `p` |
| C3 | `SaveShowAs p` | written | fails (read-only, not a file, `.saving` taken by a folder) | `SaveFailed { why: CannotWrite }` | `p` removed, state and old destination unchanged |
| C3b | as C3, and removing `p` fails | written | fails | `SaveFailed { why: CannotWrite }` | `p` stays; the next Save as to `p` is `AlreadyExists`. Not tested: the remove needs the folder write right the rename used a moment before, and nothing runs between them |
| C4 | `SaveShowAs p` | fails | not tried | `SaveFailed { why }` as today | unchanged |
| C5 | `SaveShowAs p` from B4 | written | replaced | `Accepted` | `Kept`, destination `p` |
| C6 | `Stop` with saves admitted | as today: each by C2 to C4 | | | |

**Change against `plans/398.md`:** C5 from B3. A locator that is a folder or has no rights is refused by the same guard as an autosave target (`write_file`: not a regular file, or read-only), so Save as from B3 is C3. The person's protection on the file wins over the engine replacing it. A symlinked locator reads (B2) but Save as is C3 for the same reason.

## Code

| File | Change |
|---|---|
| `crates/engine-server/src/main.rs` | `Settings.show: Option<show::Source>`; `--show-locator <file>`; a second show flag is an error (B5); usage line |
| `crates/engine-server/src/show.rs` | `pub enum Source { File(PathBuf), Locator(PathBuf) }`. `located(text) -> Result<PathBuf, Unopened>` (calculation), `locate(L)` (read, bounded). `keep` takes `locator: Option<PathBuf>`; the Save-as job writes `p` then L in one blocking task, removes `p` on a failed L (C3) |
| `crates/engine-server/src/lib.rs` | `serve(.., show: Option<show::Source>)`: a failed `locate` is `LeftAlone{why}`, else `show::open` as today. Only the start of `serve` |
| `crates/engine-server/tests/show.rs` | `engine_with` takes the show flag; tables B and C |
| `docs/engine.md` | Show file: start row with `--show-locator`, tables B and C |

Callers of `serve` in other tests change one argument (`Option<PathBuf>` to `Option<Source>`).

## Tests (rows walked)

| Rows | Test | Expected from outside the code |
|---|---|---|
| B4a, B4b, B4c | `show.rs` unit table `located`; B4c also through `locate` (`the_longest_locator_is_read_whole`) | hand-written strings |
| B5 | `main.rs` unit table `settings` (one more column) | usage text |
| B1, B2, B3, B4 | `tests/show.rs` table, real process: `Query` `show`, where an edit lands, the folder's names and L's bytes after `Stop`, stderr names L in B3, B4 only | bytes written by the test |
| C1 to C5 | `tests/show.rs` table, real process; C3 by a folder at `L.saving` (as #399 does) and by a read-only L; checks `p` is gone, L bytes unchanged, the next edit lands in the old file | |
| C2 end to end | Save as, one more PAR (only in the new file), `Stop`, start again with only `--show-locator`, no library: both PARs back, full red: DDP `[255, 0, 0]` from address 37 | as the restart test of `--show` |
| C6 | existing `stop_finishes_every_save_as_already_admitted`, now with a locator: both saves done, L names the second | |

## Order and merges

| Step | |
|---|---|
| 1 | this plan: planner + ux-review-2 |
| 2 | tests first, then code, `npm test`, `npm run verify` |
| 3 | merge `origin/main` after PR #450 (`tests/show.rs`) and #396 slice 2 (`serve`, `docs/engine.md`) when they land |
| 4 | ux-review-2 verify, land, then slice 4 (shell passes `--show-locator`) |
