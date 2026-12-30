# Bossylights

A live lighting desk for clubs, mobile rigs and DJ sets. The Rust engine in `crates/` owns the show and sends DMX. The window in `ui/` (`/desk.html`) shows it and sends what the operator does. `shell/` is the macOS app.

**The goal is the mockup:** `theorylab/src/round4` at the tag `mockup-locked-2026-12-30`. The desk looks like it, works like it and has its keys, with real light. `design/round4/OWNER.md` has the words of the owner, and the latest words win. `design/round4/BEHAVIOR.md` says how each part works, and `GLOSSARY.md` has the words on the screen.

- Understand what the owner wants to do with the desk, and build that. When something is not clear, look at the mockup.
- Write simple code that is easy to change. The engine decides everything about the show, and the window shows the result.
- The owner: "Performance comes from simple functional design with minimizing CPU operations, and stability comes through transparency, showing where latency and load come from." So write pure calculations on simple data, do each calculation 1 time and only when its input changed, and copy little.
- The light must be right, and it must keep running when the window has a fault. Test the way from the press to the DMX values.
- No fixed limits: the desk refuses nothing because there is too much of it. Each part shows its own latency and load on the Engine page and in the telemetry, so the operator sees what needs the time.
- Work on `main`, commit often, and push when it compiles. Several agents work here at the same time: change only your own lines, and commit whole files (`git commit -m "..." -- PATHS`), also when they have lines of others. Never commit parts of a file, and never touch the shared index with `git add -A`, `git reset` or `git apply --cached`.
- Port 7744 and `~/Desktop/cxe` belong to the owner. Test engines use a free port and a copy of a show.
- Scratch files go to `harness/out/`.

Run it: `cargo run -p engine-server`, `npm run ui`. Tests: `npm test`. Browser tests with a finished engine: `harness/out/b4/browser-test-still.sh FILE`.

`archive/` is history. Nobody reads it, and nothing in it is a rule.
