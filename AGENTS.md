# Bossylights

A live lighting desk for clubs, mobile rigs and DJ sets. The Rust engine in `crates/` owns the show and sends DMX. The window in `ui/` (`/desk.html`) shows it and sends what the operator does. `shell/` is the macOS app.

**2 things count, and nothing older:**
1. **The UX of the mockup.** `design/round4/GOAL.md` says it on 1 page. `BEHAVIOR.md` beside it has the details, and `OWNER.md` has the words of the owner.
2. **The architecture that this UX needs:** `design/round4/ARCHITECTURE.md`, 1 page with the state of each point.

- Understand what the owner wants to do with the desk, and build that. When something is not clear, look at the mockup.
- Write simple code that is easy to change. The engine decides everything about the show, and the window shows the result.
- The owner: "Performance comes from simple functional design with minimizing CPU operations, and stability comes through transparency, showing where latency and load come from." So write pure calculations on simple data, do each calculation 1 time and only when its input changed, and copy little.
- The light must be right, and it must keep running when the window has a fault. Test the way from the press to the DMX values.
- No fixed limits: the desk refuses nothing because there is too much of it. Each part shows its own latency and load on the Engine page and in the telemetry, so the operator sees what needs the time.
- Work on `main`, commit often, and push when it compiles. Several agents work here at the same time: change only your own lines, and commit whole files (`git commit -m "..." -- PATHS`), also when they have lines of others. Never commit parts of a file, and never touch the shared index with `git add -A`, `git reset` or `git apply --cached`.
- TUIOS is the 1 place for work and messages. Each order is a card on its board: claim it by its id, keep its state true, attach the handover and the proof to it, and write to its holder by mail. A session can continue each open card that nobody holds. Approvals belong to the owner.
- A session with more than 300,000 tokens hands over and starts itself again: write the handover, then `tuios new-window 'restart lead' --no-focus -- python3 harness/out/lead/restart-lead.py`. Never ask the owner to do it, and never tell him to type `/clear`. He had to say this 7 times.
- Nobody uses this app for real shows yet, also not the owner. There is no show, setting or old file to protect or to convert, so change what must change and use the real app for tests. Only `~/Desktop/cxe` stays closed. Engines that run at the same time use different ports.
- Scratch files go to `harness/out/`.

Run it: `cargo run -p engine-server`, `npm run ui`. Tests: `npm test`. Browser tests with a finished engine: `harness/out/b4/browser-test-still.sh FILE`.

`archive/` is history. Nobody reads it, and nothing in it is a rule. The global instructions of the owner always apply.
