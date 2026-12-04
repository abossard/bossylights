import assert from "node:assert/strict";
import { execFileSync, spawn, spawnSync } from "node:child_process";
import { mkdtempSync, mkdirSync, readFileSync, readdirSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const review = fileURLToPath(new URL("crew-review", import.meta.url));
const fakeCopilot = String.raw`#!/usr/bin/env python3
import json, os, subprocess, sys, time
from pathlib import Path
args = sys.argv[1:]
scenario = os.environ['SCENARIO']
worktrees = subprocess.check_output(['git','-C',os.environ['FIXTURE_REPO'],'worktree','list','--porcelain'],text=True)
tree = next(line[9:] for line in worktrees.splitlines() if line.startswith('worktree ') and '/.crew-verifier-' in line)
assert os.path.isdir(tree) and '-C' in args and args[args.index('-C')+1] == os.getcwd()
assert subprocess.run(['git','rev-parse','--show-toplevel'],capture_output=True).returncode != 0
with open(os.environ['CALLS'], 'a') as calls:
    calls.write(json.dumps(dict(args=args, cwd=os.getcwd(), tree=tree, sha=subprocess.check_output(['git','-C',tree,'rev-parse','HEAD'],text=True).strip()))+'\n')
if scenario in ('hold', 'Copilot timeout'):
    Path(os.environ['READY']).touch()
    while not Path(os.environ['RELEASE']).exists():
        time.sleep(.02)
if scenario == 'dirty':
    (Path(tree) / 'private.txt').write_text('preserve this')
if scenario == 'ignored file':
    (Path(tree) / 'private.ignore').write_text('preserve this')
if scenario == 'child holds directory':
    child = subprocess.Popen(['sleep','60'], cwd=tree, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    Path(os.environ['READY']).write_text(str(child.pid))
if scenario == 'Copilot error':
    sys.exit(18)
if '--additional-mcp-config' in args:
    config = json.loads(args[args.index('--additional-mcp-config')+1])['mcpServers']['review-evidence']
    mcp = subprocess.Popen([config['command'], *config['args']], stdin=subprocess.PIPE, stdout=subprocess.PIPE, text=True)
    def ask(method, params):
        mcp.stdin.write(json.dumps(dict(jsonrpc='2.0',id=1,method=method,params=params))+'\n')
        mcp.stdin.flush()
        return json.loads(mcp.stdout.readline())['result']
    def tool(name, **arguments):
        return ask('tools/call',dict(name=name, arguments=arguments))
    ask('initialize',dict(protocolVersion='2024-11-05'))
    names = [tool['name'] for tool in ask('tools/list', {})['tools']]
    assert set(names) == {'run_case','list_evidence','open_evidence'}
    assert tool('run_case', id='undeclared')['isError']
    assert tool('open_evidence', path='../secret.txt')['isError']
    assert tool('open_evidence', path=str(Path(tree) / 'secret.txt'))['isError']
    if scenario != 'missing case':
        for name in (['browser'] if scenario in ('use','missing capture','unseen screenshot') else ['refuse','accept']):
            result = tool('run_case',id=name)
            assert not result.get('isError'), result
            assert tool('run_case',id=name)['isError'], 'duplicate run allowed'
        assert tool('open_evidence', path='accept/source-link.txt')['isError']
        evidence = tool('list_evidence')['content'][0]['text']
        assert 'source-link.txt' not in evidence
        for name in json.loads(evidence):
            if (scenario == 'unseen screenshot' and name.endswith('.png')) or (scenario == 'missing capture' and name.endswith('.jsonl')):
                continue
            result = tool('open_evidence',path=name)
            assert not result.get('isError'), result
            if name.endswith('.png'):
                assert result['content'][0]['type'] == 'image'
    mcp.stdin.close()
    assert mcp.wait() == 0
else:
    assert '--available-tools=__crew_review_no_tools__' in args
    assert all('--deny-tool=' + tool in args for tool in ('shell', 'read', 'write'))
    assert ('Two cases: blue and dark' in args[args.index('-p')+1]) or scenario == 'hold'
    assert 'SOURCE CANARY' not in args[args.index('-p')+1]
print('# Independent check: ' + scenario)
print('Evidence from the functional scenario, not a source review.')
print('Verdict: MERGE')
if scenario == 'duplicate verdict':
    print('Verdict: DO NOT MERGE')
`;

const scenarioProgram = String.raw`#!/usr/bin/env python3
import base64, pathlib, sys
kind = sys.argv[1]
if kind == 'accept':
    state = pathlib.Path(sys.argv[2])
    state.mkdir(exist_ok=True)
    marker = state / 'visible.txt'
    marker.write_text('Pad active\n' if not marker.exists() else 'Pad off\n')
    (state / 'source-link.txt').symlink_to(pathlib.Path.cwd() / 'secret.txt')
    print('accepted good input')
elif kind == 'refuse':
    print('refused bad input')
    sys.exit(2)
elif kind == 'hang':
    import time
    print('case entered', flush=True)
    time.sleep(60)
elif kind == 'browser':
    path = pathlib.Path(sys.argv[2])
    path.mkdir()
    (path / 'wire.jsonl').write_text('{"hex":"0000ff00"}\n')
    png = base64.b64decode('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAACklEQVR4nGNgAAAAAgABSK+kcQAAAABJRU5ErkJggg==')
    (path / 'desktop.png').write_bytes(png)
    (path / 'phone.png').write_bytes(png)
    print('captured output and two screens')
else:
    sys.exit(99)
`;

function fixture(t, scenario) {
  const dir = mkdtempSync(join(tmpdir(), "crew-review-test-"));
  const repo = join(dir, "repo");
  const bin = join(dir, "bin");
  const crew = join(repo, ".claude/decisions/crew");
  const manifests = join(crew, "verification");
  const calls = join(dir, "calls.jsonl");
  const ready = join(dir, "ready");
  const release = join(dir, "release");
  const env = { ...process.env, PATH: `${bin}:${process.env.PATH}`, SCENARIO: scenario, FIXTURE_REPO: repo, CALLS: calls, READY: ready, RELEASE: release };
  t.after(() => {
    if (scenario === "child holds directory") {
      try { process.kill(Number(readFileSync(ready, "utf8"))); } catch (error) { if (!["ENOENT", "ESRCH"].includes(error.code)) throw error; }
    }
    rmSync(dir, { recursive: true, force: true });
  });
  mkdirSync(repo);
  mkdirSync(bin);
  mkdirSync(manifests, { recursive: true });
  writeFileSync(join(bin, "copilot"), fakeCopilot, { mode: 0o755 });
  const git = (...args) => execFileSync("git", args, { cwd: repo, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
  git("init", "-b", "main");
  git("config", "user.email", "test@example.invalid");
  git("config", "user.name", "Test");
  writeFileSync(join(repo, ".gitignore"), ".claude/decisions/crew/\n*.ignore\n");
  writeFileSync(join(repo, "secret.txt"), "SOURCE CANARY\n");
  mkdirSync(join(repo, "docs"));
  writeFileSync(join(repo, "docs", "design.md"), "Two cases: blue and dark.\n");
  writeFileSync(join(repo, "scenario.py"), scenarioProgram);
  git("add", ".");
  git("commit", "-m", "Design and case fixtures");
  const sha = git("rev-parse", "HEAD");
  // The runner must select the requested commit, not just clone the current HEAD.
  writeFileSync(join(repo, "docs", "design.md"), "LATER DESIGN\n");
  git("commit", "-am", "Change the design on main");
  const newerSha = git("rev-parse", "HEAD");
  const manifest = (mode, body, n = 631) => writeFileSync(join(manifests, `${n}-${mode}.json`), JSON.stringify({ brief: "Try the written user steps and expected answers.", ...body }));
  const design = (n) => manifest("design", { document: "docs/design.md" }, n);
  function crewCases(badExit = 2) {
    return [
      { id: "accept", kind: "good", argv: ["python3", "scenario.py", "accept", "{caseDir}"], expectedExit: 0 },
      { id: "refuse", kind: "bad", argv: ["python3", "scenario.py", "refuse"], expectedExit: badExit },
    ];
  }
  function use() {
    manifest("use", { capture: "browser/wire.jsonl", shots: ["browser/desktop.png", "browser/phone.png"], cases: [
      { id: "browser", kind: "good", argv: ["python3", "scenario.py", "browser", "{caseDir}"], expectedExit: 0 },
    ] });
  }
  function run(mode, commit = sha, n = "631", override = {}) {
    const result = spawnSync(review, [mode, n, commit], { cwd: repo, env: { ...env, ...override }, encoding: "utf8", timeout: 30_000 });
    if (result.error) throw result.error;
    return result;
  }
  const log = () => {
    try { return readFileSync(calls, "utf8").trim().split("\n").map(JSON.parse); }
    catch (error) { if (error.code === "ENOENT") return []; throw error; }
  };
  const report = (n = 631) => readFileSync(join(crew, "reports", `${n}-check.md`), "utf8");
  const evidence = () => join(crew, "reports", "631-shots");
  const trees = () => git("worktree", "list", "--porcelain").split("\n").filter((line) => line.startsWith("worktree "));
  const addTree = (name) => git("worktree", "add", "--detach", join(dir, name), sha);
  return { repo, bin, env, ready, release, sha, newerSha, design, manifest, crewCases, use, run, log, report, evidence, trees, addTree };
}

for (const mode of ["design", "crew", "use"]) {
  test(mode, (t) => {
    const f = fixture(t, mode);
    if (mode === "design") f.design();
    if (mode === "crew") f.manifest("crew", { cases: f.crewCases() });
    if (mode === "use") f.use();
    const result = f.run(mode);
    assert.equal(result.status, 0, result.stderr);
    const [call, extra] = f.log();
    assert.equal(extra, undefined);
    assert.equal(call.sha, f.sha);
    assert.notEqual(call.cwd, f.repo);
    assert.notEqual(call.cwd, call.tree);
    for (const [flag, expected] of [["--model", "gemini-4-neon"], ["--context", "long_context"], ["--reasoning-effort", "xhigh"]]) {
      assert.equal(call.args[call.args.indexOf(flag) + 1], expected);
    }
    assert.doesNotMatch(call.args.join(" "), /--allow-all|\b--trust-folder\b|SOURCE CANARY|LATER DESIGN/);
    assert.match(f.report(), new RegExp(f.sha));
    assert.match(f.report(), /^Verdict: MERGE$/m);
    assert.equal(f.trees().length, 1);
    if (mode === "crew") {
      assert.match(f.report(), /refuse.*2/);
      const [run] = readdirSync(f.evidence());
      assert.equal(readFileSync(join(f.evidence(), run, "evidence/accept/visible.txt"), "utf8"), "Pad active\n");
    }
    if (mode === "use") assert.match(f.report(), /browser\/wire.jsonl/);
    assert.equal(readdirSync(f.evidence()).length, 1);
  });
}

for (const [label, mode, expected] of [
  ["bad request", "code", /Usage:/],
  ["missing commit", "design", /commit/i],
  ["invalid crew case", "crew", /good and bad/],
  ["missing design", "design", /document/i],
  ["design source path", "design", /design document/i],
  ["design traversal", "design", /design document/i],
  ["missing use kit", "use", /verify-night/i],
  ["use needs a brief for another issue", "use", /write the review brief/i],
  ["cap", "design", /3 registered worktrees/],
]) {
  test(label, (t) => {
    const f = fixture(t, label);
    f.design();
    if (label === "invalid crew case") f.manifest("crew", { cases: f.crewCases().slice(0, 1) });
    if (label === "missing design") f.manifest("design", { document: "docs/missing.md" });
    if (label === "design source path") f.manifest("design", { document: "secret.txt" });
    if (label === "design traversal") f.manifest("design", { document: "docs/../outside.md" });
    if (label === "cap") { f.addTree("writer"); f.addTree("verifier"); }
    const result = f.run(mode, label === "missing commit" ? "f".repeat(40) : f.sha, label === "missing use kit" ? "632" : "631");
    assert.notEqual(result.status, 0);
    assert.match(result.stderr, expected);
    assert.equal(f.log().length, 0);
    assert.equal(f.trees().length, label === "cap" ? 3 : 1);
  });
}

for (const [label, mode, expected] of [
  ["Copilot error", "design", /Copilot.*18/i],
  ["Copilot timeout", "design", /Copilot.*timed out/i],
  ["case timeout", "crew", /Case refuse exit timed out/i],
  ["duplicate verdict", "design", /one Verdict/i],
  ["missing case", "crew", /not run/i],
  ["unexpected case exit", "crew", /exit 2.*expected 3/i],
  ["missing capture", "use", /capture.*not opened/i],
  ["unseen screenshot", "use", /screenshot.*not opened/i],
  ["dirty", "design", /unexpected files or edits/],
  ["ignored file", "design", /unexpected files or edits/],
  ["child holds directory", "design", /process still uses/],
]) {
  test(label, (t) => {
    const f = fixture(t, label);
    f.design();
    if (mode === "crew") {
      const cases = f.crewCases(label === "unexpected case exit" ? 3 : 2);
      if (label === "case timeout") cases[1].argv[2] = "hang";
      f.manifest("crew", { cases });
    }
    if (mode === "use") f.use();
    const env = label === "case timeout" ? { CREW_REVIEW_CASE_TIMEOUT_SECONDS: "1" }
      : label === "Copilot timeout" ? { CREW_REVIEW_COPILOT_TIMEOUT_SECONDS: "5" } : {};
    const result = f.run(mode, f.sha, "631", env);
    assert.notEqual(result.status, 0);
    assert.match(result.stderr, expected);
    assert.equal(f.log().length, 1);
    assert.match(f.report(), /^Verdict: DO NOT MERGE$/m);
    assert.doesNotMatch(f.report(), /^Verdict: MERGE$/m);
    assert.equal(f.trees().length, ["dirty", "ignored file", "child holds directory"].includes(label) ? 2 : 1);
  });
}

test("concurrent reviews", async (t) => {
  const f = fixture(t, "hold");
  f.design();
  f.design(632);
  f.addTree("writer");
  const child = spawn(review, ["design", "631", f.sha], { cwd: f.repo, env: f.env, stdio: "ignore" });
  const finished = new Promise((resolve, reject) => { child.on("error", reject); child.on("close", resolve); });
  t.after(() => { if (child.exitCode === null) child.kill(); });
  try {
    for (let i = 0; i < 500; i++) {
      try { readFileSync(f.ready); break; } catch (error) { if (error.code !== "ENOENT") throw error; }
      if (child.exitCode !== null) assert.fail(`first review exited with ${child.exitCode}`);
      await new Promise((resolve) => setTimeout(resolve, 20));
    }
    readFileSync(f.ready);
    assert.equal(f.trees().length, 3);
    assert.match(f.report(), /^Verdict: DO NOT MERGE$/m);
    const second = f.run("design", f.sha, "632");
    assert.notEqual(second.status, 0);
    assert.match(second.stderr, /verifier role is busy/);
    assert.equal(f.trees().length, 3);
    assert.equal(f.log().length, 1);
  } finally {
    writeFileSync(f.release, "release");
  }
  assert.equal(await finished, 0);
  assert.equal(f.trees().length, 2);
});


test("checkout failure", (t) => {
  const f = fixture(t, "design");
  f.design();
  const realGit = execFileSync("which", ["git"], { encoding: "utf8" }).trim();
  writeFileSync(join(f.bin, "git"), `#!/bin/sh
if [ "$3" = worktree ] && [ "$4" = add ]; then
  echo 'planted checkout failure' >&2
  exit 8
fi
exec "$REAL_GIT" "$@"
`, { mode: 0o755 });
  const result = f.run("design", f.sha, "631", { REAL_GIT: realGit });
  assert.equal(result.status, 1);
  assert.match(result.stderr, /planted checkout failure/);
  assert.match(f.report(), /^Verdict: DO NOT MERGE$/m);
  assert.equal(f.log().length, 0);
  assert.equal(f.trees().length, 1);
});

test("interrupted review archives a previous MERGE", async (t) => {
  const f = fixture(t, "design");
  f.design();
  assert.equal(f.run("design").status, 0);
  assert.match(f.report(), /^Verdict: MERGE$/m);
  const child = spawn(review, ["design", "631", f.newerSha], { cwd: f.repo,
    env: { ...f.env, SCENARIO: "hold" }, detached: true, stdio: "ignore" });
  const finished = new Promise((resolve, reject) => { child.on("error", reject); child.on("close", resolve); });
  try {
    for (let i = 0; i < 500; i++) {
      try { readFileSync(f.ready); break; } catch (error) { if (error.code !== "ENOENT") throw error; }
      if (child.exitCode !== null) assert.fail(`second review exited with ${child.exitCode}`);
      await new Promise((resolve) => setTimeout(resolve, 20));
    }
    readFileSync(f.ready);
    assert.match(f.report(), new RegExp(f.newerSha));
    assert.match(f.report(), /Review in progress/);
    assert.doesNotMatch(f.report(), /^Verdict: MERGE$/m);
    assert.equal(f.run("design").status, 75);
  } finally {
    if (child.exitCode === null) process.kill(-child.pid, "SIGTERM");
  }
  assert.equal(await finished, 1);
  assert.equal(f.trees().length, 1);
  assert.match(f.report(), /Review interrupted/);
  assert.match(f.report(), /^Verdict: DO NOT MERGE$/m);
  const archived = readdirSync(f.evidence()).map((run) => {
    try { return readFileSync(join(f.evidence(), run, "previous-report.md"), "utf8"); }
    catch (error) { if (error.code === "ENOENT") return ""; throw error; }
  }).join("\n");
  assert.match(archived, new RegExp(f.sha));
  assert.match(archived, /^Verdict: MERGE$/m);
});


test("preserve unexpected files before releasing a verifier", (t) => {
  const f = fixture(t, "dirty");
  f.design();
  assert.equal(f.run("design").status, 1);
  assert.equal(f.run("design", f.sha, "631", { SCENARIO: "design" }).status, 75);
  const [{ tree }] = f.log();
  const saved = join(f.repo, ".claude/decisions/crew/private.txt");
  renameSync(join(tree, "private.txt"), saved);
  execFileSync("git", ["worktree", "remove", tree], { cwd: f.repo });
  assert.equal(readFileSync(saved, "utf8"), "preserve this");
  const result = f.run("design", f.sha, "631", { SCENARIO: "design" });
  assert.equal(result.status, 0, result.stderr);
  assert.equal(f.trees().length, 1);
});
