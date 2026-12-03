# #499 part 5: the 4 pstack skills

Research of 2 and 3 Dec. Read from the worktree `wip-499` at `34d95340`. Nothing in a repository changed.

## The answer

| Question | Answer | Proof |
|---|---|---|
| Can `npm run skills:update` hold a pin? | **Yes**, when the lock entry has a `ref` that is the full sha | run in scratch, section 3 |
| How does an entry get that `ref`? | `skills add michael-denyer/pstack-claude@<full 40-char sha>` | run in scratch, section 3 |
| The pin | `c5c8417aea6bac28da9b9166f85d143f61d2b2ca`, 2 Dec 19:43 UTC | `gh api repos/michael-denyer/pstack-claude/commits/c5c8417` |
| What is copied | 7 files in 4 folders, 6,195 bytes | section 2 |
| Are the copies unchanged? | 7 of 7 files have the git blob sha of the source at the pin | `git hash-object` against the tree of the pin |
| Recommended way | **A**: the skills tool with the full sha, and our own hash check in `check-skills.mjs` | section 4 |

Trap: the short sha does not pin. `add ...@c5c8417` installed from the newest commit, wrote no `ref`, and gave no error.

## 1. How skills are pinned here today

| Thing | State | Evidence |
|---|---|---|
| `skills-lock.json` | version 2, 8 entries, all from `abossard/bossycode`. Each has `source`, `commit` (full sha), `sourceType`, `skillPath`, `computedHash`. No entry has a `ref` | `skills-lock.json` |
| `skills:update` | `npx -y skills@1.9.0 update -p -y` | `package.json:31` |
| `.agents/skills/` | 15 real folders: 8 pinned, 7 local | `ls -la` |
| `.claude/skills/` | 15 links, each to `../../.agents/skills/<name>`. Git holds them as links (mode 120000) | `ls -la`, `git ls-files -s` |
| Licence of the pinned skills | `.agents/LICENSE-bossycode` (MIT). No script reads it | `ls -A .agents`, no hit in `scripts/` |
| `NOTICE` file | none in this repository | `find` |
| `scripts/layers.mjs` | no skill file and no script in it | no hit for `skills`, `.agents`, `scripts` |
| `scripts/check-licences.mjs` | reads Rust and npm dependencies and the UI fonts. Not skills | `scripts/check-licences.mjs:1-25` |
| `AGENTS.md` last line | "Skills in `skills-lock.json` are pinned from bossycode (`npm run skills:update`). Never edit them here." | `AGENTS.md:60` |
| Content check of pinned folders | none today. I computed the hash of the README method for all 8 folders: 8 of 8 equal the lock | section 3 |

### What `check-skills.mjs` checks

"Pinned" has one meaning in the code: the folder name is a key of `skills` in `skills-lock.json` (`scripts/agents/skills.mjs:16`).

| Check | Local skill | Pinned skill | Code |
|---|---|---|---|
| `SKILL.md` exists | yes | no | `skills.mjs:32` |
| `name` in the front matter equals the folder name | yes | no | `skills.mjs:35` |
| `description` starts with "Use when", "Use before", "Use after" or "Use at" | yes | no | `skills.mjs:36` |
| `.claude/skills/<name>` is a link to `../../.agents/skills/<name>` | yes | no | `skills.mjs:39-40` |
| One row in the `## Skills` table of `AGENTS.md`, link to its `SKILL.md`, at most 25 words | yes | **must have none** | `skills.mjs:58-70` |
| Each relative link in its `.md` files finds a file | yes | no | `check-skills.mjs:39` |
| A name in `.claude/skills` has a folder in `.agents/skills` | yes | yes | `skills.mjs:90-91` |
| `AGENTS.md` without the index table has at most 580 words (526 today, 54 free) | all | all | `skills.mjs:9`, `:73-78` |

I ran the check on a scratch copy with the 4 skills added:

| Case | Result |
|---|---|
| 4 folders and 4 links, names not in the lock | exit 1, 8 findings: 4 times "description does not start with", 4 times "is not in the index" |
| The same, names in the lock | exit 0 |
| In the lock, plus a row for `correct` in the index table | `index: correct has no folder in .agents/skills` |
| In the lock, no link in `.claude/skills` | exit 0. The check does not see a missing link of a pinned skill |

So a new pstack folder passes when its name is in `skills-lock.json`, it has no row in the index table, and the new line in `AGENTS.md` keeps the count at 580 words or less.

## 2. The source

| Fact | Value |
|---|---|
| Repository | `michael-denyer/pstack-claude`, public, not a fork, not archived, licence MIT, default branch `main` |
| Head of `main` on 2 Dec | `659af623a39f8265119e79eff784bf9338f39d58`, 21:10 UTC |
| The pin | `c5c8417aea6bac28da9b9166f85d143f61d2b2ca`, 19:43 UTC, "feat(get-pr-comments): collect review context in code (#614)", `VERSION` 0.9.164 |
| Head against the pin | 5 commits ahead, 26 files changed. None is in the 4 folders, none is `LICENSE` |
| Last change of `correct` | `1dba27e`, 15 Oct |
| Last change of the 3 principles | `e5adc4f`, 24 Nov: it added `agents/openai.yaml` |
| Skills in `plugins/pstack/skills` at the pin | 67 folders. None is named `verify`. No path in the tree has "verify" in it |

### The 7 files at the pin

Path under `plugins/pstack/skills/`. The lock hash is what `skills@1.9.0` wrote in scratch.

| Folder | File | Bytes | Git blob sha | Lock hash of the folder |
|---|---|---|---|---|
| `correct` | `SKILL.md` | 2,447 | `815d4f1b86696ee28a2b5961a21abdc125fed2b8` | `7962b6c21f6f3207ac9bbae36ee2ddb6f7eb9ec4ba842c3906b44eba726f5502` |
| `principle-prove-it-works` | `SKILL.md` | 1,627 | `68b5d03ea93c5004f032b4d98a58fa2d30062172` | `a97ab580d7ecaf091ad3fd6373abafcd1a5179b1366b830fa75a6cf349c65a2b` |
| | `agents/openai.yaml` | 43 | `5b1f887a9138416870f64ba2fe21602e4a59cfa7` | |
| `principle-build-the-lever` | `SKILL.md` | 1,443 | `f1984736764d035bdd3e93a8358f3132737e9231` | `883affb6e7142f96630f6b8169d4d803c21f60d61cb096c2740601d64b617b56` |
| | `agents/openai.yaml` | 43 | `5b1f887a9138416870f64ba2fe21602e4a59cfa7` | |
| `principle-encode-lessons-in-structure` | `SKILL.md` | 549 | `2c66bfe1222a3fdfa1cbc5bc197ccb726148d061` | `ccc35e6111cf11a1cf3f72cc97a611d4d3982e113921f0f2eaedfb7173973716` |
| | `agents/openai.yaml` | 43 | `5b1f887a9138416870f64ba2fe21602e4a59cfa7` | |

All files are ASCII with LF line ends. `agents/openai.yaml` is the same in the 3 folders:

```yaml
policy:
  allow_implicit_invocation: false
```

### Front matter

| Skill | `name` | `description` | Other key |
|---|---|---|---|
| correct | `correct` | "Find the mistakes agents keep repeating in this repo and make each one impossible. Try architecture first, then types, then a lint whose error names the fix, then a test, and write docs last. Prove each check fails on a real past mistake. Repeat this each time the operator corrects you. Use for /correct." | none |
| prove-it-works | `principle-prove-it-works` | "Apply after completing a task, before declaring done. Verify against the real artifact (run the feature, read the actual value, inspect the diff), not a proxy, self-report, or 'it compiles.'" | `user-invocable: false` |
| build-the-lever | `principle-build-the-lever` | "Apply to any non-trivial work, not just bulk work: edits, migrations, analyses, checks. Build the tool that does it or proves it (codemod, script, generator, or a skill your subagents follow) instead of working by hand. The tool is the artifact a reviewer can rerun." | `user-invocable: false` |
| encode-lessons | `principle-encode-lessons-in-structure` | "Apply when you catch yourself writing the same instruction a second time, or notice a recurring correction. Encode the rule as a lint, metadata flag, runtime check, or script instead of more text." | `user-invocable: false` |

### What the 4 files refer to

| Question | Answer |
|---|---|
| A link or path outside the own folder | none. No file has a Markdown link |
| Another pstack skill | none |
| A skill or command named `verify` | none. "Verify" is twice a plain verb in `principle-prove-it-works`. `principle-build-the-lever` says "verification contract" |
| A tool that we do not have | none. `correct` names "/correct", its own slash command |
| Where the name `verify` comes from | the pstack skill `create-verification-skill` writes `.claude/skills/verify/SKILL.md` with `name: verify`. We do not take that skill |

### Licence and credit

| File at the pin | Bytes | Content |
|---|---|---|
| `LICENSE` (the same bytes as `plugins/pstack/LICENSE`) | 1,101 | MIT. "Copyright (c) 2026 Lauren Tan" and "Copyright (c) 2026 Michael Denyer". Blob `3ebb69c2234f26ce81fa7fb3c67d783f9228bf25`, sha256 `5b1faca8cef6b7433b49c812c5e9e04bb1eb73b67171d67729983e0b46b9bb78` |
| `NOTICE-skills.md` | 1,991 | Names 3 sources. Ours is row 1: skills from `cursor/plugins/pstack`, (c) Lauren Tan. The changes of the port are (c) Michael Denyer |
| `LICENSE-cursor-team-kit`, `LICENSE-thermos` | 1,063 each | (c) 2026 Cursor. They cover 9 other skills. None of our 4 is in those lists |

`cursor/plugins/pstack/skills` has all 4 names too, so both copyright lines apply to our 4.
The skills tool copies no licence file: the skill folders hold none.

## 3. The tool: `skills@1.9.0`

Source of the facts: the npm tarball (`README.md`, `docs/commands.md`, `dist/`), read in scratch. Repository: `vercel-labs/skills`.

| Question | Documented | Run in scratch |
|---|---|---|
| A commit hash for each lock entry? | yes: "For a Git source, the entry also records the `commit`" (`README.md:108`) | yes |
| A form that pins a commit or a tag? | yes: `npx skills add owner/repo@v1.2.3 --skill my-skill`, "Pin a release tag or full commit" (`docs/commands.md:21-22`). Not in `--help` | yes: the entry gets `ref` and `commit`, both the full sha |
| A `#<ref>` form? | not documented. The code has it (`parseFragmentRef`) | `#c5c8417` fails: "Remote branch c5c8417 not found" |
| Does `update` keep the commit? | no for a plain entry: "`skills update` moves `commit` forward" (`README.md:108`). Nothing is written about an entry with a `ref` | see the next table |
| What does the hash cover? | every file of the folder, method and 3 test vectors in `README.md:87-106` | my 20-line script gives the lock hash for the 8 folders of today and for the 4 pstack folders |
| A check of disk against lock? | `skills list --json` gives `modified`. `skills check` exits 1. `experimental_install --frozen-lockfile` restores the locked commit | yes, all three, after I added one byte to `correct/SKILL.md` |

### Does `update -p -y` hold the pin? The run

| Step | Lock after the step |
|---|---|
| `add michael-denyer/pstack-claude@e36d113bb8686ccc7be8d6226057a807ee9ec465 --skill principle-prove-it-works` (an older commit: the folder has no `agents/openai.yaml` yet) | `ref` and `commit` = `e36d113b...` |
| `update -p -y` | "All project skills are up to date". `commit` stays `e36d113b...`, no `openai.yaml` |
| Control: I removed `ref` from the entry by hand, then `update -p -y` | "Updated 1 skill(s)". `commit` = `659af623...` (the head), `openai.yaml` arrives |
| New folder: `add ...@c5c8417aea6bac28da9b9166f85d143f61d2b2ca --skill correct principle-prove-it-works principle-build-the-lever principle-encode-lessons-in-structure -a universal claude-code -y` | 4 entries, `ref` = `commit` = the pin. 4 folders in `.agents/skills`, 4 links in `.claude/skills` to `../../.agents/skills/<name>` |
| `update -p -y` | lock unchanged, byte for byte |

Why it holds: `update` clones `entry.ref` (`dist/cli.mjs:2300`). A `ref` that is a full sha gives that commit each time.

The 4 entries have this form (the hashes are in section 2):

```json
"correct": {
  "source": "michael-denyer/pstack-claude",
  "ref": "c5c8417aea6bac28da9b9166f85d143f61d2b2ca",
  "commit": "c5c8417aea6bac28da9b9166f85d143f61d2b2ca",
  "sourceType": "github",
  "skillPath": "plugins/pstack/skills/correct/SKILL.md",
  "computedHash": "7962b6c21f6f3207ac9bbae36ee2ddb6f7eb9ec4ba842c3906b44eba726f5502"
}
```

### Traps of the tool

| Trap | What happened |
|---|---|
| Short sha after `@` | `add ...@c5c8417 --skill correct`: exit 0, installed from the head `659af62`, no `ref`. The tool accepts only a version tag or 40 hex characters as a pin |
| `update` does not repair an edited file | it compares the source with the lock, not the disk. `experimental_install` repairs it |
| Agent folders come from the machine | with `-a claude-code` alone the tool copied into `.claude/skills` and made no `.agents/skills`. Later `update` made a folder `agent/skills/` too. With `-a universal claude-code` the result had the form of this repository |
| Telemetry | on by default. `DISABLE_TELEMETRY=1` turns it off |

How I ran it: an empty folder in scratch, with `HOME`, the `XDG_*` folders and `TMPDIR` set to scratch, telemetry off. Logs: `/private/tmp/claude-501/-Users-abossard-Desktop-projects-bossylights/e1f6bec1-0ce6-46b1-9922-916a9c032c39/scratchpad/exp/` (a restart can clear it).

## 4. Ways to meet "copied unchanged at one pinned commit by one script"

| | A: the skills tool with the full sha (**recommended**) | B: our own fetch script | C: git subtree |
|---|---|---|---|
| The script | `npm run skills:update`, unchanged. The first copy is one `add` command with the full sha, run once | new `npm run skills:pstack`: fetch 7 files and `LICENSE` at the sha with `gh api`, write folders and links | `git subtree add`, by hand |
| Where the pin is | `skills-lock.json`: `ref` and `commit` of each of the 4 entries | a new pin file, for example `.agents/pstack-lock.json`: the sha and one sha256 for each file | a commit message |
| Files that change | `skills-lock.json`, `.agents/skills/<4>` (7 files), `.claude/skills/<4>` (4 links), `.agents/LICENSE-pstack`, `AGENTS.md:60`, `scripts/agents/skills.mjs`, `skills.test.mjs`, `scripts/check-skills.mjs` | all of A except the lock, plus a run script, a calculation module, its tests, the pin file, `package.json`, and a second exemption in `localSkills` | the folders, and a second exemption in `localSkills` |
| The check in `npm test`, no network | compute the README hash of each folder in the lock, compare with `computedHash`. Fail when an entry has a `ref` that is not its `commit` | compare the sha256 of each file with the pin file | none: no file holds the pin |
| Expected answers for its tests | the 3 test vectors of the tool's README | hand-made | none |
| Proof "the lock equals the source at the pin" (network, the checker runs it once) | `git hash-object` of the 7 files against the tree of the pin, or `npx -y skills@1.9.0 experimental_install --frozen-lockfile --force` in a scratch copy | the same `git hash-object` comparison | compare by hand |
| Risks | the short-sha trap. An `add` with no sha drops the `ref` (the check above catches both). The tool does not copy `LICENSE` | about 100 lines of our own code for what the tool does. Two lock files and two ways to be exempt. Needs `gh` | takes the whole repository (1,012 files, 67 skills) or needs 4 `subtree split` runs with new shas. `land` squashes, so the subtree record is lost |

Why A:

- The open question of decision 13 has an answer: `skills:update` holds a pin that is in the lock as `ref`.
- One lock, one script, one meaning of "pinned". `check-skills.mjs` already reads the lock.
- The new hash check also covers the 8 bossycode skills. "Never edit them here" has no check today.
- The pin has one place. A sha in `package.json` would be a second copy.

Two things that A leaves to the plan of slice 5:

| Open | Choice |
|---|---|
| `.agents/LICENSE-pstack` is a copy by hand | the check can hold its sha256 (`5b1faca8...`, section 2), or the Opus checker compares it once |
| Who names the agents | the first `add` needs `-a universal claude-code`. After that, look at `git status` after each `skills:update` |

## 5. Where the 4 skills and our rules disagree

Our own file must say that our rule wins in each row.

| Skill says | Our rule | Where our rule is |
|---|---|---|
| `correct`: "keep a table in the agent instruction file that pairs each rule with what enforces it" | the table is `docs/agents/rules.md`. `AGENTS.md` has a limit of 580 words | `plans/499.md` decision 12, `skills.mjs:9` |
| `correct`: "fix the most frequent classes now, one commit each" | one ticket, one branch. Plan before code. `land` squashes | `start-ticket/SKILL.md:8`, `ticket-plan`, `land-ticket/SKILL.md:28` |
| `correct`: "When the operator corrects you, fix the mistake and add the rule ... in the same change" | at most two fix rounds, "The rest: one follow-up issue" | `verify-branch/SKILL.md:12` |
| `correct`: an exception needs "a human's approval" and "an expiry date" | no such form exists here: no "expiry" in `docs/agents`, `docs/coding.md` or the local skills that I searched. Our file must name the human | `grep -i expiry` |
| `correct`: "Use for /correct" | no conflict of names: none of our 15 skills is `correct`. We take no `verify` | `ls .agents/skills` |
| `prove-it-works`: "run the feature" | a suite that starts the real app runs in `engine-slot`. A test holds at most one engine. Identify only, no Test output | `AGENTS.md` "Commands with a trap" and "Rules" |
| `prove-it-works`: "Truncated output (`\| tail -1`) ... prove nothing" | a heavy run writes to a file and you read the tail. Both hold when you also read the exit code | `build-and-test/SKILL.md:15` |
| `prove-it-works`: "before declaring done" | done is `npm run verify`, then the checker, then `land` | `verify-branch/SKILL.md` |
| `build-the-lever`: "Apply to any non-trivial work". "No script ... in the diff means you didn't apply it" | a new script follows `docs/coding.md` and has table tests. Our file must say if a ticket may add a script that its plan does not name | `docs/coding.md`, `build-and-test` |
| `build-the-lever`: "write ... one skill the delegates read and cannot edit" | a new skill is a local skill: `Use when`, a row in the index, the link. Pinned skills are never edited | `skills.mjs:30-42`, `AGENTS.md:60` |
| `build-the-lever`: fan out to delegates | the crew and its roles decide who works | `docs/agents/orchestration.md` |
| `encode-lessons`: "make the instruction more prominent and add an example of the failure mode" | `AGENTS.md` has 54 words free. Longer text needs another file | `skills.mjs:9` |
| `prove-it-works`: a red check must fail for the reason you predicted | no conflict. It agrees with "Red first" | `build-and-test/SKILL.md:10` |

Loading: the 3 principles do not load by themselves in Codex (`allow_implicit_invocation: false`) and are not in the slash menu of Claude Code (`user-invocable: false`). Our own file must name them at the step where they apply.

## Surprises

- pstack has no skill named `verify`, at the pin or at the head. Another pstack skill creates one.
- The short sha of the plan (`c5c8417`) gives a silent install without a pin.
- 3 of the 4 folders hold a second file, `agents/openai.yaml`. "The 4 `SKILL.md`" is 7 files.
- `principle-encode-lessons-in-structure` has its rule in the `description`. The body is 2 sentences: the exception and the corollary.
- The source has its own `NOTICE-skills.md`. The plan's "no `NOTICE-skills.md` exists" is true only for our repository.
- The source is a port of `cursor/plugins/pstack`. That is why `LICENSE` has two copyright lines.
- A pinned skill with a row in the `AGENTS.md` index fails the check.

## Not confirmed

- `npm run skills:update` in this repository with a mixed lock (8 entries with no `ref`, 4 with one). I ran only locks with one source.
- Which agent folders the tool writes on the owner's machine and in CI. My runs had an empty `HOME`.
- That a later version of the tool keeps the `ref` behaviour and the hash method. Only 1.9.0 was read and run.
- That Codex and Claude Code load the 4 skills as the two keys say. No harness trial.
- That the pin has a release tag. The newest tag that I saw is `v0.9.163` on another commit.
- Way C. I did not run `git subtree`.
- That `skills list --json` needs no network. I did not read that path.
