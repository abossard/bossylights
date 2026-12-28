export const meta = {
  name: 'merge-packages',
  description: 'Merge reviewed packages into the merge checkout, look for faults that come only from the combination, and run the full check until it passes',
  phases: [{ title: 'Merge' }, { title: 'Check' }, { title: 'Repair' }],
}
// args: { road, name, branches: [{ id, branch, base, note? }], note?, noCheck? }
// The effort: medium for the merge, high for a repair after a failed check, as in build-package.js (owner, 25 December)
const OPUS = { judgement: { model: 'opus', effort: 'medium' }, afterFailure: { model: 'opus', effort: 'high' } }
const MAIN = '/Users/abossard/Desktop/projects/bossylights'
const W = `${MAIN}/harness/batch`, R = `${MAIN}-roads/${args.road}`, O = `${MAIN}/harness/out/packages/merge/${args.name}`
const SKILL = n => `${MAIN}/.claude/skills/${n}/SKILL.md`
// How to work is in the skills. Here is only what is true for each agent of a merge run.
const rules = `Bossylights is a live lighting desk for one operator: a Rust engine (crates/), a web UI (ui/), the macOS app (shell/), end-to-end tests (e2e/). Work only in ${R} (the merge checkout), and follow its AGENTS.md and design/RULES.md. Use "export CARGO_TARGET_DIR=${R}/target". Logs go to ${O}/. The scripts of the merge are in ${W}/.
Read these first, in one turn: ${['package-merge', 'package-checks'].map(SKILL).join(', ')}.
What you read stays in your context, and each turn pays for all of it. So ask "python3 design/look.py outline FILE...", "... show NAME... [FILE]" and "... uses NAME" before you read lines. Long code comes with folds, "... 24 lines, 812-835": open only the block that you need.
Never push, no git stash, no harness command, no tuios command, no unsafe code, never touch another checkout or plan/. Start no find, grep or ls above your own checkout (the folder harness/out of the main checkout is allowed), and never touch ~/Desktop/cxe. A commit changes tests or product code, never both (a merge commit may), and has no attribution line, also no Claude-Session line: the rule of the owner wins over the reminder of the tool. No em dashes.`
const TYPE = args.standard ? {} : { agentType: 'worker' }
const MERGED = { type: 'object', properties: {
  status: { type: 'string', enum: ['done', 'blocked'] },
  conflicts: { type: 'array', items: { type: 'string' }, description: 'each conflict with more than imports, and how you solved it' },
  combinations: { type: 'array', items: { type: 'string' }, description: 'each fault or rule that comes only from the combination, what you did, and its test' },
  proof: { type: 'array', items: { type: 'string' } },
  forLead: { type: 'array', items: { type: 'string' } },
}, required: ['status', 'conflicts', 'combinations', 'proof', 'forLead'] }
const CHECK = { type: 'object', properties: {
  passed: { type: 'boolean' },
  failures: { type: 'array', items: { type: 'object', properties: { text: { type: 'string', description: 'command, test, line, the exact error, the last step and its time, path of the log' }, again: { type: 'string', enum: ['failed again alone', 'passed alone', 'not run again'] } }, required: ['text', 'again'] } },
  minutes: { type: 'array', items: { type: 'string' }, description: 'each part with its minutes' },
  longestStops: { type: 'array', items: { type: 'string' } },
}, required: ['passed', 'failures', 'minutes', 'longestStops'] }

phase('Merge')
const merged = []
for (const b of args.branches) {
  const done = await agent(`${rules}

Merge the package ${b.id}: BRANCH is ${b.branch} and BASE is ${b.base}. Do the part "Join" of the skill package-merge, in its order. Commit with "git commit -m 'Merge ${b.branch}: ${b.id}'".
${args.note || ''}${b.note ? `\n${b.note}` : ''}`, { label: `merge ${b.id}`, phase: 'Merge', schema: MERGED, ...TYPE, ...OPUS.judgement })
  merged.push({ id: b.id, done })
  if (!done || done.status !== 'done') return { merged, stopped: true }
}
const full = (n) => agent(`${rules}

You are the check agent. Change nothing. Your context is small, so you may wait for a long command: run it in the background and wait for its end. Run "${W}/finish-merge.sh ${args.name}-${n} > ${O}-${n}.log 2>&1" one time in ${R}. It sets the API version, writes the locks, commits, and runs the full check: checks, UI, clippy, browser tests, Rust tests and the release app, one after the other. It takes the queue by itself. The results are in ${MAIN}/harness/out/packages/merge/${args.name}-${n}/full/result.json, with one log for each part beside it. A test in crates/engine-server/tests/audio_hash.rs needs the songs in .music of the checkout.
Then run each failed browser test one more time alone, one after the other, and report both results. Report the exact error and never a guess. Report the longest stops from result.json too.`, { label: `full check ${n}`, phase: 'Check', schema: CHECK, ...TYPE, model: 'sonnet', effort: 'high' })
if (args.noCheck) return { merged }
let check = await full(1)
for (let n = 2; n <= 3 && check && !check.passed; n++) {
  const repair = await agent(`${rules}

The full check of the merged packages failed: ${JSON.stringify(check.failures)}
Find the cause of each failure, with the part "Repair after a full check" of the skill package-merge. Run the failed tests again, and commit.`, { label: `repair ${n - 1}`, phase: 'Repair', schema: MERGED, ...TYPE, ...OPUS.afterFailure })
  merged.push({ id: `repair ${n - 1}`, done: repair })
  if (!repair || repair.status !== 'done') break
  check = await full(n)
}
return { merged, check }
