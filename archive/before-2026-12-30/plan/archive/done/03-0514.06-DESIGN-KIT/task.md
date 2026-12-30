The design checks work in other Rust projects too, with one settings file for each project. (part of ONE-PLACE)

The owner, 2026-12-24: "once you have a design verification system, make it so that it's parametrized and we can use it in other Rust projects as well."

The tool and the project are two things from the first line. The tool makes the facts, runs the gates, compares the numbers with the last ones, and runs the planted faults. It has no word, no path and no crate name of Bossylights in it. The settings file of the project has all the rest: the crates and folders, the catalog (each decision, its owner, and what shows a second place), the allowed edges, the numbers that can only fall, and the command that tries a new state. The tool stays in a folder of its own in this repository, until the owner wants it in a repository of its own. (D3)

A project with only Rust works with no window part. The part for TypeScript is an addition that a project can turn on.

A new project starts with one command. It lists the states that are asked in many places and writes a first settings file. The faults of today become the first numbers, so the project can start with no repair.

Not in this item: other languages, a server, a web page of its own, and a setting that only one project could need.

Verify:
- Bossylights gives the same facts, the same faults and the same numbers as before the split.
- A search of the tool folder finds no word, path or crate name of Bossylights. This check stays in the tests.
- A small sample project in the tests has 1 planted fault of each kind, and the tool finds each one with the name of the owner.
- The tool runs on a public Rust project that we did not write, at a fixed version, with only a new settings file. An agent that does not know the tool sets it up from its page of help. We record its time, its tokens, the faults that it finds, and how many of 20 of them are right.
- The tool folder does not change for the second project. Each change that it needs is a fault of the split, and comes back into this item.

Built on 2026-12-25, with the proof on gitui v0.27.0. The numbers are in `decisions/model.md`. Two parts of the text above are not built, and the reason is there too: a setting for the allowed edges, and one for the trial of a new state (D3).

Proof: `npm run test:tools`, and `design/start.mjs` with `design/README.md` on another project.
