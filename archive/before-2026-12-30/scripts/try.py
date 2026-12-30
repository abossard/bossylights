#!/usr/bin/env python3
"""Runs a test or a build and gives only its result. For an agent, each look at a log is a turn that reads its full context again.
  scripts/try.py NAME -- COMMAND...   starts the command and waits for its end. Then: the exit code, the failed tests with their reason, the result lines
  scripts/try.py NAME...              the results of commands that still ran
  scripts/try.py --stop NAME          ends a command and all that it started
The full log is harness/out/try/NAME.log. A call waits 230 seconds at most, because the context of an agent is paid again after 5 minutes.
Calls that follow each other with no gap are one turn of an agent, so together they wait 230 seconds at most.
Other checkouts share this computer: one cargo command and one browser test run at a time, the others wait in a line."""
import fcntl,os,pathlib,signal,subprocess,sys,time
ROOT=pathlib.Path(subprocess.run(["git","rev-parse","--show-toplevel"],capture_output=True,text=True).stdout.strip() or ".")
OUT=pathlib.Path("harness/out/try"); WAIT=float(os.environ.get("TRY_WAIT",230)); GAP=float(os.environ.get("TRY_GAP",0.8))
of=lambda name,kind:ROOT/OUT/f"{name}.{kind}"
def line(command):
    """The lock of the commands that must not run side by side: Rust, or a browser test. None for all others."""
    return "/tmp/bossylights-rust.lock" if command[0]=="cargo" and command[1:2]!=["fmt"] else "/tmp/bossylights-tests.lock" if "playwright" in command or "test:e2e" in command else None

def turn_began(now):
    """When the first call of this turn of the agent began: a call less than GAP seconds after the end of the last one is in the same turn."""
    try: began,ended=map(float,(ROOT/OUT/"turn").read_text().split())
    except (OSError,ValueError): return now
    return began if now-ended<GAP else now

def serve(name,command):
    """The process that stays: it holds the lock on NAME.run up to the end of the command."""
    with open(of(name,"run"),"r+") as run,open(of(name,"log"),"w") as log:
        fcntl.flock(run,fcntl.LOCK_EX); print("ready",flush=True); os.dup2(log.fileno(),1)
        if place:=line(command): turn=open(place,"a"); fcntl.flock(turn,fcntl.LOCK_EX)
        began=time.time()
        run.write("began\n"); run.flush()
        try: code=subprocess.run(command,cwd=os.getcwd(),stdin=subprocess.DEVNULL,stdout=log,stderr=log,env={"CARGO_BUILD_JOBS":"4",**os.environ}).returncode
        except OSError as e: log.write(f"error: {e}\n"); code=127
        run.write(f"{code} {time.time()-began:.0f}\n")
def start(name,command):
    (ROOT/OUT).mkdir(parents=True,exist_ok=True); of(name,"run").write_text("")
    p=subprocess.Popen([sys.executable,os.path.abspath(__file__),"--serve",name,*command],stdin=subprocess.DEVNULL,stdout=subprocess.PIPE,stderr=subprocess.DEVNULL,start_new_session=True)
    p.stdout.readline(); of(name,"pid").write_text(str(p.pid))
def ended(name,until):
    """Whether the command ended before the time `until`. It waits for the lock of the process, and not in steps."""
    with open(of(name,"run")) as run:
        def late(*_): raise TimeoutError
        signal.signal(signal.SIGALRM,late); signal.setitimer(signal.ITIMER_REAL,max(.01,until-time.time()))
        try: fcntl.flock(run,fcntl.LOCK_SH); return True
        except TimeoutError: return False
        finally: signal.setitimer(signal.ITIMER_REAL,0)
def result(name,until,used_up):
    if not of(name,"run").exists(): print(f"{name}: no such run"); return 2
    if not ended(name,until):
        state="in the background" if of(name,"run").read_text() else "(it waits for the test run of another checkout)"
        print(f"{name}: still runs {state}. "+("This turn has no wait left. End it, and ask in the next one" if used_up else "Ask again")+f": scripts/try.py {name}"); return 0
    said=of(name,"run").read_text().split("\n"); code,seconds=(said[1].split() if len(said)>2 else ("-1","0")); log=of(name,"log")
    print(f"{name}: exit {code} after {seconds} s, {OUT}/{name}.log"); faults=subprocess.run([sys.executable,ROOT/"design/look.py","log",log],capture_output=True,text=True).stdout.strip("\n")
    if faults: print(faults)
    elif code!="0": print("\n".join(log.read_text(errors="replace").rstrip("\n").split("\n")[-15:]))
    return int(code)
def stop(name):
    if not ended(name,0):
        try: os.killpg(int(of(name,"pid").read_text()),signal.SIGTERM)
        except ProcessLookupError: pass
    print(f"{name}: stopped")

if __name__=="__main__":
    a=sys.argv[1:]
    if a[:1]==["--serve"]: serve(a[1],a[2:])
    elif a[:1]==["--stop"] and len(a)==2: stop(a[1])
    elif not a or a[0].startswith("-"): print(__doc__)
    else:
        names=a[:a.index("--")] if "--" in a else a; now=time.time(); began=turn_began(now); until=began+WAIT
        if "--" in a: start(names[0],a[a.index("--")+1:])
        codes=[result(n,until,began<now and until<=now) for n in names]; (ROOT/OUT).mkdir(parents=True,exist_ok=True); (ROOT/OUT/"turn").write_text(f"{began} {time.time()}"); sys.exit(next((c if c>0 else 1 for c in codes if c),0))
