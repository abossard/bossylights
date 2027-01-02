# Bossylights

A live lighting desk for clubs, mobile rigs and DJ sets. Read `design/DESK.md` first: it says what we build and how to judge a change. `GLOSSARY.md` has the words.

- `crates/`: the Rust engine. It owns the show and sends the DMX. `crates/engine-server` runs it
- `ui/`: the window (`/desk.html`). `shell/`: the macOS app. `fx-scripts/`: the FX
- `theorylab/src/round4`: the mockup, for look and feel
- `design/round4/DJ-STATES.md` and `RECORDING.md`: the states of the decks and how recording works, for work on exactly that

Use your head. Understand what the person at the desk wants to do, build that, and use it to see if it is good. A change that nobody would notice is not worth making.

- Work on `main`, in small commits that compile. Others may work in the same folder: commit only your own files by path, and never `git add -A`, `git reset`, `git stash`.
- Pure calculations on simple data, and every rule in one place.
- Test what you changed, and not more.
- Do not touch `~/Desktop/cxe`. The app listens on port 7744: your own engine takes another port.
- Run: `cargo run -p engine-server`, `npm run ui`. App: `npm run app`. One browser test: `harness/out/b4/browser-test-still.sh FILE -g "NAME"`.
