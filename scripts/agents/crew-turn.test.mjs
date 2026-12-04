import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const run = fileURLToPath(new URL("crew-turn", import.meta.url));
const id = "20261204-100000-abc123";
const pane = "00112233-4455-6677-8899-aabbccddeeff";
const tuios = String.raw`#!/usr/bin/env python3
import json, os, pathlib, sys
args = sys.argv[1:]
scenario = os.environ['SCENARIO']
record = pathlib.Path(os.environ['RECORD'])
window = os.environ['TUIOS_PANE_ID']
if args == ['whoami', '--json']:
    reply = dict(success=True, in_pane=scenario!='foreign pane', window_id=window, session='test', stale_env=False)
else:
    assert args[:1] == ['call']
    verb, data = args[1], json.loads(args[2])
    assert data['session'] == 'test' and data['window'] == window
    state = pathlib.Path(os.environ['PANE_STATE']).read_text()
    if verb == 'get-agent-state':
        reply = dict(success=True, state=state, queued=1 if scenario=='queued' else 0,
                     draft_held=scenario=='draft', needs_you=scenario=='needs you',
                     blocked_by='approval' if scenario=='blocked' else '', subagents=1 if scenario=='subagent' else 0,
                     ready=True, harness_id='freehand', agent_session_id=None if scenario == 'unbound' else os.environ['PANE_BOUND'])
    else:
        assert verb == 'set-agent-state'
        with record.open('a') as stream:
            stream.write(json.dumps(data)+'\n')
        applied = state in data['if_state'].split(',')
        applied &= not (scenario == 'refused start' and data['state'] == 'working')
        applied &= not (scenario == 'refused end' and data['state'] != 'working')
        if applied:
            if scenario=='hold' and data['state']=='errored':
                pid = int(pathlib.Path(os.environ['READY']).read_text())
                try:
                    os.kill(pid,0)
                except ProcessLookupError:
                    pass
                else:
                    raise AssertionError('errored before Freehand exited')
            pathlib.Path(os.environ['PANE_STATE']).write_text(data['state'])
        if scenario == 'uncertain start' and data['state'] == 'working':
            sys.exit(1)
        reply = dict(applied=applied, state=data['state'] if applied else state)
print(json.dumps(reply))
`;
const freehand = String.raw`#!/usr/bin/env python3
import json, os, pathlib, sys, time
session_id = os.environ['FIXTURE_ID']
assert sys.argv[1:] == ['--resume', session_id, '--json', '-p', '-'], sys.argv
root = str(pathlib.Path(os.environ['FREEHAND_HOME']) / 'sessions' / session_id)
with open(os.environ['CALLS'],'a') as calls:
    calls.write(json.dumps(dict(id=session_id, prompt=sys.stdin.read()))+'\n')
scenario = os.environ['SCENARIO']
emit = lambda **obj: print(json.dumps(obj), flush=True)
emit(type='session', schema=2 if scenario=='bad schema' else 1, id=session_id,
     path=root if scenario!='wrong path' else '/another/session', resumed=True)
emit(type='model_call', turn=2)
emit(type='reasoning', delta='private reasoning')
emit(type='tool_start', name='bash', args={'command':'private command'})
if scenario == 'overlap':
    emit(type='tool_start', name='bash', args={'command':'second private command'})
    emit(type='tool_end', name='bash', result='first private result')
if scenario in ('hold','overlap'):
    pathlib.Path(os.environ['READY']).write_text(str(os.getpid()))
    while not pathlib.Path(os.environ['RELEASE']).exists():
        time.sleep(.02)
emit(type='tool_end', name='bash', result='private result')
emit(type='model_call', turn=3)
emit(type='context_edit')
emit(type='text', delta='private response')
if scenario == 'malformed':
    print('not json', flush=True)
status = {'api error':'error', 'used limit':'stopped_usage_limit', 'done':'done'}.get(scenario, 'replied')
if scenario != 'missing result':
    emit(type='result', status=status, summary='private summary', session=root)
if scenario == 'duplicate result':
    emit(type='result', status=status, summary='private summary', session=root)
sys.exit(1 if scenario in ('api error','nonzero') else 0)
`;

const otherId = "20261204-100001-abc456";

function fixture(t, scenario) {
  const home = realpathSync(mkdtempSync(join(tmpdir(), "crew-turn-")));
  t.after(() => rmSync(home, { recursive: true, force: true }));
  const bin = join(home, "bin");
  const work = join(home, "work");
  const session = join(home, "sessions", id);
  const state = join(session, ".state");
  const record = join(home, "reports.jsonl");
  const calls = join(home, "calls.jsonl");
  const ready = join(home, "ready");
  const release = join(home, "release");
  const paneState = join(home, "pane-state");
  mkdirSync(bin);
  mkdirSync(work);
  mkdirSync(state, { recursive: true, mode: 0o700 });
  writeFileSync(join(bin, "tuios"), tuios, { mode: 0o755 });
  writeFileSync(join(bin, "freehand"), freehand, { mode: 0o755 });
  writeFileSync(join(session, "session.json"), JSON.stringify({ id, cwd: work }));
  writeFileSync(join(session, "config.json"), JSON.stringify({ workdir: work }));
  writeFileSync(join(state, "session.lock"), "");
  writeFileSync(paneState, scenario === "needs input" ? "needs_input" : scenario === "none" ? "none" : "done");
  const env = { ...process.env, PATH: `${bin}:${process.env.PATH}`, FREEHAND_HOME: home, TUIOS_SESSION: "test", TUIOS_PANE_ID: pane,
    SCENARIO: scenario, RECORD: record, CALLS: calls, READY: ready, RELEASE: release, FIXTURE_ID: id, PANE_STATE: paneState,
    PANE_BOUND: id };
  const addSession = (sid) => {
    const path = join(home, "sessions", sid);
    mkdirSync(join(path, ".state"), { recursive: true });
    writeFileSync(join(path, "session.json"), JSON.stringify({ id: sid, cwd: work }));
    writeFileSync(join(path, "config.json"), JSON.stringify({ workdir: work }));
    writeFileSync(join(path, ".state/session.lock"), "");
  };
  const execute = ({ prompt = "Read this prompt", sessionId = id, cwd = work } = {}) => {
    const result = spawnSync(run, [sessionId], { cwd, env, input: prompt, encoding: "utf8", timeout: 10_000 });
    if (result.error) throw result.error;
    return result;
  };
  function readLines(path) {
    try { return readFileSync(path, "utf8").trim().split("\n").map(JSON.parse); }
    catch (error) { if (error.code === "ENOENT") return []; throw error; }
  }
  const reports = () => readLines(record);
  const prompts = () => readLines(calls);
  const runs = () => readdirSync(join(state, "crew-turns")).filter((name) => name.startsWith("turn-"));
  const phase = (name) => JSON.parse(readFileSync(join(state, "crew-turns", name, "progress.json"), "utf8"));
  return { home, state, work, env, execute, reports, prompts, runs, phase, ready, release, addSession };
}

test("two turns in the same pane and session", (t) => {
  const f = fixture(t, "good");
  for (const prompt of ["One new turn", "A second turn"]) {
    const result = f.execute({ prompt });
    assert.equal(result.status, 0, result.stderr);
  }
  assert.deepEqual(f.prompts(), [{ id, prompt: "One new turn" }, { id, prompt: "A second turn" }]);
  const reports = f.reports();
  assert.deepEqual(reports.map((report) => report.state), ["working", "done", "working", "done"]);
  assert.deepEqual(reports.map((report) => report.if_state), ["idle,done", "working", "idle,done", "working"]);
  assert(reports.every((report) => !Object.hasOwn(report, "agent_session_id") && report.harness === "freehand"));
  assert.doesNotMatch(JSON.stringify(reports), /private|new turn|second turn/);
  assert.equal(f.runs().length, 2);
  const result = f.phase(f.runs()[0]);
  assert.equal(result.phase, "done");
  assert.equal(typeof result.lastModelOutputAt, "number");
  assert.equal(result.tool, null);
});

for (const [label, options, reason] of [
  ["prefix", { sessionId: id.slice(0, -3) }, /full/i],
  ["missing session", { sessionId: "20261204-100000-abc999" }, /exact.*session/i],
  ["wrong directory", { useHome: true }, /directory/i],
  ["foreign pane", {}, /own.*pane/i],
  ["empty prompt", { prompt: "  " }, /nonempty/i],
  ["needs input", {}, /not at rest/i],
  ["none", {}, /not at rest/i],
  ["queued", {}, /not at rest/i],
  ["draft", {}, /not at rest/i],
  ["needs you", {}, /not at rest/i],
  ["blocked", {}, /not at rest/i],
  ["subagent", {}, /not at rest/i],
  ["refused start", {}, /refused working/i],
]) {
  test(label, (t) => {
    const f = fixture(t, label);
    const result = f.execute({ ...options, cwd: options.useHome ? f.home : f.work });
    assert.notEqual(result.status, 0);
    assert.match(result.stderr, reason);
    assert.equal(f.prompts().length, 0);
    assert.deepEqual(f.reports().map((report) => report.state), label === "refused start" ? ["working"] : []);
  });
}

for (const [label, reason] of [
  ["api error", /error.*exit 1/i],
  ["used limit", /stopped_usage_limit/i],
  ["nonzero", /exit 1/i],
  ["bad schema", /session event/i],
  ["wrong path", /session event/i],
  ["missing result", /one terminal result/i],
  ["duplicate result", /one terminal result/i],
  ["malformed", /malformed/i],
  ["refused end", /refused done/i],
]) {
  test(label, (t) => {
    const f = fixture(t, label);
    const result = f.execute();
    assert.notEqual(result.status, 0);
    assert.match(result.stderr, reason);
    assert.doesNotMatch(result.stderr, /private summary/);
    assert.deepEqual(f.reports().map((report) => report.state), ["working", label === "refused end" ? "done" : "errored"]);
    assert.equal(f.prompts().length, 1);
    const next = f.execute({ prompt: "A retry must stop" });
    assert.notEqual(next.status, 0);
    assert.match(next.stderr, /previous.*turn/i);
    assert.equal(f.prompts().length, 1);
    assert.equal(f.reports().length, 2);
  });
}

test("done result is successful", (t) => {
  const f = fixture(t, "done");
  assert.equal(f.execute().status, 0);
  assert.equal(f.reports().at(-1).state, "done");
});

test("native lock is not bypassed", async (t) => {
  const f = fixture(t, "good");
  const locker = spawn("python3", ["-c", "import fcntl,sys; f=open(sys.argv[1]); fcntl.flock(f,fcntl.LOCK_EX); print('locked',flush=True); sys.stdin.read()", join(f.state, "session.lock")]);
  try {
    await new Promise((resolve, reject) => { locker.stdout.once("data", resolve); locker.once("error", reject); });
    const result = f.execute();
    assert.notEqual(result.status, 0);
    assert.match(result.stderr, /Freehand.*busy/i);
    assert.equal(f.prompts().length, 0);
    assert.equal(f.reports().length, 0);
  } finally {
    locker.stdin.end();
  }
});

test("active tool and concurrent turn are distinct", async (t) => {
  const f = fixture(t, "hold");
  const child = spawn(run, [id], { cwd: f.work, env: f.env, stdio: ["pipe", "ignore", "ignore"] });
  const finished = new Promise((resolve, reject) => { child.on("error", reject); child.on("close", resolve); });
  child.stdin.end("An explicit turn");
  try {
    let observed = false;
    for (let i = 0; i < 500; i++) {
      if (child.exitCode !== null) assert.fail(`first turn exited with ${child.exitCode}`);
      try {
        const [name] = f.runs();
        if (name && f.phase(name).phase === "tool") { observed = true; break; }
      } catch (error) { if (error.code !== "ENOENT") throw error; }
      await new Promise((resolve) => setTimeout(resolve, 20));
    }
    assert(observed);
    const result = f.execute();
    assert.notEqual(result.status, 0);
    assert.match(result.stderr, /wrapper.*busy/i);
    assert.equal(f.prompts().length, 1);
    assert.deepEqual(f.reports().map((report) => report.state), ["working"]);
    assert.equal(f.phase(f.runs()[0]).tool, "bash");
  } finally {
    writeFileSync(f.release, "continue");
  }
  assert.equal(await finished, 0);
  assert.deepEqual(f.reports().map((report) => report.state), ["working", "done"]);
});


test("uncertain start is not safe to replay", (t) => {
  const f = fixture(t, "uncertain start");
  const first = f.execute();
  assert.notEqual(first.status, 0);
  assert.match(first.stderr, /did not confirm set-agent-state/);
  assert.equal(f.execute().status, 1);
  assert.equal(f.prompts().length, 0);
  assert.deepEqual(f.reports().map((report) => report.state), ["working"]);
});

test("interrupt records error and stops only the child", async (t) => {
  const f = fixture(t, "hold");
  const child = spawn(run, [id], { cwd: f.work, env: f.env, stdio: ["pipe", "ignore", "ignore"] });
  const finished = new Promise((resolve, reject) => { child.on("error", reject); child.on("close", resolve); });
  child.stdin.end("One interrupted turn");
  try {
    for (let i = 0; i < 500; i++) {
      if (child.exitCode !== null) assert.fail(`turn exited with ${child.exitCode}`);
      try { readFileSync(f.ready); break; }
      catch (error) { if (error.code !== "ENOENT") throw error; }
      await new Promise((resolve) => setTimeout(resolve, 20));
    }
    readFileSync(f.ready);
  } finally {
    if (child.exitCode === null) child.kill("SIGTERM");
  }
  assert.equal(await finished, 1);
  assert.deepEqual(f.reports().map((report) => report.state), ["working", "errored"]);
  assert.equal(f.execute().status, 1);
  assert.equal(f.prompts().length, 1);
});


test("a second session in the same directory cannot take the pane", async (t) => {
  const f = fixture(t, "good");
  f.addSession(otherId);
  const child = spawn(run, [otherId], { cwd: f.work, env: { ...f.env, FIXTURE_ID: otherId }, stdio: ["pipe", "ignore", "pipe"] });
  const finished = new Promise((resolve, reject) => { child.on("error", reject); child.on("close", resolve); });
  let stderr = "";
  child.stderr.on("data", (value) => { stderr += value; });
  // Leave stdin open. A refusal that tries to read the prompt would hang here.
  child.stdin.on("error", () => {});
  const guard = setTimeout(() => child.kill(), 10_000);
  try {
    assert.equal(await finished, 1);
    assert.match(stderr, /bound to this pane/i);
    assert.deepEqual(f.reports(), []);
    assert.deepEqual(f.prompts(), []);
  } finally {
    clearTimeout(guard);
    child.stdin.destroy();
  }
});

test("an unbound pane does not authorize first use", (t) => {
  const f = fixture(t, "unbound");
  const result = f.execute();
  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /bound to this pane/i);
  assert.deepEqual(f.reports(), []);
  assert.deepEqual(f.prompts(), []);
});


test("the first tool end does not hide another active tool", async (t) => {
  const f = fixture(t, "overlap");
  const child = spawn(run, [id], { cwd: f.work, env: f.env, stdio: ["pipe", "ignore", "ignore"] });
  const finished = new Promise((resolve, reject) => { child.on("error", reject); child.on("close", resolve); });
  child.stdin.end("A turn with two overlapping tools");
  try {
    let phase;
    for (let i = 0; i < 500; i++) {
      try {
        readFileSync(f.ready);
        const [name] = f.runs();
        phase = f.phase(name);
        if (phase.activeTools === 1) break;
      } catch (error) { if (error.code !== "ENOENT") throw error; }
      if (child.exitCode !== null) assert.fail(`turn exited with ${child.exitCode}`);
      await new Promise((resolve) => setTimeout(resolve, 20));
    }
    assert.equal(phase.activeTools, 1);
    assert.equal(phase.phase, "tool");
  } finally {
    writeFileSync(f.release, "continue");
  }
  assert.equal(await finished, 0);
  assert.equal(f.phase(f.runs()[0]).activeTools, 0);
});
