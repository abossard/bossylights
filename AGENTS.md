# Bossylights

A live lighting desk for clubs, mobile rigs and DJ sets. The Rust engine in `crates/` owns the show and sends DMX. The window in `ui/` (`/desk.html`) shows it and sends what the operator does. `shell/` is the macOS app. `theorylab/src/round4` is the mockup.

## Read what your work needs

| Page in `design/round4/` | What it says |
|---|---|
| `GOAL.md` | The UX that we build, on 1 page. Read it first |
| `OWNER.md` | What the owner decided. It wins over all other pages |
| `ARCHITECTURE.md` | What the UX needs from the code |
| `BEHAVIOR.md` | How each screen works. Read only the part of your screen |
| `OPEN.md` | What is still open, in its order |

`GLOSSARY.md` has the words that the operator sees. `archive/` is history: do not read it.

## Rules

- Understand what the operator wants to do, and build that. When something is not clear, look at the mockup.
- The engine decides everything about the show, and the window shows the result. Write pure calculations on simple data, do each one 1 time and only when its input changed.
- The light must be right, and it must keep running when the window has an error. Test the way from the press to the DMX values.
- No fixed limits: the desk refuses nothing because there is too much of it. Each part shows its own latency and load.
- Nobody uses the app for real shows yet, so there is nothing to protect or to convert. Only `~/Desktop/cxe` stays closed.

## Work

- Work on `main`, commit often, and push when it compiles. Several agents work here at the same time: change only your own lines, and commit whole files (`git commit -m "..." -- PATHS`). Never use `git add -A`, `git reset` or `git apply --cached`.
- The cards on the board of TUIOS have the work. Claim a card by its id, keep its state true, and attach the handover and the proof to it.
- Above 300,000 tokens, or earlier when your language gets strange: write the handover, and start again with a new context. Never ask the owner to do it. The lead uses `harness/out/lead/restart-lead.py`.
- Scratch files go to `harness/out/`. Delete them when the card is finished. Engines that run at the same time use different ports.
- Run it: `cargo run -p engine-server`, `npm run ui`. Test: `npm test`, or 1 browser test with a finished engine: `harness/out/b4/browser-test-still.sh FILE`.
