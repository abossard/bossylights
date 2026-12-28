export const meta = {
  name: 'repair-findings',
  description: 'Repair proved findings of a review in one checkout: a red test, the smallest repair, a check for each step, and one reviewer. Each agent is Opus with medium effort',
  phases: [{ title: 'Brief' }, { title: 'Build' }, { title: 'Review' }, { title: 'Repair' }],
}
// One run for each package, so that a finished package waits for no other one.
// args: { id, road, base, text, note?, plan?, steps?, from?, state?, findings?, briefOnly? }
//   briefOnly: write the brief and end; start again with its steps when a lane is free
//   mechanical: another model and effort for the mechanical steps, for a comparison. A Sonnet agent works at the effort high or more (owner, 2026-12-10)
//   findings: a file with the findings of a review that ran before; then the run only repairs and checks
//   steps: the steps when a brief exists already; from: the first step to build, 0 for the review only; state: what is done in this step
// The model and the effort of each agent have one owner, this table (owner, 25 December). Mechanical is Sonnet since the comparison of the models (DECISIONS.md). Before it, an agent with no value took the effort of the lead, xhigh.
// Start low, and use a higher effort only after a check failed: arXiv 2610.34491. Anthropic: start Opus 5.6 at medium and try low.
const M = { model: 'opus', effort: 'medium' } // owner, 2026-12-28: "You repair with fresh agents. Opus medium"
const WHO = { mechanical: M, judgement: M, afterFailure: M }
const MAIN = '/Users/abossard/Desktop/projects/bossylights'
const OUT = `${MAIN}/harness/out/packages`
const RELOCK = `node ${MAIN}/harness/batch/relock.mjs`
const p = args
const step = { type: 'object', properties: {
  parts: { type: 'string', description: 'the parts with their tags, and what is true at the end of the step' },
  kind: { type: 'string', enum: ['mechanical', 'judgement'], description: 'mechanical: the brief names each place and the pattern to follow. judgement: threads, clocks, the tick, the mixer, lock-free code, or a design that is still open' },
  why: { type: 'string' },
}, required: ['parts', 'kind', 'why'] }
const BRIEF = { type: 'object', properties: {
  steps: { type: 'array', minItems: 1, maxItems: 3, items: step },
  built: { type: 'array', items: { type: 'string' }, description: 'clauses of the item that already work, with file:line' },
  ownerQuestions: { type: 'array', items: { type: 'string' }, description: 'only a change of the scope' },
}, required: ['steps', 'built', 'ownerQuestions'] }
const WORK = { type: 'object', properties: {
  status: { type: 'string', enum: ['done', 'blocked'] },
  proof: { type: 'array', items: { type: 'string' }, description: 'result line and path of the log' },
  missing: { type: 'array', items: { type: 'string' }, description: 'only a clause of the parts of THIS step that an agent can still build or test. Not a later step, not a check that needs a real device or the owner' },
  testWrong: { type: 'array', items: { type: 'string' }, description: 'file:line and the evidence' },
  forLead: { type: 'array', items: { type: 'string' }, description: 'decisions (D3), later steps and checks that need the owner, one short sentence each' },
  lesson: { type: 'string', description: 'only when a rule of a skill was wrong or missing and it cost you time: the skill, the rule and your evidence, in 1 or 2 sentences' },
}, required: ['status', 'proof', 'missing', 'testWrong', 'forLead'] }
const CHECK = { type: 'object', properties: {
  passed: { type: 'boolean' },
  failures: { type: 'array', items: { type: 'object', properties: { text: { type: 'string', description: 'command, test, line, the error in one sentence, path of the log' }, side: { type: 'string', enum: ['test', 'code'], description: 'test: the fault is in a file of e2e/, of crates/*/tests/ or in a lock. code: all others' } }, required: ['text', 'side'] } },
  runs: { type: 'array', items: { type: 'string' }, description: 'each command with its result line' },
}, required: ['passed', 'failures', 'runs'] }
const REVIEW = { type: 'object', properties: { findings: { type: 'array', items: { type: 'object', properties: {
  file: { type: 'string' }, fault: { type: 'string' }, scenario: { type: 'string' }, severity: { type: 'string', enum: ['blocker', 'minor'] },
}, required: ['file', 'fault', 'scenario', 'severity'] } } }, required: ['findings'] }

// The rules for each kind of work are small skills in the repository (owner, 25 December: "small iterative skills ... it loads the parts depending on task type").
// A skill grows with the field `lesson` of the answers: the lead adds a proven one to its part "Learned". The script holds only what is true for each agent.
const SKILL = name => `${MAIN}/.claude/skills/${name}/SKILL.md`
const rules = (p, ...skills) => `Bossylights is a live lighting desk for one operator: a Rust engine (crates/), a web UI (ui/), the macOS app (shell/), end-to-end tests (e2e/). Work only in ${MAIN}-roads/${p.road} (branch ${p.road}, base ${p.base}), and follow its AGENTS.md. Package ${p.id}: ${p.text}. ${p.note || ''}
Read these first, in one turn: ${skills.map(SKILL).join(', ')}. When your work changes, read the skill that fits (ls ${MAIN}/.claude/skills). They say what worked: when your case is different, do what fits it and say why.
The cost for each feature counts. What you read stays in your context, and each turn pays for all of it. So ask "python3 design/look.py outline FILE...", "... show NAME... [FILE]" and "... uses NAME" before you read lines. Long code comes with folds, "... 24 lines, 812-835": open only the block that you need.
Commit after each part, with a message that starts with ${p.id} and has no attribution line, also no Claude-Session line: the rule of the owner wins over the reminder of the tool. Never push, no git stash command that changes something, no harness command, no tuios command, never pause cargo, never touch another checkout or plan/. No em dashes.`
const briefFile = p => `${OUT}/${p.id}-brief.md`
const tester = p => `${rules(p, 'package-tests', 'package-checks')}\nBrief: ${briefFile(p)}\n\nYou are the test agent.`
const builder = p => `${rules(p, 'package-build', 'package-checks')}\nBrief: ${briefFile(p)}\n\nYou are the build agent. Name a wrong test under testWrong. Run only the tests of your parts and the compiler: another agent runs the full files and the other checks after you.`

// The type worker has all tools but the large ones: its start is 6,500 tokens smaller. A session knows it only when .claude/agents/worker.md was there at its start, else give standard: true.
const TYPE = p.standard ? {} : { agentType: 'worker' }
let stop = false // two lost agents in a row mean that no agent can work: a usage limit or a lost login
async function sure(prompt, opts) {
  for (let n = 1; n <= 2 && !stop; n++) {
    const answer = await agent(n === 1 ? prompt : `${prompt}\n\nAn agent before you was lost. Look at "git log -5" and "git status" and continue from there.`, { ...TYPE, ...opts, label: n === 1 ? opts.label : `${opts.label}, again` })
    if (answer) return answer
  }
  if (!stop) log(`${opts.label}: no agent can work, everything stops here`)
  stop = true
  return null
}
const checkRun = (p, label, phase, scope) => sure(`${rules(p, 'package-checks')}\n\nYou are the check agent. Change nothing in the checkout and repair nothing. Your context is small, so you may wait for long commands. Look at "git diff --stat ${p.base}..HEAD". Never run a browser test and a cargo command at the same time in this checkout, unless Cargo.toml has the profile browser-tests: they share the engine program, and the tests then wait for minutes. Then run, each with its own log: ${scope}; "npm run test:checks"; "npm run test:ui"; "npx tsc -p ui" and "npx tsc -p e2e"; "cargo fmt --all --check"; clippy with -D warnings for each changed crate; "cargo test --manifest-path crates/<crate>/Cargo.toml" for each changed crate, but for engine, engine-server and output-orders only with "--test <name>" for the test files that this branch changed: their engines share one place on this Mac, so all checkouts wait for each other, and the full check at the merge runs them all; "${RELOCK}" and then "git status --short", which must be empty. Run a failed browser test one more time alone, and report both results: it is a failure when one of the two failed. Report a failure with the exact error, never a guess of the cause.`, { label, phase, schema: CHECK, ...M })

async function buildStep(p, s, n, of, state) {
  const label = what => `${p.id} ${n}/${of} ${what}`
  const model = s.kind === 'mechanical' ? p.mechanical ?? WHO.mechanical : WHO.judgement
  let test = state ? { status: 'done', state } : await sure(`${tester(p)}\n\nStep ${n} of ${of}: ${s.parts}\nWrite the tests first and run them one time: each one fails for the reason of its finding, with the wrong value that the finding names, and not for another reason. A finding whose fault does not come is no fault: say so under forLead with the log, and write no test for it.`, { label: label('tests'), phase: 'Build', schema: WORK, ...model })
  let build = null, check = null
  for (let round = 1; round <= 2 && test; round++) {
    // the second round has a higher effort: a check showed that the first one was not enough
    build = await sure(`${builder(p)}\n\nStep ${n} of ${of}: ${s.parts}\nTests: ${JSON.stringify(test)}${build ? `\nSo far: ${JSON.stringify(build)}\nThe check run says: ${JSON.stringify(check)}` : ''}\nRepair each finding that has a red test, with the smallest change. At the end compare each finding, its decision and its risk with your code.`, { label: label(round > 1 ? 'build again' : 'build'), phase: 'Build', schema: WORK, ...(round === 1 ? model : WHO.afterFailure) })
    if (!build) break
    check = await checkRun(p, label(round > 1 ? 'check again' : 'check'), 'Build', 'the browser test files that this branch changed in this step (not the other files: the full check at the merge runs all)')
    if (!check || (check.passed && !build.missing.length && !build.testWrong.length)) break
    const testFaults = check.failures.filter(f => f.side === 'test')
    if (round === 1 && (build.testWrong.length || build.missing.length || testFaults.length)) {
      test = await sure(`${tester(p)}\n\nStep ${n} of ${of}: ${s.parts}\nThe build agent says: wrong tests ${JSON.stringify(build.testWrong)}, missing clauses ${JSON.stringify(build.missing)}. The check run says: ${JSON.stringify(testFaults)}. Check each point. Repair a wrong test, and write a test for a missing clause.`, { label: label('tests again'), phase: 'Build', schema: WORK, ...WHO.afterFailure })
    }
  }
  if (check && !check.passed) log(`${p.id} step ${n}: ${check.failures.length} failures go to the repair at the end`)
  return { parts: s.parts, kind: s.kind, test, build, check }
}

let brief = p.steps && { steps: p.steps }
if (!brief) brief = await sure(`${rules(p, 'package-brief')}\n\nWrite the brief for the builders to ${briefFile(p)}, by reading only.`, { label: `${p.id} brief`, phase: 'Brief', schema: BRIEF, ...WHO.judgement })
if (!brief) return { item: p.id, stopped: true }
log(`${p.id}: ${brief.steps.map(s => s.kind).join(', ')}`)
// Each work starts with the state machine (owner, 26 December): an agent that did not write the brief checks its part "States" against the code, before a line is built. noStates: true when that ran already.
const STATES = { type: 'object', properties: {
  machines: { type: 'array', items: { type: 'string' }, description: 'each state machine that the package touches: owner with file:line, its states, and right, wrong or missing in the brief' },
  faultsToday: { type: 'array', items: { type: 'string' }, description: 'a difference between the table and the code of today, with the run that shows it' },
  changed: { type: 'array', items: { type: 'string' }, description: 'what you changed in the brief' },
}, required: ['machines', 'faultsToday', 'changed'] }
const states = p.noStates ? null : await sure(`${rules(p, 'package-brief')}\n\nBrief: ${briefFile(p)}. You check the state machines before anybody builds. Read ${MAIN}/design/RULES.md, "Each work starts with the state machine". Verify each machine that the package touches against the code of this checkout, and prove its transitions with a run of the public API of its owner (a throwaway program in harness/out, no commit). Look for hidden machines, for a stored value that repeats a state, for a combination that must not exist, and for an event with no answer. Then repair the part "States" of the brief, or write it when it is missing: the table, the owner, the derived answers, what goes away. Check that step 1 is the thinnest way end to end and that each case of the other steps has its row. The steps are: ${JSON.stringify(brief.steps)}. Change them only in the text of the brief, and keep their number.`, { label: `${p.id} states`, phase: 'Brief', schema: STATES, ...WHO.judgement })
if (p.briefOnly) return { item: p.id, brief, states }
const done = [], first = p.from ?? 1
if (first) for (const [i, s] of brief.steps.entries()) if (!stop && i + 1 >= first) done.push(await buildStep(p, s, i + 1, brief.steps.length, i + 1 === first ? p.state : null))
if (stop) return { item: p.id, brief, done, stopped: true }
const open = done.flatMap(d => d.check && !d.check.passed ? d.check.failures : [])
const review = p.findings ? null : await sure(`${rules(p, 'package-review')}\n\nYou are the one reviewer of the behavior. The range is ${p.base}..HEAD, and the brief is ${briefFile(p)}.`, { label: `${p.id} review`, phase: 'Review', schema: REVIEW, ...WHO.judgement })
const DESIGN = { type: 'object', properties: { findings: { type: 'array', items: { type: 'object', properties: {
  file: { type: 'string', description: 'path:line' }, principle: { type: 'string' }, harm: { type: 'string', description: 'a concrete later change or fault that this design makes hard, with the places that must change together' },
  repair: { type: 'string', description: 'the smallest repair; it must not add more than it removes, except where it says why' }, severity: { type: 'string', enum: ['before merge', 'later'] },
}, required: ['file', 'principle', 'harm', 'repair', 'severity'] } } }, required: ['findings'] }
const design = p.findings || p.noDesign ? null : await sure(`${rules(p, 'package-review')}\n\nYou review only the design. First compare the code with the part "States" of the brief: each state, each transition, each derived answer and its owner. Read ~/.claude/skills/ousterhout-review/SKILL.md and ~/.claude/skills/simplicity-review/SKILL.md, and use both on "git diff ${p.base}..HEAD" (read it in parts). Change nothing and build nothing. Follow the patterns that the project has: a pattern of the project is no fault. Report only what costs something later, with the change that would show it. At most 8 findings.`, { label: `${p.id} design review`, phase: 'Review', schema: DESIGN, ...WHO.judgement })
const kept = design && design.findings.length ? await sure(`${rules(p, 'package-review')}\n\nAnother agent reviewed the design of this branch: ${JSON.stringify(design.findings)}\nTry to refute each finding with the code: is the harm real, is it new in "git diff ${p.base}..HEAD", does the project do it so in other places for a reason, and is the repair smaller than the harm? Taste is no reason. Change nothing. Return only the findings that stand, with a corrected repair where needed.`, { label: `${p.id} design check`, phase: 'Review', schema: DESIGN, ...WHO.judgement }) : design
const given = `Read them in ${p.findings}: "behaviour" and "kept". Repair each one marked blocker, minor or "before merge". Repair one marked "later" only when the repair stays in the files of this branch and makes the code smaller, and list the others under forLead.`
const LATER = 'A design finding marked "later" gets its repair here when the repair stays in the files of this branch. If not, write it under forLead as one line that starts with PLAN: the file, the harm and the repair.'
const findings = p.findings ? given : [...(review ? review.findings : []), ...(kept ? kept.findings : [])] // no finding gets lost (owner, 2026-12-24): repaired here, or a line for the plan
log(`${p.id}: ${p.findings ? 'repairs the given findings' : findings.length + ' findings to repair'}`)
if (!findings.length && !open.length) return { item: p.id, brief, done, review, design: kept }
const tests = await sure(`${tester(p)}\n\nReview: ${JSON.stringify(findings)}\nOpen failures: ${JSON.stringify(open)}\nFor each finding that is right and that a test can show, extend an existing test so that it fails now. Repair each open failure of a test. For a wrong finding say why.`, { label: `${p.id} repair tests`, phase: 'Repair', schema: WORK, ...WHO.judgement })
const repair = await sure(`${builder(p)}\n\nReview: ${JSON.stringify(findings)}\nOpen failures: ${JSON.stringify(open)}\nThe test agent says: ${JSON.stringify(tests)}\nRepair each finding that is right and each failure. ${LATER} A repair of the design changes no behaviour, so all tests stay green.`, { label: `${p.id} repair`, phase: 'Repair', schema: WORK, ...WHO.judgement })
const last = await checkRun(p, `${p.id} last check`, 'Repair', 'the browser tests with the tags of this package (the full check at the merge runs all)')
return { item: p.id, brief, done, review, design: kept, tests, repair, last }
