"""Solve the handshake grip: no finger inside the other hand, finger pads resting on it. writes grip.json"""
import sys; SEED=int(sys.argv[1]); sys.argv=['x','none']; s=open('shake.py').read(); exec(s[:s.index("if __name__=='__main__'")]); from mathutils.bvhtree import BVHTree; from scipy.optimize import least_squares; import json,time
o,A=rig('A'); [setattr(m,'show_viewport',False) for m in o.modifiers if m.type!='ARMATURE']; o.parent=None; A.matrix_world=Matrix.Identity(4); o.matrix_world=Matrix.Identity(4)
me=o.data; fs=me.attributes['.sculpt_face_set']; G={}; faces=[list(p.vertices) for p in me.polygons]
for p in me.polygons: G.setdefault(fs.data[p.index].value,set()).update(p.vertices)
rn=np.array([v.normal for v in me.vertices]); P0=np.array([v.co for v in me.vertices]); pad={k:[i for i in G[k] if rn[i][1]>.55] for k in(3,4,5,11)}; tp=[i for i in G[21] if rn[i][1]>.3]; mids={k:[i for i in G[k] if rn[i][1]>.6] for k in(16,15,14,12)}; palm=[i for i in G[24] if rn[i][1]>.7 and -.10<P0[i][2]<-.035]; low=[i for i in range(len(P0)) if P0[i][2]<.03]
names=['webx','webz','gap','hand']+[f'{f}{k}' for f in('index','middle','ring','pinky') for k in(0,1,2)]+['t0y','t1x','t2x','t3x','t1y','t0x','t2y']
x0=np.array([34,-62,3,30]+[38,40,18, 48,48,24, 54,50,26, 58,50,26]+[4,8,12,12,0,0,4],float); x0=np.array([33.95, -57.89, 7.89, 37.36, 29.55, 30.26, 19.3, 33.99, 53.15, 54.13, 36.57, 61.19, 30.06, 40.57, 64.19, 30.06, 9.01, 17.47, -4.57, 13.52, -10.65, -18.4, 2.5]); lo=np.array([18,-85,-3,12]+[10,10,3]*4+[-14,-25,-5,0,-20,-22,-10],float); hi=np.array([46,-46,10,46]+[85,95,55]*4+[30,35,45,50,40,22,35],float); SP={'index':-4,'middle':-3,'ring':-3,'pinky':-2}
def grip(x):
    d=dict(zip(names,x)); g={'hand':[((0,1,0),18)]}
    for f in SP:
        g[f+'0']=[((0,1,0),SP[f]),((1,0,0),d[f+'0'])]; g[f+'1']=[((1,0,0),d[f+'1'])]; g[f+'2']=[((1,0,0),d[f+'2'])]
    g['thumb0']=[((0,1,0),d['t0y']),((1,0,0),d['t0x'])]; g['thumb1']=[((0,1,0),d['t1y']),((1,0,0),d['t1x'])]; g['thumb2']=[((0,1,0),d['t2y']),((1,0,0),d['t2x'])]; g['thumb3']=[((0,1,0),4),((1,0,0),d['t3x'])]; return g,d
def mat(d):
    bpy.context.view_layer.update(); R=Matrix(((0,0,-1),(0,1,0),(1,0,0))); M=(Matrix.Rotation(math.radians(d['hand']-18),3,'Y')@R).to_4x4(); hb=A.pose.bones['hand']; q=hb.matrix@hb.bone.matrix_local.inverted()@V((d['webx']/1000,.014,d['webz']/1000)); M.translation=-(M.to_3x3()@q)+V((0,-d['gap']/1000,0)); return M
def res(x):
    g,d=grip(x); pose(A,g); M=mat(d); dg=bpy.context.evaluated_depsgraph_get(); m=o.evaluated_get(dg).to_mesh(); n=len(m.vertices); c=np.empty(n*3); m.vertices.foreach_get('co',c); c=c.reshape(-1,3); Mn=np.array(M); a=c@Mn[:3,:3].T+Mn[:3,3]; b=a*np.array([-1,-1,1]); t=BVHTree.FromPolygons([tuple(v) for v in b],faces); sd=np.zeros(n)
    for i in low:
        co,nr,_,dist=t.find_nearest(V(a[i]),.05)
        if co is None: sd[i]=.05
        else: sd[i]=dist if (V(a[i])-co).dot(nr)>0 else -dist
    r=[np.minimum(sd[low]+.0012,0)*1000*1.2]; r+=[[max(0,np.sort(sd[v])[:3].mean()*1000-.8)*3.] for v in pad.values()]; r+=[[max(0,np.sort(sd[v])[:3].mean()*1000-1.5)*1.2] for v in mids.values()]; r+=[[max(0,np.sort(sd[tp])[:3].mean()*1000-.8)*2.5],[max(0,np.sort(sd[palm])[:25].mean()*1000-1.5)*2.]]; r.append([max(0,w-np.mean(a[list(G[k])][:,1])*1000)*1.0 for k,w in((3,16),(4,26),(5,28),(11,26))]); res.tip=[round(np.mean(a[list(G[k])][:,1])*1000) for k in(3,4,5,11)]; r.append((x-x0)/np.array([12,14,6,12]+[14,14,10]*3+[9,9,8]+[16,18,20,22,20,14,18])*1.1); res.sd=sd; return np.concatenate([np.ravel(q) for q in r])
t=time.time(); r=res(x0); print('start cost',(r**2).sum(),'eval',round(time.time()-t,3),'worst mm',res.sd.min()*1000)
rg=np.random.default_rng(SEED); best=None
for k in range(16):
    xs=np.clip(x0+(k>0 or SEED>1)*rg.normal(size=len(x0))*np.array([3,4,1.5,3]+[6]*12+[5]*7),lo+.1,hi-.1)
    try: q_=least_squares(res,xs,bounds=(lo,hi),diff_step=.02,x_scale=np.array([5,6,3,5]+[10]*19,float),max_nfev=40)
    except Exception as e: print(e); continue
    if best is None or q_.cost<best.cost: best=q_; print(k,round(q_.cost*2),flush=True)
q=best; r=res(q.x); print('end cost',(r**2).sum(),'tips',res.tip,'worst mm',res.sd.min()*1000,'n deep',int((res.sd<-.002).sum()),round(time.time()-t),'s'); g,d=grip(q.x); print({k:round(v,1) for k,v in d.items()}); json.dump({'grip':g,'d':d,'M':[list(v) for v in mat(d)]},open(f'gripb_{SEED}.json','w'))
