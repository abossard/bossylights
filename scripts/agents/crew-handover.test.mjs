import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';

const cli = fileURLToPath(new URL('./crew-handover', import.meta.url));
const labels = ['State', 'Done', 'Next', 'Decisions', 'Read so you need not', 'Pitfalls', 'Not checked'];
const note = (format, sections = labels) => sections.map((label, i) => format(label, i)).join('');
const heading = (label) => `## ${label}\n\nSome content.\n\n`;
const complete = note(heading);
const latest = '# Planner hand-over\n\n## Start here: current\n\nThe current note.\n\n';
const old = '## Older: prior session\n\nKeep each byte.\n';
const states = [{ number: 614, state: 'OPEN' }, { number: 612, state: 'CLOSED' }, { number: 650, state: 'MERGED' }];
const sha = (bytes) => createHash('sha256').update(bytes).digest('hex');

function sandbox(t) {
  const root = mkdtempSync(join(tmpdir(), 'crew-handover-test-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const handover = join(root, 'handover.md');
  writeFileSync(handover, complete);
  return {
    root, handover,
    run: (args = [], env = {}) => spawnSync(cli, ['worker-fixture', '--handover', handover, ...args], {
      cwd: root, env: { ...process.env, ...env }, encoding: 'utf8',
    }),
  };
}

function accepted(result) {
  assert.equal(result.status, 0, result.stderr || String(result.error));
  assert.match(result.stdout, /valid hand-over/i);
}

function refused(result, expected) {
  assert.equal(result.status, 1, result.stderr || String(result.error));
  assert.match(result.stderr, expected);
  assert.equal(result.stdout, '');
}

for (const [name, body] of [
  ['headings', complete],
  ['numbered headings', note((label, i) => heading(`${i + 1}. ${label}`))],
  ['bold labels', note((label) => `**${label}**\n\nEvidence.\n\n`)],
  ['two-column data rows and aliases', '| Hand-over | Result |\n|---|---|\n' +
    note((label) => `| ${label === 'Pitfalls' ? 'Pitfall' : label === 'Read so you need not' ? 'Read' : label} | Keep \\| exact. |\n`)],
]) {
  test(`V1 accepts ${name}`, (t) => {
    const box = sandbox(t);
    writeFileSync(box.handover, body);
    accepted(box.run());
    assert.deepEqual(readdirSync(box.root), ['handover.md']);
  });
}

for (const label of labels) {
  test(`V2 refuses a hand-over without ${label}`, (t) => {
    const box = sandbox(t);
    writeFileSync(box.handover, note(heading, labels.filter((x) => x !== label)));
    refused(box.run(), new RegExp(`Missing sections: ${label}\\.`));
  });
}

for (const [name, body, expected] of [
  ['blank', complete.replace(heading('Pitfalls'), '## Pitfalls\n\n'), /Empty sections: Pitfalls\./],
  ['repeated', complete + '**Pitfall**\n\nA second value.\n', /Repeated sections: Pitfalls\./],
  ['fenced', complete.replace(heading('Pitfalls'), '```md\n## Pitfalls\n\nSome text.\n```\n'), /Missing sections: Pitfalls\./],
  ['a table header', complete.replace(heading('Pitfalls'), '| Pitfall | Result |\n|---|---|\n| Other | Text |\n'), /Missing sections: Pitfalls\./],
  ['a mention in prose', complete.replace(heading('Pitfalls'), 'Pitfalls are described elsewhere.\n'), /Missing sections: Pitfalls\./],
]) {
  test(`V2 refuses ${name}`, (t) => {
    const box = sandbox(t);
    writeFileSync(box.handover, body);
    refused(box.run(), expected);
  });
}

if (process.env.CREW_HANDOVER_GOOD) {
  test('V1 accepts the original #612 hand-over table', (t) => {
    const box = sandbox(t);
    cpSync(process.env.CREW_HANDOVER_GOOD, box.handover);
    accepted(box.run());
  });
}

if (process.env.CREW_HANDOVER_PLANTS) {
  for (const [id, missing] of [
    ['7378735441', ['Done', 'Decisions', 'Read so you need not', 'Pitfalls']],
    ['7378730747', ['Done', 'Decisions', 'Pitfalls', 'Not checked']],
    ['7398074962', ['State', 'Done']],
    ['7399942787', labels],
  ]) {
    test(`V2 original ${id} names its missing sections`, (t) => {
      const box = sandbox(t);
      cpSync(join(process.env.CREW_HANDOVER_PLANTS, `${id}-original.md`), box.handover);
      refused(box.run(), new RegExp(`Missing sections: ${missing.join(', ')}\\.`));
    });
  }
}

for (const size of [14_999, 15_000, 15_001]) {
  test(`V1/V3 counts ${size} UTF-8 bytes`, (t) => {
    const box = sandbox(t);
    const extra = size - Buffer.byteLength(complete);
    const body = complete + 'é'.repeat(Math.floor(extra / 2)) + 'a'.repeat(extra % 2);
    assert.equal(Buffer.byteLength(body), size);
    writeFileSync(box.handover, body);
    if (size < 15_000) accepted(box.run());
    else refused(box.run(), /under 15000 bytes/i);
  });
}

test('V3 refuses invalid UTF-8 or an unreadable input', (t) => {
  const box = sandbox(t);
  writeFileSync(box.handover, Buffer.concat([Buffer.from(complete), Buffer.from([0xc3, 0x28])]));
  refused(box.run(), /UTF-8/);
  rmSync(box.handover);
  refused(box.run(), /cannot read.*hand-over/i);
});

function proposal(box, { hand = latest + old, lanes = '# Lanes\n', prior = {}, ticketStates = states } = {}) {
  const source = join(box.root, 'planning');
  const output = join(box.root, 'output');
  const statesPath = join(box.root, 'states.json');
  mkdirSync(join(source, 'archive'), { recursive: true });
  writeFileSync(join(source, 'HANDOVER.md'), hand);
  writeFileSync(join(source, 'lanes.md'), lanes);
  for (const [name, bytes] of Object.entries(prior)) writeFileSync(join(source, 'archive', name), bytes);
  writeFileSync(statesPath, JSON.stringify(ticketStates));
  const args = ['--compact', source, '--ticket-states', statesPath, '--output', output];
  return { source, output, path: join(output, 'proposal'), statesPath, args };
}

function read(dir, file) { return readFileSync(join(dir, file), 'utf8'); }
function manifest(dir) { return JSON.parse(read(dir, 'source-hashes.json')); }

const table = '| Ticket | Work |\n|---|---|\n';
const fenced = '```mermaid\nflowchart LR\nA["open #614"] --> B["closed #612"]\n```\n\n';
const closedGraph = '```mermaid\nflowchart LR\nA["closed #612"] --> B["merged #650"]\n```\n\n';
const noTickets = '# Lanes\n\nKeep the rule.\n\n';
const keepRows = '| #614 | Open |\n| #612 and #614 | Mixed |\n| #8090 | Unknown |\n';
const closedRow = '| #612 | Closed by #650 |\n';
const originalLanes = noTickets + 'The old issue #612 merged in #650.\n\n' + table + closedRow + keepRows + '\n' +
  table + closedRow + '\n' + fenced + closedGraph;

test('A1 compacts a proposal without changing snapshots, and retains archived bytes across a no-op', (t) => {
  const box = sandbox(t);
  const current = latest + '```md\n## Earlier: not a real boundary\n```\n\n';
  const p = proposal(box, { hand: current + old, lanes: originalLanes });
  accepted(box.run(p.args));
  assert.equal(read(p.path, 'HANDOVER.md'), current);
  assert.equal(read(p.path, 'archive/HANDOVER.md'), old);
  assert.equal(read(p.path, 'lanes.md').replace(/\n{3,}/g, '\n\n').trim(),
    (noTickets + table + keepRows + '\n' + fenced).trim());
  const archiveBefore = read(p.path, 'archive/lanes.md');
  assert.ok(archiveBefore.endsWith(originalLanes));
  assert.ok(archiveBefore.includes(sha(originalLanes)));
  assert.equal(read(p.source, 'HANDOVER.md'), current + old);
  assert.equal(read(p.source, 'lanes.md'), originalLanes);
  assert.deepEqual(readdirSync(join(p.source, 'archive')), []);
  assert.deepEqual(manifest(p.path).sources, {
    'HANDOVER.md': sha(current + old), 'lanes.md': sha(originalLanes),
    'archive/HANDOVER.md': null, 'archive/lanes.md': null,
  });

  const next = sandbox(t);
  const installed = proposal(next, {
    hand: current + '## Earlier: newer archived session\n\nMore history.\n',
    lanes: read(p.path, 'lanes.md'),
    prior: { 'HANDOVER.md': old, 'lanes.md': archiveBefore },
  });
  accepted(next.run(installed.args));
  assert.ok(read(installed.path, 'archive/HANDOVER.md').startsWith(old));
  assert.ok(read(installed.path, 'archive/HANDOVER.md').endsWith('More history.\n'));
  assert.equal(sha(read(installed.path, 'archive/lanes.md')), sha(archiveBefore));
  const second = manifest(installed.path);
  assert.equal(second.sources['archive/lanes.md'], sha(archiveBefore));
  assert.deepEqual([...second.files].sort(), ['HANDOVER.md', 'archive/HANDOVER.md', 'archive/lanes.md', 'lanes.md']);
});

const issueLink = (number) => `[issue work](https://github.com/abossard/bossylights/issues/${number})`;
const pullLink = (number) => `[pull request](https://github.com/abossard/bossylights/pull/${number})`;
for (const [name, block, keep, ticketStates] of [
  ['an open issue link mixed with a closed number', `#612 is closed. Continue the ${issueLink(614)}.`, true, states],
  ['an open PR link mixed with a closed number', `#612 is closed. Continue the ${pullLink(651)}.`, true,
    [...states, { number: 651, state: 'OPEN' }]],
  ['an unknown issue link mixed with a closed number', `Review #612 with the ${issueLink(8090)}.`, true, states],
  ['a closed issue and a merged PR link', `The ${issueLink(612)} is in the ${pullLink(650)}.`, false, states],
  ['a closed Mermaid edge label with pipes', '```mermaid\nflowchart LR\nA["#612"] -->|after| B["#650"]\n```', false, states],
]) {
  test(`A1 handles ${name}`, (t) => {
    const box = sandbox(t);
    const lanes = noTickets + block + '\n';
    const p = proposal(box, { lanes, ticketStates });
    accepted(box.run(p.args));
    assert.equal(read(p.path, 'lanes.md'), keep ? lanes : noTickets);
    if (keep) assert.ok(!existsSync(join(p.path, 'archive/lanes.md')));
    else assert.ok(read(p.path, 'archive/lanes.md').endsWith(lanes));
  });
}

test('A1 publishes no empty archive for an unchanged input without prior history', (t) => {
  const box = sandbox(t);
  const p = proposal(box, { hand: latest, lanes: noTickets });
  accepted(box.run(p.args));
  assert.equal(read(p.path, 'HANDOVER.md'), latest);
  assert.equal(read(p.path, 'lanes.md'), noTickets);
  assert.deepEqual([...manifest(p.path).files].sort(), ['HANDOVER.md', 'lanes.md']);
  assert.ok(!existsSync(join(p.path, 'archive')));
});

for (const [name, input, expected] of [
  ['oversized current note', { hand: latest + 'a'.repeat(15_000) + '\n' + old }, /current.*under 15000 bytes/i],
  ['missing start marker', { hand: old }, /one.*Start here/i],
  ['second start marker', { hand: latest + '\n## Start here: another\n' }, /one.*Start here/i],
  ['unclosed fence', { hand: latest + '```\n' + old }, /unclosed.*fence/i],
  ['unknown ticket state', { ticketStates: [{ number: 614, state: 'UNKNOWN' }] }, /invalid ticket state/i],
  ['duplicate ticket state', { ticketStates: [...states, states[0]] }, /duplicate ticket number/i],
]) {
  test(`A2 refuses ${name}`, (t) => {
    const box = sandbox(t);
    const p = proposal(box, input);
    refused(box.run(p.args), expected);
    assert.ok(!existsSync(p.path));
  });
}

test('A2 refuses a missing source', (t) => {
  const box = sandbox(t);
  const p = proposal(box);
  rmSync(join(p.source, 'lanes.md'));
  refused(box.run(p.args), /cannot read.*lanes\.md/i);
  assert.ok(!existsSync(p.path));
});

test('A3 refuses an existing destination and a destination inside the source', (t) => {
  const box = sandbox(t);
  const p = proposal(box);
  mkdirSync(p.output);
  writeFileSync(join(p.output, 'existing.txt'), 'Do not change.');
  refused(box.run(p.args), /output.*already exists/i);
  assert.deepEqual(readdirSync(p.output), ['existing.txt']);
  assert.equal(read(p.output, 'existing.txt'), 'Do not change.');
  const nested = join(p.source, 'output');
  refused(box.run(p.args.slice(0, -1).concat(nested)), /output.*outside/i);
  assert.ok(!existsSync(nested));
});

for (const kind of ['staging write failure', 'concurrent source edit']) {
  test(`A3 publishes no proposal after a ${kind}`, (t) => {
    const box = sandbox(t);
    const p = proposal(box);
    const hook = join(box.root, 'before-publish.mjs');
    const effect = kind === 'staging write failure'
      ? `throw Object.assign(new Error('planted staging failure'), { code: 'EIO' });`
      : `write(${JSON.stringify(join(p.source, 'lanes.md'))}, '# Concurrent note\\n');`;
    writeFileSync(hook, `import fs from 'node:fs';
      import { syncBuiltinESMExports } from 'node:module';
      const write = fs.writeFileSync;
      fs.writeFileSync = (file, ...args) => {
        if (String(file).endsWith('/source-hashes.json')) { ${effect} }
        return write(file, ...args);
      };
      syncBuiltinESMExports();\n`);
    const result = box.run(p.args, { NODE_OPTIONS: `--import=${pathToFileURL(hook).href}` });
    refused(result, kind === 'staging write failure' ? /planted staging failure/ : /source.*changed/i);
    assert.ok(!existsSync(p.path));
    assert.equal(read(p.source, 'HANDOVER.md'), latest + old);
    assert.equal(read(p.source, 'lanes.md'), kind === 'staging write failure' ? '# Lanes\n' : '# Concurrent note\n');
  });
}

for (const [name, options] of [
  ['restart is not available', ['--restart']],
  ['partial compaction arguments', ['--compact', '/tmp']],
  ['duplicate option', ['--handover', 'other.md']],
  ['wrong option', ['--other']],
]) {
  test(`Usage refuses ${name}`, (t) => {
    const box = sandbox(t);
    refused(box.run(options), /usage:/i);
    assert.deepEqual(readdirSync(box.root), ['handover.md']);
  });
}

test('V2 refuses a planted Pitfalls omission before creating a proposal', (t) => {
  const box = sandbox(t);
  const p = proposal(box);
  writeFileSync(box.handover, note(heading, labels.filter((x) => x !== 'Pitfalls')));
  refused(box.run(p.args), /Missing sections: Pitfalls\./);
  assert.ok(!existsSync(p.output));
});
