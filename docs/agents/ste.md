# Public text in Simplified Technical English

Owner rule (2 Dec 2026): all public text follows ASD-STE100, Simplified Technical English (STE).

| Text | STE |
|---|---|
| GitHub issues and their comments, pull requests, review comments | yes |
| Commit messages (the land message) | yes |
| `README.md`, the cockpit page | yes |
| Product documentation in `docs/` (design, plan, engine) | no |
| Crew mail in tuios, chat with the owner | no |

The rules in `AGENTS.md` "How to write" also apply: a picture or a table first, few words, no em dashes.

## The rules

| # | Rule | Not STE | STE |
|---|---|---|---|
| 1 | Use only approved words. Each word has one meaning | "launch the app" | "start the app" |
| 2 | Technical names are permitted (see the list below) | | "Set the fader to 50%." |
| 3 | Write a maximum of 20 words in an instruction, 25 in a description | | |
| 4 | Write one instruction in each sentence | "Merge main and verify again." | "Merge main. Then verify again." |
| 5 | Use the imperative for instructions | "You should run verify." | "Run verify." |
| 6 | Use the active voice | "The frame is sent by the engine." | "The engine sends the frame." |
| 7 | Use only these tenses: simple present, simple past, simple future | "has been landing" | "landed", "lands" |
| 8 | Do not use phrasal verbs or idioms | "get rid of", "spin up" | "remove", "start" |
| 9 | Do not use "-ing" forms as nouns or adjectives | "the missing commands" | "the commands that are not there" |
| 10 | Keep "the", "a" and "this" | "Pad off shows lower look" | "When you set a pad to off, the look below it shows." |
| 11 | Write a maximum of 6 sentences in a paragraph | | |
| 12 | Use a list or a table for a sequence of steps, with numbers | | |
| 13 | Write a warning or a caution before the step it is about | | |

## Our words

Crew words are not STE. Use the STE words in public text.

| Do not write | Write |
|---|---|
| land, lands | merge, merges into main |
| slice | part |
| lane | work area |
| go (from the planner) | approval |
| ship | release |
| bump (a version) | increase |
| kick off, spin up | start |
| check out (a tool) | examine |
| tweak | change |
| repro | the steps that show the problem |
| flaky | not reliable |
| blocker | a problem that stops the work |
| fix forward | correct it in a new pull request |
| wire (the API) | the API messages |
| catalog ghost | a control that is not in the product |
| head (of a fixture) | cell |

## Technical names we keep

These are names, not general words. STE permits them.

Bossylights, engine, shell, UI, DMX, DDP, Art-Net, sACN, universe, channel, fixture, mode, cell, segment, pad, fader, look, show, show file, patch, rig, Blackout, Master, Release, Identify, haze, strobe, dimmer, pan, tilt, gobo, tempo, beat, bar, APC, MIDI, QLC+, catalog, storyboard, kit, pull request, commit, branch, worktree, CI, mutant, test.

## Check

The official STE dictionary has copyright. ASD gives it free on request: <https://www.asd-ste100.org>. It is not in this repository.

Before you post public text, do these steps:

1. Read each sentence. Count the words.
2. Find each verb. Make sure that it is active and in a permitted tense.
3. Replace each crew word with the word in the table above.
