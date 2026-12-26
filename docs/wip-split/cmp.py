import json,sys,cv2,numpy as np,difflib
A,B=sys.argv[1:3]; a,b=(json.load(open(f'{x}/dump.json')) for x in (A,B)); n=0;same=0
print('missing/new',sorted(set(a)^set(b)))
for k in sorted(set(a)&set(b)-{'errors'}):
    x,y=(cv2.imread(f'{d}/shots/{k}.png') for d in (A,B)); d=[]
    if x.shape!=y.shape: d.append(f'size {x.shape[:2]}->{y.shape[:2]}')
    else:
        m=np.abs(x.astype(int)-y).max(2)>8
        if m.any(): r=np.where(m.any(1))[0]; c=np.where(m.any(0))[0]; d.append(f'pixels {m.sum()} rows {r[0]}-{r[-1]} cols {c[0]}-{c[-1]}')
    t=[l for l in difflib.unified_diff(a[k]['text'].split('\n'),b[k]['text'].split('\n'),lineterm='',n=0) if l[:1] in '+-' and l[:3] not in('+++','---')]
    o=[]
    for s in set(a[k]['opts'])|set(b[k]['opts']):
        p,q=a[k]['opts'].get(s,[]),b[k]['opts'].get(s,[]); 
        if p!=q: o.append((s,'gone',[i for i in p if i not in q],'new',[i for i in q if i not in p]))
    if d or t or o: n+=1; print('*',k,d,'TEXT',t[:14],'LISTS',o if len(sys.argv)>3 else [i[0] for i in o])
    else: same+=1
print('changed',n,'identical',same,'errors',a['errors'],b['errors'])
