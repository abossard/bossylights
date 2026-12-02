---
name: public-text
description: Use before you write text that others read in the Bossylights repository or on GitHub - an issue, an issue comment, a hand-over, a pull request text, a review comment, a commit or merge message, README, or an artifact page. Holds the Simplified Technical English (ASD-STE100) rules and the crew's word list.
---

# Public text in Simplified Technical English

Run `stop-slop` first. Owner rule (2 Dec 2026): public text follows ASD-STE100: issues and their comments, pull requests, review comments, commit (land) messages, `README.md`, every artifact page (cockpit, tutorials, review pages). Product terms in `GLOSSARY.md` are technical names and stay. Not product docs in `docs/`, not crew mail, not chat with the owner.

## The rules

| # | Rule | Example |
|---|---|---|
| 1 | Approved words only, one meaning each. Technical names are permitted | "start the app", not "launch" |
| 2 | At most 20 words in an instruction, 25 in a description, 6 sentences in a paragraph | |
| 3 | One instruction per sentence, in the imperative | "Merge main. Then verify again." |
| 4 | Active voice. Simple present, past or future only | "The engine sends the frame." |
| 5 | No phrasal verbs, idioms, or "-ing" forms as nouns or adjectives | "remove", not "get rid of" |
| 6 | Keep "the", "a" and "this" | |
| 7 | Steps as a numbered list. A warning comes before its step | |

## Our words

| Not | Write |
|---|---|
| land, lands | merge, merges into main |
| slice / lane | part / work area |
| go (from the planner) | approval |
| ship / bump | release / increase |
| kick off, spin up | start |
| check out / tweak | examine / change |
| repro | the steps that show the problem |
| flaky | not reliable |
| blocker | a problem that stops the work |
| fix forward | correct it in a new pull request |
| wire (the API) | the API messages |
| catalog ghost | a control that is not in the product |
| head (of a fixture) | cell |

Names we keep: Bossylights, engine, shell, UI, DMX, DDP, Art-Net, sACN, universe, channel, fixture, mode, cell, segment, pad, fader, look, show, show file, patch, rig, Blackout, Master, Release, Identify, haze, strobe, dimmer, pan, tilt, gobo, tempo, beat, bar, APC, MIDI, QLC+, catalog, storyboard, kit, pull request, commit, branch, worktree, CI, mutant, test.
