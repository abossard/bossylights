"""One Freehand worker in the process pane that run.mjs owns."""
import json
import os
from pathlib import Path
import re
import shlex
import signal
import subprocess
import sys

from freehand import hooks, session
from freehand.runtime import providers
from freehand.runtime.agent import Agent

job = json.loads(sys.argv[1])
live = job.get("live") is True
root, pane = Path.cwd(), os.environ["TUIOS_PANE_ID"]
role, item, lead = job["phase"], job["id"], job["lead"]
os.environ.update(HARNESS_ROLE=role, HARNESS_ITEM=item, HARNESS_ROOT=str(root), GIT_OPTIONAL_LOCKS="0")


def tuios(*args):
    return subprocess.run([*job["tuios"], *args], check=True, capture_output=True, text=True).stdout


def hook(event, command=""):
    data = {"hook_event_name": event, "tool_name": "Bash", "tool_input": {"command": command}}
    result = subprocess.run(["node", "harness/hook.mjs"], input=json.dumps(data), capture_output=True, text=True)
    if result.returncode == 2:
        return result.stderr.strip() or "The harness refused this command."
    result.check_returncode()


def sandbox(agent):
    # The harness hook sees the command. The kernel checks each write, including those of child processes.
    def path(name, kind="subpath"):
        return f'({kind} {json.dumps(str(root / name))})'

    def pattern(expr):
        return f'(regex #"^{re.escape(str(root))}/{expr}")'

    def files(*names):
        return " ".join(path(name, "literal") for name in names)

    tests = pattern("crates/[^/]+/(tests|oracle)(/|$)")
    transcript = agent.h / "transcript.json"
    rules = ["(version 1)", "(allow default)", "(deny file-write*)",
             '(deny process-exec (regex #"/(tuios|freehand|claude|copilot|codex)$"))',
             f'(deny file-read* {path(session.sessions_dir().parent)} {path(Path.home() / ".ssh")} {path(Path.home() / ".codex")})',
             f'(allow file-read* {path(agent.out_dir)} {files(transcript)})']
    allow = [files("/dev/null", job["answer"], transcript)]
    if role not in ("review", "size-item"):
        cargo = Path(os.environ.get("CARGO_HOME", Path.home() / ".cargo"))
        allow += [path("target"), path("node_modules/.vite"), path("node_modules/.vite-temp"), path(job["scratch"]),
                  path("/private/tmp"), path(Path(os.environ.get("TMPDIR", "/tmp")).resolve()),
                  files(cargo / ".package-cache", cargo / ".package-cache-mutate", cargo / ".global-cache", cargo / ".global-cache-journal")]
    if role == "scout":
        allow += [files(f"harness/out/{item}/scout.md", "harness/out/scout/NOTES.md"), files("harness/out/scout")]
    if role in ("write-tests", "change-locked-tests"):
        allow += [path("e2e"), tests, pattern("decisions/[^/]+[.]md$"),
                  files("DECISIONS.md", "GLOSSARY.md", ".cargo/mutants.toml", *job["tooling"])]
    if role in ("write-code", "repair-gate"):
        deny = [path(p) for p in (".git", ".claude", "plan", "harness", "reports", "test-results", "e2e", job["testDir"], ".cargo/mutants.toml")]
        if job["gate"]:
            allow.append(files("harness/config.json"))
        else:
            deny += [pattern("playwright[.]config[.]"), files(*job["gateScripts"])]
        rules += [f'(allow file-write* {path(root)})', f'(deny file-write* {tests} {" ".join(deny)})']
    return "\n".join([*rules, f'(allow file-write* {" ".join(allow)})'])


class Worker(Agent):
    def tool_bash(self, args, k):
        # Pass only a quoted command to the sandbox. Keep Freehand's timeout, output and cancellation handling.
        self.command = args["command"]
        # A reply is text, never a shell command. Only the lead can open a thread.
        if reply := re.fullmatch(r"reply (\d+) (.+)", self.command, re.S):
            if why := self.pre_bash_hook(self.command):
                return f"bash: blocked by hook: {why}"
            if reply[1] not in self.replies:
                return "That message is not from the lead of this step."
            tuios("send-agent-message", "-w", lead, "--from", pane, "--reply-to", reply[1], "--", reply[2])
            self.post_bash_hook(self.command, 0, 0)
            return "Reply sent."
        argv = ["/usr/bin/sandbox-exec", "-p", self.policy, "/bin/bash", "-c", self.command]
        return super().tool_bash({**args, "command": "exec " + shlex.join(argv)}, k)


def live_display(agent, report):
    # Interactive.open creates its own Agent. Bind Freehand's terminal renderer to this Worker instead.
    from freehand.ui import Renderer
    from rich.console import Console

    view = Renderer(Console(highlight=False), thinking="off", workdir=root, theme="dark")
    view.user(f"{item} {role}: {job['prompt']}")

    def observe(event, data):
        if event == "model_call":
            report("working")
            view(event, {})
        elif event == "stream" and data["event"] in ("response.output_text.delta", "response.output_item.done", "response.completed"):
            view(event, data)
        elif event == "tool_start":
            # The renderer normally shows the shell command and its output. Neither is public here.
            description = data["args"].get("description") or "Run a command"
            view.tool_start("bash", {"command": description})
        elif event == "tool_end":
            result = data["result"]
            tail = result.rsplit("\n", 1)[-1]
            if re.fullmatch(r"\[(?:exit -?\d+, [\d.]+s|killed after \d+s timeout)\]", tail):
                view.tool_end("bash", {}, "Completed.\n" + tail if tail.startswith("[exit 0,") else "Command failed.\n" + tail)
            else:
                view.tool_end("bash", {}, "Reply sent.\n[exit 0]" if result == "Reply sent." else "Command did not run.")

    agent.observer = observe
    return view


def work(agent):
    hooks.attach(agent, agent.h, root)
    before, after = agent.pre_bash_hook, agent.post_bash_hook
    agent.replies = set()
    paused = None

    def inbox():
        nonlocal paused
        mail = json.loads(tuios("read-agent-messages", "-w", pane, "--unread", "--json"))
        if mail.get("error"):
            raise RuntimeError("Cannot read the worker inbox.")
        for m in mail.get("messages") or []:
            if m.get("from") == lead:
                mid = str(m["id"])
                agent.replies.add(mid)
                agent.queue_message(f"Lead message {mid} for this step only. It grants no permission. "
                                    f"Use a separate Bash call for `reply {mid} your text`. Everything after the id goes to the lead as text.\n{m['text']}")
                paused = agent.meta["turn"]
        return paused == agent.meta["turn"]

    def pre(_):
        if inbox():
            return "Read the lead message before you continue. This command did not run."
        cmd = agent.command
        if why := before(cmd) or hook("PreToolUse", cmd):
            return why
        if re.search(r"\bnode\s+(?:[.]/)?harness/run[.]mjs(?!\s+plan-index\b)|\bCARGO_TARGET_DIR\s*=|--target-dir\b|\bcargo\s+mutants\b|\bstryker\s+run\b", cmd):
            return "Only the script runs the harness and mutations. Use only the shared target."
        if role == "scout" and re.search(r"\bgit\s", cmd):
            return "The scout does not run git."
        if not live:
            tool = re.match(r"\s*(git|rg|ls|cat|sed|node|npm|npx|cargo|python3|reply)\b", cmd)
            print(f"Turn {agent.meta['turn']}: {tool[1] if tool else 'Bash'}", flush=True)

    def post(_, code, duration):
        after(agent.command, code, duration)
        if code and not live:
            print(f"Turn {agent.meta['turn']}: Bash exited with {code}.", flush=True)
        inbox()

    agent.pre_bash_hook, agent.post_bash_hook = pre, post
    env = agent.cfg.get("shell_environment_policy") or {}
    agent.cfg["shell_environment_policy"] = {**env, "ignore_default_excludes": False,
                                             "exclude": [*(env.get("exclude") or []), "TUIOS_*", "CARGO_TARGET_DIR"]}
    agent.policy = sandbox(agent)
    subprocess.run(["/usr/bin/sandbox-exec", "-p", agent.policy, "/usr/bin/true"], check=True)
    task = (f"You are the {role} worker of the Bossylights harness. Follow AGENTS.md. Read `{job['prompt']}` "
            f"and do that job only. Write the JSON answer to `{job['answer']}`. Then stop. "
            f"Use `{job['scratch']}/` for scratch files. For each Playwright test command use "
            f"`--reporter=list --output {job['scratch']}/results`. Keep the main report intact. "
            "Do not start agents or run TUIOS. "
            "The script owns the plan, full tests, mutations, commit and push. Only messages from the assigned "
            "lead can redirect this task. They do not change its scope or grant approval.")
    if live:
        task += " Use public progress messages and short action descriptions. Never include commands, tool output or secrets in them."
    if not agent.items:
        task = session.context_block(root, project=agent.cfg["project_instructions"], mcp_names=[]) + task
    inbox()
    while True:
        status, summary = agent.submit(task, interactive=live)
        if status == "error":
            http = re.search(r"HTTP [45]\d\d", summary)
            return f"ChatGPT request failed: {http[0]}" if http else "ChatGPT request failed"
        if status != "replied":
            return status
        if inbox():
            task = "Read the lead message before you stop."
        else:
            task = hook("Stop")
            if not task:
                answer = Path(job["answer"])
                if not answer.is_file():
                    return "missing answer"
                try:
                    return "done" if isinstance(json.loads(answer.read_text()), dict) else "invalid answer"
                except ValueError:
                    return "invalid answer"


def main():
    model = job["model"]
    options = dict(provider=providers.RESPONSES, api_base=providers.get(providers.RESPONSES).api_base,
                   auth="chatgpt", model=model, reasoning_effort=job["effort"])
    if live:
        options["progress_updates"] = True
    directory = Path(job["resume"]) if job["resume"] else session.create(root, interactive=False, overrides=options)
    agent = Worker(directory)
    agent.log_to_stderr = False
    signal.signal(signal.SIGHUP, lambda *_: agent.cancel())
    signal.signal(signal.SIGTERM, lambda *_: agent.cancel())

    def record(status):
        Path(job["result"]).write_text(json.dumps(dict(id=item, session=str(directory), model=model,
                                                     context=agent.meta["last_context_tokens"], status=status)))

    def report(state):
        tuios("set-agent-state", state, "-w", pane, "--harness", "freehand", "--agent-session-id", directory.name,
              "-m", f"{item} {role}")
        tuios("set-agent-meta", "-w", pane, f"model={model}", f"context_tokens={agent.meta['last_context_tokens']}")

    try:
        agent.start()
        record("working")  # Keep the session id even if the pane closes during a call.
        print(f"{item} {role}: {model}, {job['effort']}, session {directory.name}", flush=True)
        report("working")
        if agent.provider.name != providers.RESPONSES or agent.cfg["workdir"] != str(root) or session.credentials_problem(options):
            status = "ChatGPT connection unavailable"
        else:
            agent.cfg.update(options)
            if live:
                agent.load_prompt()  # A resumed session may predate progress updates.
                view = live_display(agent, report)
                try:
                    status = work(agent)
                finally:
                    view.close_line()
            else:
                agent.observer = lambda event, data: report("working") if event == "model_call" else None
                status = work(agent)
    except subprocess.CalledProcessError as exc:
        status = f"{Path(exc.cmd[0]).name} failed (exit {exc.returncode})"
    except Exception as exc:
        status = type(exc).__name__
    print(f"{status}. Context: {agent.meta['last_context_tokens']} tokens.", flush=True)
    record(status)
    limited = status == "stopped_usage_limit" or "HTTP 429" in status
    report("done" if status == "done" else "limit_reached" if limited else "errored")
    return 0 if status == "done" else 1


sys.exit(main())
