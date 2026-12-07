# Plan #398 slice 4: the shell passes the show locator

Parent plan: `plans/398.md` (table A, "Universe 5 end to end"). Lane C files only: `shell/`, `e2e/shell.spec.ts`, `scripts/release-shell.mjs`, `docs/engine.md`.
No engine change, no API message. Slice 3 (cb69eb4) gave the engine `--show-locator`.

```mermaid
flowchart LR
  Setup["Tauri setup()"] --> Dir{"app data dir<br/>(debug: BOSSYLIGHTS_DATA_DIR first)"}
  Dir -- create_dir_all ok --> Loc["--show-locator<br/>data/show-location"]
  Dir -- fails, or no dir --> No["no --show-locator<br/>stderr says why"]
  Shelf{"resources/fixtures<br/>a folder?"} -- yes --> Fix["--fixtures shelf"]
  Shelf -- no --> NoFix[no --fixtures]
  Loc --> Args["engine_args(address, shelf, data)<br/>a calculation"]
  No --> Args
  Fix --> Args
  NoFix --> Args
  Args --> Meet["meet / watch / start_ours<br/>start the engine with them"]
```

## A. What the shell starts the engine with: `engine_args(address, shelf, data)`

| # | shelf | data folder | Engine args |
|---|---|---|---|
| A1 | a folder | made | `--listen <a> --universes 16 --fixtures <shelf> --show-locator <data>/show-location` |
| A2 | missing (broken install) | made | A1 without `--fixtures` |
| A3 | a folder | cannot be made | A1 without `--show-locator`: `show` is `None`, Save as still works (#399) |
| A4 | missing | cannot be made | `--listen <a> --universes 16` |

A3, A4 in the window: show `None` says "No show file chosen. Changes are unsaved." with Save as (`ui/src/picture.ts`, since #399). No new UI.

What the engine does with the locator is slice 3 (tables B, C of `plans/398-slice-3.md`): first start opens `<data>/Show.bossylights` (B1), autosave keeps it, Save as moves the locator.

## Where the data folder is: `data_folder(dir)`

| # | Asked for | Result |
|---|---|---|
| F1 | a folder that is there | `Some(dir)` |
| F2 | a folder not there yet, its parent writable | made (with missing parents), `Some(dir)` |
| F3 | a path below a regular file (cannot be made) | `None`, stderr `bossylights: cannot make the data folder <dir>: <error>; the show is not kept` |
| F4 | Tauri has no app data dir | `None`, same stderr without an error |

Which dir is asked for: debug build, `BOSSYLIGHTS_DATA_DIR` when set; else `app.path().app_data_dir()` (`~/Library/Application Support/app.bossylights.desk`). A release build never reads the variable: it goes into `DEBUG_ONLY`.

## Code

| File | Change |
|---|---|
| `shell/src/main.rs` | `data_folder(dir) -> Option<PathBuf>` (action: `create_dir_all`). `engine_args` takes `data: Option<&Path>`. `setup()` computes the args once; `meet`, `watch`, `start_ours` take the args instead of `shelf` (the args are what they pass on) |
| `scripts/release-shell.mjs` | `BOSSYLIGHTS_DATA_DIR` in `DEBUG_ONLY` |
| `e2e/shell.spec.ts` | `startShell` gives every shell a fresh `BOSSYLIGHTS_DATA_DIR` (a test never writes to the person's app data); the universe 5 test restarts the shell |
| `docs/engine.md` | Desktop app row: `--show-locator <app data>/show-location`, none when the folder cannot be made. Show locator section: who passes it |

## Tests (rows walked)

| Rows | Test | Expected from outside the code |
|---|---|---|
| A1 to A4 | `shell/src/main.rs` unit table `what_the_shell_starts_the_engine_with`, one more column | hand-written args |
| F1 to F3 | `shell/src/main.rs` unit table on a temp folder: there, new two levels deep, below a file | the folder on disk after |
| `DEBUG_ONLY` | `npm run test:release-shell` (exists): the release shell holds no `BOSSYLIGHTS_DATA_DIR`, the debug one does | |
| A1 + universe 5 end to end | `e2e/shell.spec.ts` "the engine the shell starts reads the fixtures shipped with the app, has universe 5 and keeps the show": fresh data folder; `show` is `Kept` at `<data>/Show.bossylights`; patch Generic RGB at u5 a1, DDP `[200, 0, 0, 0]` as today; `Stop`, kill the shell; start the shell again on the same data folder: `patch` holds the Wash at u5 a1 without a new `Patch`, output and `SetChannel` again, DDP `[200, 0, 0, 0]` | bytes hand-worked in `plans/398.md`; file path from table B1 |

F4 is not tested: Tauri's macOS app data dir is always there; the branch shares F3's line.
A3 is not run end to end: the engine side of "no locator" is today's start without `--show`, walked by the existing tests.

## Order and merges

| Step | |
|---|---|
| 1 | this plan: planner |
| 2 | tests first, then code, `npm test`, `npm run verify` |
| 3 | check: an Opus checker (Rust shell code, no UI change; owner rule of 2 Dec) |
| 4 | planner go, land message in STE, land; then #454 |
