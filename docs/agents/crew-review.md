# Check a commit as a user

| Mode | What the check uses | What it does not use |
|---|---|---|
| `use` | A real user journey, screenshots at desktop and phone widths, and bytes from an independent receiver | A source diff, hardware tests on the owner's rig |
| `crew` | The visible results of a crew command with good and planted bad inputs | The crew command's source |
| `design` | One committed design document and the scenarios in the brief | Shell commands, a source diff |

1. Push the commit to review. Use its full commit ID.
2. Write `.claude/decisions/crew/verification/<issue>-<mode>.json` in the main checkout. Give the user steps and expected answers in `brief`. Cite their source, such as the issue, a storyboard row, or an independent hand table.
3. From a checkout of the same repository, run `scripts/agents/crew-review <mode> <issue> <full-commit>` with Git, Python 3.10 or later, `lsof` and the signed-in Copilot CLI on `PATH`.
4. Read `crew/reports/<issue>-check.md`. Confirm the commit and selected scope. Open the linked files under `crew/reports/<issue>-shots/`. Do not submit a review that cannot show the requested behavior.

The verdict does not replace `npm run verify`, planner approval, or CI. A status of 75 means that the verifier role is busy or that all three checkout slots are in use. Keep the request on the review queue. Do not create a separate checkout to run it.

## Briefs

| Mode | Required fields in addition to `brief` |
|---|---|
| `design` | `document`: one Markdown design file under `docs`, `research`, or `plans` at the selected commit. |
| `crew` | `cases`: at least one `good` and one `bad` case. |
| `use` | `cases`, `capture`: one raw-byte evidence file, and `shots`: the expected PNG paths at desktop and phone widths. |

This is a crew brief, not model output. Write it yourself or check it before the run. Each case executes the exact `argv` you supply, with no shell expansion. Only the reviewer can choose when to run a declared case. It cannot add arguments or start another command. Use disposable inputs and local outputs; never include a push, merge, hardware action or change to the live crew. If the case starts the real app, it must use the engine slot. A relative command runs in the detached checkout.

```json
{
  "brief": "Open a valid show. Expect Ready. Open a missing show. Expect Cannot open, with no show created. Source: issue acceptance table.",
  "cases": [
    {"id": "open", "kind": "good", "argv": ["node", "scripts/example.mjs", "good"], "expectedExit": 0},
    {"id": "refuse", "kind": "bad", "argv": ["node", "scripts/example.mjs", "missing"], "expectedExit": 2}
  ]
}
```

The example shows the brief format. `scripts/example.mjs` is not a Bossylights command. Use an executable from the exact checkout or a trusted verification tool. A case script can compare several observations, but its visible result must state what it checked.

`{sha}` and `{caseDir}` work as whole arguments. `{caseDir}` is a fresh path for that case under the run evidence folder. For a case with ID `route`, evidence paths in `capture` and `shots` start with `route/`. The reviewer can open PNGs and text files only from that run. Keep raw captures there. Cases that need dependencies must prepare them explicitly without leaving user files in the checkout.

Only #632 has a default `use` brief. It runs the Row 1 kit when `scripts/agents/verify-night.mjs` exists at the selected commit. Use Node 24.22.1, Cargo, and a Playwright Chromium installation. The command installs the kit's Node dependencies outside the checkout and saves Cargo artifacts in `crew/verifier-target/`. This route does not verify the whole night or cover another issue.

## The verifier checkout

The command counts every registered worktree, including detached and hidden ones. It holds the common repository lock while it uses the verifier role. It does not change the branch or the directory of a builder.

The command saves the run evidence outside its temporary checkout. It removes only that checkout, without force, after checking for unexpected files, edits, and open processes. If it keeps a checkout, the report names the path and reason. Preserve unexpected files and identify the process owner before asking the lead to release the checkout. Never remove another pane's checkout to make room.
