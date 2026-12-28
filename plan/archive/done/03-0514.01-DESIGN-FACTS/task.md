One command makes the facts of the design from the code. (part of ONE-PLACE)

The tables: each state of the engine with its owner and each use of it, and if the compiler names this use when a state is added. Each field of the picture that the window reads, and if it shows, compares or decides with it. Each place that sends a command, with the condition around it. Rules that look the same in 2 places, also between Rust and TypeScript. The files that change together.

The agents already have a first tool for this: `look.py` asks the language servers of Rust and TypeScript. `outline FILE` gives the functions, types and tests of a file with their lines. `show NAME` gives the text of one function or type. `uses NAME` gives each use with the function around it. For the state of a play it needs 250 tokens for 56 uses in 12 files, and the file that owns the state has 9,600 tokens. Use it for the slices: `python3 design/look.py`, run in your checkout. It becomes a part of the tool line, in the repository and with tests. (owner, 2026-12-24: "use a language server or other code context tool to reduce how much code you have to read")

We measure it: file reading filled 80% of the context of the last 54 agents (2.9M of 3.7M tokens of tool results). The same count on the next 3 packages shows if it helped.

The study then gives each row a verdict: owner, second place, show only, hand only, or no decision. The rows are in 5 slices: play, light, song, names, and the contract with the window. Each slice has its own agent. With it come the table of responsibilities (module, what it decides, what it must not decide) and the trial with the state "paused" on the code of today.

One slice is done two times, by Opus 5.6 with low effort and by Sonnet 5.6 with high effort. We compare the found places, the wrong verdicts and the cost with an answer that a third agent checked. The better one builds the mechanical steps after this. (D2: public results do not agree on this, and Anthropic says to test it on your own work.)

Verify: the tables hold the 5 known places of "runs", the 10 places with `matches!` on the state of a play, and the 4 state machines of the UI with no user. 2 tables agree with a count that was made in another way, or each difference is explained. No row is without a verdict. The numbers of today are written into ONE-PLACE.

Done on 2026-12-25. The facts: 6,509 uses of states, 1,677 reads of a wire field in the window, 375 places that send. The verdicts: 455 second places, and 25 decisions where 2 places can give different answers today (`differences.md` in this folder). The compiler named 6 places for a new state, and 28 more had to change with no sign. On the same slice with 96 true places, Opus with low effort found 92 (17 wrong) and Sonnet with high effort 89 (7 wrong).

Proof: `design/facts.mjs` makes the facts, and its test is in `npm run test:tools`.
