The checks refuse a decision in a second place, and tell the builder who owns it. (part of ONE-PLACE)

One page with at most 8 design rules, each with a real example from this project, and the table of responsibilities. Each builder and each reviewer reads it. It replaces `docs/coding.md` and `docs/engine.md`, which are gone, and the 29 comments refer to it or go.

The catalog is data that the checks read: the decision, its owner, and what shows a second place. The gates run in `npm run test:checks`. The number of old faults is in a file, and it can only fall, as `scripts/ui-baseline.json` does.

Each package names in its brief the owner of each new decision. A design finding of a review is repaired in its package or becomes a line in the plan. After each merge the numbers go to the progress page.

Verify: at least 8 planted faults, with the gate that finds each one and its message. They stay as tests in `npm run test:tools`. Main gives no false alarm. The time of `npm run test:checks` before and after is in the result.
