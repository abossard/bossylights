export const meta = {
  name: 'verify-live',
  description: 'Agents read the code and prove behaviour on their own running engine; a skeptic reruns each finding',
  whenToUse: 'Before a push of a feature, after npm test passes. docs/testing.md, "Oracles, mutants and agents". Needs target/release/bossylights-engine (cargo build --release -p engine-server) and the UI on 127.0.0.1:5174 (npm run ui).',
  phases: [
    { title: 'Verify', detail: 'one verifier per area, own release engine' },
    { title: 'Refute', detail: 'one skeptic per finding reruns the script' },
  ],
}

// args: { feature: what is under test and where its design is, areas: [{ key, port, focus }], fixed?: what this change already fixed, model?: 'sonnet' | ... }
const ROOT = args?.root ?? '/Users/abossard/Desktop/projects/bossylights'
const FEATURE = args?.feature ?? 'the change on this branch'
const FIXED = args?.fixed ?? 'nothing listed'
const MODEL = args?.model

const COMMON = (area, port) => `You verify ${FEATURE} END TO END: read the code to find where it can break, then PROVE every result on a running system. Requirements: docs/design/axiomatic/fr.json, docs/design/axiomatic/principles.md. Wire types: ui/src/engine-api.ts. Client helpers: contract/engines.mjs (browser(), lab(), client(), socketPort from ui/src/socket-port.ts), e2e/api.ts, contract/slice.mjs.

Your running system (start and stop it yourself):
1. Wait until ${ROOT}/target/release/bossylights-engine exists (poll every 10 s, give up after 15 min). It is a release build: it does not wait for the engine slot.
2. Start YOUR engine: \`cd ${ROOT} && (target/release/bossylights-engine --listen 127.0.0.1:${port} --universes 5 --fixtures crates/rig/tests/definitions > target/verify/${area}/engine.log 2>&1 & echo $! > target/verify/${area}/engine.pid)\`, then poll http://127.0.0.1:${port}/health. API: ws://127.0.0.1:${port}/api. Nobody else uses this engine.
3. The UI runs at http://127.0.0.1:5174 (shared; do not stop it). Point it at your engine: http://127.0.0.1:5174/?engine=ws://127.0.0.1:${port}/api. In-browser engine: ?engine=browser. Playwright from Node: import { chromium } from "@playwright/test".
4. In-browser engine and Lab from Node: browser(5) and lab() from ${ROOT}/contract/engines.mjs, a fresh engine each call. Do NOT call rust() from engines.mjs: it starts a test build that waits for the machine's engine slot forever.
5. The wire: SetOutput with kind {"Ddp":{"address":"127.0.0.1:<udp port>","color":"Rgb"}}; read packets with node:dgram (10 header bytes, byte 0 bit 0 = push, bytes 4-7 = channel offset).
6. At the end, stop your engine: kill $(cat target/verify/${area}/engine.pid).

Rules:
- Write files ONLY under ${ROOT}/target/verify/${area}/. Scripts are NN-what.mjs, run with node from that folder (it resolves the repo node_modules). Never edit repository files, never run git commands that change state, never run cargo or npm, never stop other processes.
- Do not start another debug engine (target/debug/...): the machine's engine slot is taken.
- No timing assertions: waits are hang guards only (poll, give up after 10 s).
- A finding counts ONLY with a script that exits 1 and prints expected vs actual, and the requirement or principle it breaks. A check that holds gets a script that exits 0. When a check holds, try a harder case.
- This change already fixed: ${FIXED}. Report a regression there, but do not report the old bugs.
Return JSON per the schema. Keep titles short.`

const AREAS = args?.areas ?? []
if (!AREAS.length) throw new Error('args.areas is empty: give [{ key, port, focus }]')

const RESULT = {
  type: 'object',
  properties: {
    findings: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          script: { type: 'string' },
          title: { type: 'string' },
          requirement: { type: 'string' },
          expected: { type: 'string' },
          actual: { type: 'string' },
          severity: { type: 'string', enum: ['important', 'minor'] },
          code: { type: 'string' },
        },
        required: ['script', 'title', 'requirement', 'expected', 'actual', 'severity'],
      },
    },
    passed: { type: 'array', items: { type: 'object', properties: { script: { type: 'string' }, what: { type: 'string' } }, required: ['script', 'what'] } },
    not_verified: { type: 'array', items: { type: 'string' } },
  },
  required: ['findings', 'passed', 'not_verified'],
}

const VERDICT = {
  type: 'object',
  properties: {
    confirmed: { type: 'boolean' },
    rerun_exit: { type: 'integer' },
    reason: { type: 'string' },
  },
  required: ['confirmed', 'reason'],
}

const results = await pipeline(
  AREAS,
  (a) => agent(`${COMMON(a.key, a.port)}\n\nYour area: ${a.focus}`, { label: `verify:${a.key}`, phase: 'Verify', ...(MODEL ? { model: MODEL } : {}), agentType: 'general-purpose', schema: RESULT }),
  (r, a) => parallel((r?.findings ?? []).map((f, i) => () =>
    agent(`A verifier claims a defect in the running BossyLights system and gives a script as proof. Try to REFUTE it.
1. Read the script ${f.script}. Is the expected value right per the requirement (${f.requirement})? Read the design of ${FEATURE}, docs/design/axiomatic/fr.json and principles.md. Is the script itself wrong (stale frame, race, wrong channel, wrong rounding, timing assumption, shared state)?
2. Run it again: if it needs an engine, start the release engine on port ${a.port + 10} the same way: \`cd ${ROOT} && (target/release/bossylights-engine --listen 127.0.0.1:${a.port + 10} --universes 5 --fixtures crates/rig/tests/definitions > /dev/null 2>&1 & echo $! > target/verify/${a.key}/refute-${i}.pid)\`, change only the port in a COPY of the script (target/verify/${a.key}/refute-${i}.mjs), run it twice, then kill the engine. Never edit repository files, never stop other processes, no cargo or npm.
3. Confirmed = the script fails for the stated reason in both runs and the expected value follows from the requirements. Otherwise confirmed=false with the reason.

Claim: ${f.title}
Expected: ${f.expected}
Actual: ${f.actual}`,
      { label: `refute:${a.key}:${i}`, phase: 'Refute', ...(MODEL ? { model: MODEL } : {}), agentType: 'general-purpose', schema: VERDICT })
      .then((v) => ({ area: a.key, ...f, verdict: v })))).then((findings) => ({ area: a.key, findings, passed: r?.passed ?? [], not_verified: r?.not_verified ?? [] })),
)

const done = results.filter(Boolean)
const all = done.flatMap((r) => r.findings.filter(Boolean))
log(`${all.length} findings, ${all.filter((f) => f.verdict?.confirmed).length} confirmed by rerun; ${done.reduce((n, r) => n + r.passed.length, 0)} checks hold`)
return {
  confirmed: all.filter((f) => f.verdict?.confirmed),
  refuted: all.filter((f) => !f.verdict?.confirmed).map((f) => ({ area: f.area, title: f.title, why: f.verdict?.reason })),
  passed: done.map((r) => ({ area: r.area, count: r.passed.length, checks: r.passed.map((p) => p.what) })),
  not_verified: done.flatMap((r) => r.not_verified.map((n) => `${r.area}: ${n}`)),
}
