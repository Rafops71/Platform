import subprocess,sys
S='/tmp/claude-0/s/689472387554/scratchpad/';B=sys.argv[1];M=4*2**20;bad=0
for l in('en','es'):
    F=open(S+f'web/film-{l}.mp4','rb').read();n=len(F)
    for r,w in [(None,F),('bytes=0-1',F[:2]),('bytes=0-',F),(f'bytes={M-5}-{M+5}',F[M-5:M+6]),(f'bytes={M}-{3*M+9}',F[M:3*M+10]),('bytes=-100',F[-100:]),(f'bytes={n-10}-{n+99}',F[-10:]),(f'bytes={n}-',b'')]:
        a=['curl','-s','-D',S+'h.txt','-o',S+'b.bin',B+f'/film-{l}.mp4']+(['--noproxy','*'] if '127' in B else [])+(['-H','Range: '+r] if r else [])
        open(S+'b.bin','wb').close();subprocess.run(a);h=[x for x in open(S+'h.txt').read().lower().splitlines()];st=[x for x in h if x.startswith('http/')][-1].split()[1];b=open(S+'b.bin','rb').read();ok=b==w;bad+=not ok
        print(l,r,st,[x for x in h if x.startswith(('content-range','content-length'))],'SAME' if ok else ('DIFF',len(b),len(w)))
print('BAD',bad)
