export const meta = {
  name: 'kill-mutants',
  description: 'Kill each surviving mutant of npm run mutants:diff with a test, or record it as equivalent with its reason',
  whenToUse: 'After npm run mutants:diff reports survivors (target/mutants-local/survivors.json), before a push. docs/testing.md, "Oracles, mutants and agents".',
  phases: [
    { title: 'Read', detail: 'read the survivors' },
    { title: 'Kill', detail: 'one agent for each package writes the killing tests' },
    { title: 'Record', detail: 'one agent writes the equivalent mutants into .cargo/mutants.toml' },
  ],
}

// args: { survivors?: path to survivors.json } (default target/mutants-local/survivors.json)
const SURVIVORS = args?.survivors ?? 'target/mutants-local/survivors.json'

const LIST = {
  type: 'object',
  properties: {
    survivors: {
      type: 'array',
      items: {
        type: 'object',
        properties: { package: { type: 'string' }, file: { type: 'string' }, line: { type: 'integer' }, name: { type: 'string' } },
        required: ['package', 'file', 'line', 'name'],
      },
    },
  },
  required: ['survivors'],
}

const KILLED = {
  type: 'object',
  properties: {
    killed: { type: 'array', items: { type: 'object', properties: { name: { type: 'string' }, test: { type: 'string' } }, required: ['name', 'test'] } },
    equivalent: { type: 'array', items: { type: 'object', properties: { name: { type: 'string' }, pattern: { type: 'string' }, reason: { type: 'string' } }, required: ['name', 'pattern', 'reason'] } },
    open: { type: 'array', items: { type: 'object', properties: { name: { type: 'string' }, why: { type: 'string' } }, required: ['name', 'why'] } },
  },
  required: ['killed', 'equivalent', 'open'],
}

phase('Read')
const read = await agent(`Read ${SURVIVORS} (written by npm run mutants:diff) and return its "survivors" list as it is. If the file does not exist, return an empty list.`, { label: 'read', phase: 'Read', schema: LIST, effort: 'low' })
const survivors = read?.survivors ?? []
if (!survivors.length) {
  log('No survivors: nothing to kill.')
  return { killed: [], equivalent: [], open: [] }
}
const packages = [...new Set(survivors.map((s) => s.package))]
log(`${survivors.length} survivors in ${packages.length} packages: ${packages.join(', ')}`)

phase('Kill')
const results = await parallel(packages.map((name) => () => agent(`Kill the surviving mutants of the package ${name}. A surviving mutant is a change to the code that no test notices. Read docs/testing.md ("Which test proves what", "Oracles, mutants and agents") and docs/coding.md rule 8 first.

The survivors:
${survivors.filter((s) => s.package === name).map((s) => `- ${s.file}:${s.line} ${s.name}`).join('\n')}

For each survivor:
1. See the mutant: \`cargo mutants --package ${name} --list --diff --file <file> --re '<a regex that matches only its name>'\`.
2. Decide. Killable: some input gives a different answer with the mutant. Equivalent: no input can tell the mutant from the code. Explain why in one sentence.
3. Killable: write the test that tells them apart. Use the highest layer that is still exact (docs/testing.md): the crate's public API, the engine's wire requests, or the slice model of contract/slice.mjs, and a unit table only for a calculation. Add a row to an existing table test where one fits (tests are tables). Do not change the code under test.
4. Prove it: \`cargo mutants --package ${name} --file <file> --re '<the regex>'\` (WITHOUT --in-place: it must run on a copy) must report the mutant as caught, and \`cargo test -p ${name}\` must pass.
5. Equivalent: cargo-mutants 27.1.0 does not apply exclude_re to a "delete field ... from struct ... expression" mutant: return it under "open" with the reason. For other kinds, do NOT edit .cargo/mutants.toml (one agent writes it later). Return the cargo mutants exclude_re pattern (as the existing entries in .cargo/mutants.toml: path, line or \\d+, the mutation text, the function) and the reason.

The package "ui" is different: its mutants are StrykerJS mutants of the pure UI layers (see target/mutants-local/ui/mutation.json). Kill one with a row in a ui/src/*.test.mjs table, and prove it with \`npx stryker run --mutate <file>:<line>-<line>\` (the mutant is Killed) and \`node --test ui/src/*.test.mjs\`. For an equivalent one, return as the pattern the line \`// Stryker disable next-line <MutatorName>: <reason>\` and the file:line it goes above.

Edit only test files of the package ${name}, and its #[cfg(test)] modules (for ui: the ui/src/*.test.mjs files). Other agents work on other packages at the same time. Write comments in ASD-STE100. Return what you killed (with the test name), what is equivalent, and what stays open with why.`, { label: `kill:${name}`, phase: 'Kill', schema: KILLED })))

const done = results.filter(Boolean)
const equivalent = done.flatMap((r) => r.equivalent)
phase('Record')
if (equivalent.length) {
  await agent(`Record these equivalent mutants. A Rust one goes into exclude_re in .cargo/mutants.toml: keep the file's form, a comment line in ASD-STE100 with the reason above each pattern, grouped with the entries of the same file. A UI one (its pattern starts with "// Stryker disable next-line") goes as that comment line above the line it names. Do not change other entries or any code.\n\n${equivalent.map((e) => `- ${e.pattern}\n  reason: ${e.reason}`).join('\n')}`, { label: 'record', phase: 'Record', effort: 'low' })
}
const result = { killed: done.flatMap((r) => r.killed), equivalent, open: done.flatMap((r) => r.open) }
log(`killed ${result.killed.length}, equivalent ${result.equivalent.length}, open ${result.open.length}. Run npm run mutants:diff again to confirm.`)
return result
