#!/usr/bin/env python3
"""Small answers about Rust and TypeScript code, in place of reading files. Run it in a checkout.
  look.py outline FILE...            each function, type and test with its lines
  look.py show NAME... [FILE]        only the text of these functions or types. Type::name takes the one of this type
  look.py read FILE [FIRST-LAST]     these lines, or the full file
  look.py log FILE...                only the failed tests and the errors of a log, with their reason, and the result lines
  look.py uses NAME [FILE]           each use as file: function: lines. It goes by the name, without comments and texts
  look.py uses --exact NAME [FILE]   the same from the language server, which tells two things with one name apart
  look.py stop                       ends the language servers of this checkout
  look.py hook                       after a command or a read of an agent: long code in its answer gets folds (.claude/settings.json)
A text of more than 120 lines has folds: "... 24 lines, 812-835" stands for these lines, and read or sed gives them.
outline, show and uses need some tenths of a second (ast-grep). --exact needs 5 seconds to 1 minute for its first answer, and then one server
for each checkout and language stays for 15 minutes."""
import fcntl,hashlib,json,os,pathlib,re,select,shlex,signal,socket,subprocess,sys,time
ROOT=pathlib.Path(subprocess.run(["git","rev-parse","--show-toplevel"],capture_output=True,text=True).stdout.strip() or ".").resolve()
IDLE=900; WHOLE=120; ROOM=70; LEAST=10; ENDED="the language server ended, ask again"
def tracked(name): return [f for f in subprocess.run(["git","ls-files","--",name,f"*/{name}"],cwd=ROOT,capture_output=True,text=True).stdout.split("\n") if f]
def cargo_projects():
    """Nothing when the top folder has a Cargo.toml: the server finds it. Else the workspaces below it, or the crates when there is no workspace."""
    if (ROOT/"Cargo.toml").exists(): return {}
    all_=tracked("Cargo.toml"); spaces=[f for f in all_ if "[workspace" in (ROOT/f).read_text()]
    return {"linkedProjects":[str(ROOT/f) for f in spaces or all_]}
def tsc():
    """The compiler of the first package that has one. Its folder is where the server searches for the project."""
    found=[ROOT/os.path.dirname(f)/"node_modules/.bin/tsc" for f in sorted(tracked("package.json"),key=lambda f:f.count("/"))]
    return next((str(f) for f in found if f.exists()),"tsc")
LANG={"rust":{"cmd":lambda:["rust-analyzer"],"id":"rust","init":lambda:{**cargo_projects(),"numThreads":4,"checkOnSave":False,"cachePriming":{"enable":False},"files":{"watcher":"server"},"cargo":{"buildScripts":{"enable":False}},"procMacro":{"enable":False},"workspace":{"symbol":{"search":{"kind":"all_symbols","limit":400}}}}},
      "ts":{"cmd":lambda:[tsc(),"--lsp","--stdio"],"id":"typescriptreact","init":dict}}
lang_of=lambda f:"rust" if f.endswith(".rs") else "ts"
sock=lambda l:f"/tmp/look-{l}-"+hashlib.sha1(str(ROOT).encode()).hexdigest()[:12]

class Server:
    """The connection to one language server: ask() waits for the answer to one question."""
    def __init__(s,lang):
        c=LANG[lang]; s.lang=lang; s.n=0; s.quiet=lang!="rust"; s.opened={}
        s.p=subprocess.Popen(c["cmd"](),cwd=ROOT,stdin=subprocess.PIPE,stdout=subprocess.PIPE,stderr=open(sock(lang)+".log","a"))
        s.ask("initialize",{"processId":os.getpid(),"rootUri":ROOT.as_uri(),"workspaceFolders":[{"uri":ROOT.as_uri(),"name":"root"}],"initializationOptions":c["init"](),"capabilities":{"experimental":{"serverStatusNotification":True},"textDocument":{"documentSymbol":{"hierarchicalDocumentSymbolSupport":True}},"workspace":{"symbol":{}}}})
        s.tell("initialized",{})
        while not s.quiet: s.read()
    def send(s,m): b=json.dumps({"jsonrpc":"2.0",**m}).encode(); s.p.stdin.write(b"Content-Length: %d\r\n\r\n"%len(b)+b); s.p.stdin.flush()
    def tell(s,method,params): s.send({"method":method,"params":params})
    def read(s):
        size=0
        while (l:=s.p.stdout.readline().strip()):
            if l.lower().startswith(b"content-length"): size=int(l.split(b":")[1])
        if not size: raise EOFError
        m=json.loads(s.p.stdout.read(size))
        if m.get("method")=="experimental/serverStatus" and m["params"].get("quiescent"): s.quiet=True
        if "id" in m and "method" in m: s.send({"id":m["id"],"result":[{}]*len(m["params"]["items"]) if m["method"]=="workspace/configuration" else None})
        return m
    def ask(s,method,params):
        s.n+=1; me=s.n; s.send({"id":me,"method":method,"params":params})
        while True:
            m=s.read()
            if m.get("id")==me and "method" not in m: return m.get("result")
    def open(s,path):
        """TypeScript answers only for open files, so it gets the text of now."""
        uri=(ROOT/path).as_uri(); text=(ROOT/path).read_text()
        if s.lang=="ts" and s.opened.get(uri)!=text:
            if uri in s.opened: s.tell("textDocument/didClose",{"textDocument":{"uri":uri}})
            s.tell("textDocument/didOpen",{"textDocument":{"uri":uri,"languageId":"typescriptreact" if path.endswith("x") else "typescript","version":1,"text":text}}); s.opened[uri]=text
        return uri
    def symbols(s,path): return s.ask("textDocument/documentSymbol",{"textDocument":{"uri":s.open(path)}}) or []

# ---- the forms of the code, from ast-grep: no server, and the same speed on a busy computer
DEFS={"rust":["function_item","function_signature_item","struct_item","enum_item","union_item","trait_item","impl_item","const_item","static_item","type_item","mod_item","macro_definition"],
      "ts":["function_declaration","class_declaration","method_definition","interface_declaration","type_alias_declaration","enum_declaration","variable_declarator"]}
NAMES={"rust":["identifier","type_identifier","field_identifier","shorthand_field_identifier"],"ts":["identifier","type_identifier","property_identifier","shorthand_property_identifier","shorthand_property_identifier_pattern"]}
TEST={"all":[{"kind":"call_expression"},{"has":{"field":"function","regex":r"^(test|describe|it)(\.\w+)*$"}}]}
def scan(lang,rule,paths):
    """Each match as (file, first line, last line, text). The folders of the checkout, or some files. TypeScript has a second grammar for .tsx."""
    rules="\n---\n".join(json.dumps({"id":g,"language":g,"rule":rule}) for g in (["Rust"] if lang=="rust" else ["TypeScript","Tsx"]))
    tool=next((str(t) for t in [ROOT/"node_modules/.bin/ast-grep"] if t.exists()),"ast-grep")
    out=subprocess.run([tool,"scan","--inline-rules",rules,"--json=stream",*paths],cwd=ROOT,capture_output=True,text=True)
    if out.returncode and not out.stdout and out.stderr.strip(): sys.exit(out.stderr.strip()[:600])
    for l in out.stdout.splitlines():
        m=json.loads(l); yield m["file"].removeprefix("./"),m["range"]["start"]["line"]+1,m["range"]["end"]["line"]+1,m["text"]
def name_of(text):
    head=text.split("\n",1)[0]
    if m:=re.match(r"(?:unsafe )?impl\b(.*?)(?:\{|$)",head): return "impl "+re.sub(r"^\s*<[^>]*>\s*","",m[1]).strip()
    if m:=re.match(r"(?:test|describe|it)[\w.]*\(\s*([\"'`].*)",text,re.S): return "test "+m[1].split("\n")[0][:150]
    if m:=re.search(r"\b(?:fn|struct|enum|union|trait|const|static|type|mod|macro_rules!|function\*?|class|interface)\s+(?:mut\s+)?(?!(?:fn|unsafe|async|extern)\b)([A-Za-z_$][\w$]*)",head): return m[1]
    m=re.match(r"(?:(?:async|get|set|static|private|public|readonly)\s+)*([A-Za-z_$][\w$]*)",head); return m[1] if m else head[:60]
def definitions(lang,paths):
    """The definitions of each file in their order, each with the names of the ones around it."""
    files={}
    for f,a,b,t in scan(lang,{"any":[{"kind":k} for k in DEFS[lang]]+([TEST] if lang=="ts" else [])},paths): files.setdefault(f,[]).append((a,b,name_of(t)))
    for f,list_ in files.items():
        around=[]; list_.sort(key=lambda x:(x[0],-x[1])); out=[]
        for a,b,n in list_:
            while around and around[-1][1]<a: around.pop()
            out.append((a,b,n,[x[2] for x in around])); around.append((a,b,n))
        files[f]=out
    return dict(sorted(files.items())) # ast-grep gives the files in any order
def outline(file):
    return "\n".join(f"{'  '*min(len(o),3)}{a}-{b} {n}" for a,b,n,o in definitions(lang_of(file),[file]).get(file,[]) if not o or (len(o)==1 and b>a) or n.startswith("test "))
def places(lang,name,file):
    """The definitions with this name. `Type::name` must be inside something that names Type. ast-grep reads only the files with the word."""
    of,_,name=name.rpartition("::"); files=[file] if file else words(lang,name)
    return [(f,a,b) for f,list_ in definitions(lang,files).items() for a,b,n,o in list_ if n==name and (not of or any(re.search(rf"\b{re.escape(of)}\b",x) for x in o))] if files else []
def words(lang,name):
    return subprocess.run(["git","grep","-lwF","--untracked","-e",name,"--",*(["*.rs"] if lang=="rust" else ["*.ts","*.tsx"])],cwd=ROOT,capture_output=True,text=True).stdout.splitlines()
def fold(file,a,b):
    """The lines a to b of a file as (text, whether it has folds). A long text keeps its outer lines and the head of each function:
    the deepest lines go first, until the rest has room. What is left is never less than the outermost lines.
    A short block stays, because one more question costs an agent more than its lines."""
    lines=(ROOT/file).read_text().split("\n"); b=min(b,len(lines)); part=range(a-1,b)
    if len(part)<=WHOLE: return "\n".join(lines[a-1:b]),False
    deep=lambda i:len(lines[i])-len(lines[i].lstrip()); heads=set()
    for x,y,_,_ in definitions(lang_of(file),[file]).get(file,[]) if is_file(file) else []:
        heads|=set(range(x-1,next((i+1 for i in range(x-1,y) if re.search(r"[{;]\s*$",lines[i])),x)))
    for level in sorted({deep(i) for i in part if lines[i].strip()},reverse=True):
        out=[]; hidden=[]
        def close():
            if len(hidden)>=LEAST: out.append(" "*min(deep(i) for i in hidden if lines[i].strip())+f"... {len(hidden)} lines, {hidden[0]+1}-{hidden[-1]+1}")
            else: out.extend(lines[i] for i in hidden)
            hidden.clear()
        for i in part:
            if i not in heads and (deep(i)>level if lines[i].strip() else hidden): hidden.append(i)
            else: close(); out.append(lines[i])
        close()
        if len(out)<=ROOM: break
    return "\n".join(out),len(out)<len(part)
def show(names,file):
    out=[]
    for name in names:
        hits=next((h for l in ([lang_of(file)] if file else LANG) if (h:=places(l,name,file))),[])
        if not hits: out.append(f"no definition of {name}")
        for f,a,b in hits[:4]:
            lines=(ROOT/f).read_text().split("\n")
            while a>1 and re.match(r"\s*(///|//!|#\[|\*|/\*\*)",lines[a-2]): a-=1
            out.append(f"{f}:{a}-{b}\n"+fold(f,a,b)[0])
        if len(hits)>4: out.append(f"{name} is also in "+", ".join(f"{f}:{a}" for f,a,_ in hits[4:]))
    return "\n\n".join(out)
def grouped(lang,name,by):
    """The lines of each file, with the smallest function around each."""
    defs=definitions(lang,sorted(by)) if by else {}; out=[]
    for f in sorted(by):
        around={}
        for l in sorted(by[f]):
            inside=[(b-a,n) for a,b,n,_ in defs.get(f,[]) if a<=l<=b and n!=name and not n.startswith("impl ")]; around.setdefault(min(inside)[1][:70] if inside else "-",[]).append(l)
        out.append(f+"  "+"; ".join(f"{n}: {','.join(map(str,v))}" for n,v in around.items()))
    return f"{name}, {sum(map(len,by.values()))} lines in {len(by)} files\n"+"\n".join(out)
def uses(lang,name,file):
    short=name.rpartition("::")[2]; files=words(lang,short); by={}
    for f,a,_,_ in scan(lang,{"any":[{"kind":k,"regex":f"^{re.escape(short)}$"} for k in NAMES[lang]]},files) if files else []: by.setdefault(f,set()).add(a)
    made=places(lang,short,None); note=f"{len(made)} definitions have this name: "+", ".join(f"{f}:{a}" for f,a,_ in made[:8])+". Use --exact NAME FILE for one of them.\n" if len(made)>1 else ""
    return note+grouped(lang,short,by)

RESULT=r"\s*test result:|\s+\d+ (passed|failed|flaky|did not run)\b|\s*Summary \[|ℹ (pass|fail) \d"
FAULT=r"\s+\d+\) \[|error(\[|:)|thread .* panicked at|\S+\(\d+,\d+\): error |✖ "
def failures(text):
    """Each fault of a log with the 12 lines after it, one time, and the result lines."""
    out=[]; left=0; new=True
    for l in text.split("\n"):
        if re.match(RESULT,l): left=0; out.append(l)
        elif re.match(FAULT,l): new=l not in out; left=12; out+=[l] if new else []
        elif left and l.strip():
            if re.match(r"\s*(note: run with|at .*node_modules|stack backtrace)|test .* \.\.\. ",l): left=0; continue
            left-=1; out+=[l] if new else []
    return "\n".join(out)

# ---- the hook: an agent that reads code by lines gets the same folds
CODE=r"\.(rs|tsx?|mjs|js)$"
def ranges(command,cwd):
    """The code that a shell command prints as (file, first line, last line). A file in a variable or a pipe after the command gives none that the answer has."""
    for part in re.split(r"&&|;(?![^']*'\s)|\n|\|",command):
        try: words=shlex.split(part)
        except ValueError: continue
        if words[:1]==["cd"] and len(words)>1: cwd=os.path.join(cwd,words[1])
        files=[os.path.join(cwd,w) for w in words[1:] if re.search(CODE,w)]
        if words[:1]==["cat"]: yield from ((f,1,10**6) for f in files)
        if words[:2]==["sed","-n"]: yield from ((f,int(a),int(b)) for f in files[:1] for a,b in re.findall(r"(\d+),(\d+)p",words[2]))
def folded(text,file,a,b):
    """`text` with folds in the place of these lines of the file, when it has them."""
    if not os.path.isfile(file): return text
    lines=pathlib.Path(file).read_text().split("\n")[a-1:b]; full="\n".join(lines).rstrip("\n")
    if len(lines)<=WHOLE or full not in text: return text
    new,smaller=fold(file,a,b); return text.replace(full,new.rstrip("\n"),1) if smaller else text
def hook():
    asked=json.load(sys.stdin); to,answer=asked["tool_input"],asked["tool_response"]
    if not isinstance(answer,dict): return
    if asked["tool_name"]=="Read":
        of=answer.get("file") or {}; a=of.get("startLine",1); file=to.get("file_path","")
        if not re.search(CODE,file) or "content" not in of: return
        new=folded(of["content"],file,a,a+of.get("numLines",0)-1); same=new==of["content"]; answer={**answer,"file":{**of,"content":new}}
    else:
        old=new=answer.get("stdout") or ""
        for each in ranges(to.get("command",""),asked.get("cwd",".")): new=folded(new,*each)
        same=new==old; answer={**answer,"stdout":new}
    if not same: print(json.dumps({"hookSpecificOutput":{"hookEventName":"PostToolUse","updatedToolOutput":answer}}))

# ---- the language server, only for --exact
def flat(list_):
    for x in list_: yield x; yield from flat(x.get("children") or [])
rel=lambda uri:uri.replace(ROOT.as_uri()+"/","").replace("%2B","+")
def exact(lang,name,file):
    made=places(lang,name,file)
    if not made: return f"no definition of {name}"
    if len(made)>1: return "several definitions, name the file or Type::name: "+", ".join(f"{f}:{a}" for f,a,_ in made)
    return ask(lang,name.rpartition("::")[2],*made[0][:2])
def answer(s,short,f,a):
    """The uses of the definition that starts on line `a` of file `f`."""
    hit=next(x for x in flat(s.symbols(f)) if x["name"].split("(")[0]==short and x["selectionRange"]["start"]["line"]+1>=a)
    by={}
    for r in s.ask("textDocument/references",{"textDocument":{"uri":s.open(f)},"position":hit["selectionRange"]["start"],"context":{"includeDeclaration":False}}) or []: by.setdefault(rel(r["uri"]),set()).add(r["range"]["start"]["line"]+1)
    return grouped(s.lang,short,by)

def lock(lang):
    """The log of the server, when there is no server. The process that serves has the lock on it from its start to its end."""
    log=open(sock(lang)+".log","a+")
    try: fcntl.flock(log,fcntl.LOCK_EX|fcntl.LOCK_NB); return log
    except BlockingIOError: log.close()

def serve(lang):
    path=sock(lang)
    try: server=Server(lang)
    except (EOFError,OSError) as e:
        with open(path+".log","a") as log: log.write(f"\nthe server of {lang} did not start: {e!r}\n")
        return
    os.truncate(path+".log",0) # what a good start said is no reason for an end
    if os.path.exists(path): os.unlink(path)
    l=socket.socket(socket.AF_UNIX); l.bind(path); l.listen(8)
    try:
        while select.select([l],[],[],IDLE)[0]:
            c,_=l.accept()
            with c:
                try:
                    question=json.loads(c.makefile().readline())
                    try: a=answer(server,*question)
                    except (EOFError,BrokenPipeError): break # the caller hears that the server ended
                    except Exception as e: a=f"error: {e!r}"
                    c.sendall(a.encode())
                except (OSError,ValueError): pass # the caller ended before its answer: the next one still gets his
    finally: os.unlink(path); server.p.kill()

def ask(lang,*question):
    """The answer of the server. The first caller starts it, and gives it the lock: 2 callers at the same time start one server."""
    waited=False
    while (c:=socket.socket(socket.AF_UNIX)).connect_ex(sock(lang)):
        if log:=lock(lang):
            with log:
                if waited: log.seek(0); text=[x for x in log.read().split("\n") if x.strip()]; return "\n".join(text[:3]+text[3:][-1:]) or ENDED
                log.truncate(0)
                subprocess.Popen([sys.executable,os.path.abspath(__file__),"serve",str(ROOT),lang],cwd=ROOT,stdin=subprocess.DEVNULL,stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL,start_new_session=True,pass_fds=[log.fileno()])
        waited=True; time.sleep(.05)
    try: c.sendall((json.dumps(question)+"\n").encode()); return b"".join(iter(lambda:c.recv(65536),b"")).decode() or ENDED
    except OSError: return ENDED

def stop(lang):
    """Ends the server and its language server, which is in the same process group, also in the middle of their start."""
    for pid in subprocess.run(["pgrep","-f",f"look.py serve {re.escape(str(ROOT))} {lang}$"],capture_output=True,text=True).stdout.split(): os.killpg(int(pid),signal.SIGTERM)
    while not (log:=lock(lang)): time.sleep(.01)
    with log: [os.unlink(f) for f in (sock(lang),log.name) if os.path.exists(f)]

is_file=lambda x:bool(re.search(r"\.(rs|tsx?)$",x))
if __name__=="__main__":
    v,*a=sys.argv[1:] or ["help"]
    if v=="hook": sys.exit(hook())
    if v=="log": sys.exit(print("\n".join(failures(pathlib.Path(f).read_text(errors="replace")) for f in a)))
    if v=="read" and a: sys.exit(print(fold(os.path.relpath(pathlib.Path(a[0]).resolve(),ROOT),*map(int,(a[1:] or ["1-1000000"])[0].split("-")))[0].rstrip("\n")))
    by_type="--exact" in a; a=[x for x in a if x!="--exact"]
    a=[os.path.relpath(pathlib.Path(x).resolve(),ROOT) if is_file(x) else x for x in a]; file=a[-1] if a and is_file(a[-1]) else None; names=[x for x in a if not is_file(x)]
    if gone:=[x for x in a if is_file(x) and not (ROOT/x).exists()]: sys.exit("no such file: "+", ".join(gone))
    if v=="serve": serve(sys.argv[3])
    elif v=="stop": [stop(l) for l in LANG]
    elif v=="outline" and a: print("\n\n".join((f"{f}\n" if len(a)>1 else "")+outline(f) for f in a))
    elif v=="show" and names: print(show(names,file))
    elif v=="uses" and names:
        lang=lang_of(file) if file else next((l for l in LANG if places(l,names[0],None)),"rust")
        print(exact(lang,names[0],file) if by_type else uses(lang,names[0],file))
    else: print(__doc__)
