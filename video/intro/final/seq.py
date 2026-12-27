"""Final render, one share of all film frames: seq.py SHARE OF [scene]   writes $S/out/<scene>/<frame>.png"""
import sys,os,time,json
n,of=int(sys.argv[1]),int(sys.argv[2]); only=sys.argv[3] if len(sys.argv)>3 else None; sys.argv=['x','none']; T0=time.time(); LIMIT=float(os.environ.get('LIMIT_MIN','310'))*60
src=open('mine.py').read(); exec(src[:src.index("if __name__")]); OUT=os.path.abspath('../out')
LOOK='AgX - Base Contrast'
C=[('sign','signB',109,231,64,dict(max_bounces=5),LOOK,.85),('belt','belt',110,212,64,dict(max_bounces=4,diffuse_bounces=3),None,None),('port','harbour',101,182,64,dict(max_bounces=4,diffuse_bounces=3),None,.10),
 ('frost','frost',18,138,64,dict(max_bounces=8,transmission_bounces=7),LOOK,None),('closing','closing2',79,229,64,dict(max_bounces=4,diffuse_bounces=3),None,.15),('chess','chess',8,115,64,{},LOOK,.2)]
k=0
# GAP=<json {scene:[frames]}>: only these frames, dealt out evenly over the shares
GAP=None
if os.environ.get('GAP'):
    G=json.load(open(os.environ['GAP'])); L=[(c[0],f) for c in C for f in G.get(c[0],[])][n::of]; GAP={c[0]:[f for s,f in L if s==c[0]] for c in C}
for name,bl,a,b,sp,cy_,look,ex in C:
    mine=[f for f in range(a,b+1) if (f+k)%of==n]; k+=b-a+1
    if GAP is not None: mine=GAP[name]
    if not mine or (only and name!=only): continue
    bpy.ops.wm.open_mainfile(filepath=os.path.abspath(bl+'.blend')); S=setup(1920,1080,sp); S.cycles.adaptive_threshold=.02
    for q,v in cy_.items(): setattr(S.cycles,q,v)
    if look: S.view_settings.look=look
    if ex is not None: S.view_settings.exposure=ex
    for v in bpy.data.volumes: v.filepath=os.path.abspath('bsm2/d_0001.vdb')
    if name=='belt':
        for q in bpy.data.materials['dust'].node_tree.nodes:
            if q.type=='MATH' and abs(q.inputs[1].default_value-.55)<1e-3: q.inputs[1].default_value=.95; print('dust thicker')
    os.makedirs(f'{OUT}/{name}',exist_ok=True)
    for f in mine:
        p=f'{OUT}/{name}/{f:04d}.png'
        if os.path.exists(p): continue
        if time.time()-T0>LIMIT: print('TIME IS UP',name,f,flush=True); sys.exit(3)
        t=time.time(); S.frame_set(f); S.render.filepath=p; bpy.ops.render.render(write_still=True); print('DONE',name,f,round(time.time()-t),flush=True)
