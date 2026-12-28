import subprocess,sys
g=lambda *a:subprocess.run(['git',*a],capture_output=True,text=True)
tip=g('rev-parse','main').stdout.strip()
def step(prev,to,msg):
    global tip
    r=g('merge-tree','--write-tree',f'--merge-base={prev}',tip,to)
    if r.returncode: print('CONFLICT',msg,r.stdout); sys.exit(1)
    tree=r.stdout.split()[0]
    if tree==g('rev-parse',tip+'^{tree}').stdout.strip(): print('empty',msg); return
    tip=g('commit-tree',tree,'-p',tip,'-m',msg).stdout.strip(); print(tip[:8],msg[:110])
S=[line.split('|',2) for line in open(sys.argv[1]).read().strip().split('\n')]
for prev,to,msg in S: step(prev,to,msg)
print(tip); open(sys.argv[1]+'.tip','w').write(tip)
