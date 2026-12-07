# #391 Deep UX and parametrisation review of Bossylights

You are `ux-review`, Gemini 4 Neon. The owner says you are great at UX and product design. Review the whole of Bossylights once, deeply, with focus on **UX** (the product as a person meets it, from first start to a live show) and **parametrisation** (how far every behaviour comes from data: fixture files, patch, looks, settings, rather than from code). Read issue #391 (`gh issue view 391`).

## Step 0: go deeper before you start (write the answers to `research/ux-review/DEEP.md`)

I want a deeper version of this task, not a bigger one. Before rewriting it: (1) say what a top professional in this field would do here that I am not asking for; (2) name the rawest material they would start from instead of what has already been digested for me; (3) name the specific methods and tools they would use; (4) say what, other than you or me, would show the result is right. Then rewrite this brief to ask for exactly that, and work from your rewrite. This brief is the floor, not the ceiling.

## What to read and run (the raw material)

| What | Where |
|---|---|
| How the project works, its rules | `AGENTS.md`, `docs/coding.md`, `docs/agents/owner-rules.md`, `docs/plan/requirements.md` |
| The design | `docs/design/` (theory, channel-model, looks, effects, who-wins, controls, kit, screens, ui-states, tempo-feeds, show-file-format, outputs) |
| The product UI | `ui/src/` (app, `kit/`, `controls/`, `catalog/`). Run it: `npm run engine` and `npm run ui` (http://127.0.0.1:5174), or the catalog `npm run catalog` |
| The engine and its API | `crates/` (engine-core, engine, rig, fixture-library, outputs, engine-server) |
| Fixture data | `crates/fixture-library/tests/definitions/*.qxf` and the QLC+ library |
| Recent explorations | `research/386-apc-midi/` (two APC concepts, the duel, the owner's verdict that the Gemini prototype explains itself better at first look), `research/rig-viz/` (3D garage) |
| Open work and decisions | GitHub issues (`gh issue list`), the map issue (label `map`), the storyboard catalog #102 |

## Angles (one Gemini 4 Neon subagent each, at xhigh, working alone)

Start each angle as its own subagent (Copilot's subagents, or `copilot -p "<angle brief>" --model gemini-4-neon --reasoning-effort xhigh --allow-all` in a shell), so they do not see each other. Give each the same raw material and its angle. Suggested angles, change them if your Step 0 finds better ones:

| # | Angle |
|---|---|
| A1 | First five minutes: from install to the first light on the real rig. What a newcomer sees, understands, gets stuck on |
| A2 | Building a show: patch, looks (steps, sequences, patterns, stacking), songs, timing. The mental model vs the screens |
| A3 | Playing live / busking: speed under pressure, who-wins, safety, recovery from mistakes, controllers (APC, MIDI) |
| A4 | Parametrisation: what is data and what is code. Fixture shapes assumed anywhere? Controls from metadata everywhere? Rooms, rigs, outputs, tempo as settings? |
| A5 | Visual language and plain words: the kit, consistency, states, density, words on screen (plain words rule), accessibility, dark-room use |
| A6 | Product truth: what the owner wants (requirements, owner rules, decisions) vs what is built and what the explorations promise |

## Write-up

- Use the bossycode skills in `research/ux-review/bossycode/skills/`: `simplicity-review`, `ousterhout-review`, `axiomatic-review` for judging, and **`stop-slop` on every text before it is published**.
- Findings become **GitHub issues**, children of #391: title says the problem in plain words; body visual first (mermaid with `<br/>` and no light fills, tables, screenshots linked from `research/ux-review/shots/` once committed); evidence (file:line, screenshot, scenario); one recommendation; severity (high, medium, low); labels `needs-triage`, the matching `area:*`, `kind:task` or `bug`. Group small findings into one issue per theme. At most 15 issues. No em dashes.
- Then update #391's body with a summary table linking every child issue, and a picture of the overall verdict.
- Keep your working notes, the angle reports and `DEEP.md` in `research/ux-review/` (the lead commits them).

## Rules

- No code changes. No commits, no pushes. Only write in `research/ux-review/` and GitHub issues.
- Never ask the person. Questions go to the lead: `tuios ask-agent -s bossy-crew -w d0171f9a "ux-review asks: <question, options, recommendation>"`. No answer in 10 minutes: decide, write the decision in `DEEP.md`, go on.
- When done, mail the lead: `tuios send-agent-message -s bossy-crew -w d0171f9a --from "$TUIOS_PANE_ID" 'ux-review: done, <n> issues: <numbers>'`.
