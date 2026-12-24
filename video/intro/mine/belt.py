"""Scene 2, the loading belt (11 s, one shot). belt.py build | render A B STEP W H SPP"""
import sys,os; src=open('mine.py').read(); exec(src[:src.index("if __name__")]); from motion import *
T2=2*PI
def gz(x,y):
    p=V((x,y,0)); z=.22*MN.fractal(p*.09,1,2,5)+.07*MN.fractal(p*.9,1,2,5)
    for ty in(-3.4,3.4): z-=.09*math.exp(-((y-ty)/.8)**2)
    if abs(y)<6: z*=.45
    r=math.hypot(x,y); z+=26*ease(88,150,r+10*MN.noise(p*.02))*(1+.35*MN.fractal(p*.03,1,2,5))
    for a,b,rr,hh in((-8,-13,4.5,1.0),(12,17,6,1.6),(-34,16,10,3.6),(-58,-14,12,4.)):
        d=math.hypot(x-a,y-b)/rr
        if d<1: z+=hh*(1-d*d)**1.5*(1+.4*MN.fractal(p*.8,1,2,4))
    return z
def key(o,f,**k):
    for a,v in k.items(): setattr(o,a,v); o.keyframe_insert(a,frame=f)
def heapmesh(r,hh,n,name,m,loc,amp=.25,fq=1.4):
    bm=bmesh.new(); bmesh.ops.create_circle(bm,cap_ends=False,segments=8,radius=.001); bm.free(); bm=bmesh.new(); rg=[]; N_=int(n*2.2)
    for j in range(n+1):
        q=j/n; rg.append([bm.verts.new((r*q*math.cos(i/N_*T2),r*q*math.sin(i/N_*T2),0)) for i in range(N_)])
    for j in range(n+1):
        for i,v in enumerate(rg[j]): q=j/n; d=V((v.co.x+loc[0],v.co.y+loc[1],0)); v.co.x*=1+.10*MN.noise(d*.12); v.co.y*=1+.10*MN.noise(d*.12+V((9,0,0))); v.co.z=hh*(1-q)-.18*hh*math.exp(-(q*7)**2)*.5+amp*MN.fractal(d*fq,1,2,5)
    for j in range(n):
        for i in range(N_): bm.faces.new((rg[j][i],rg[j+1][i],rg[j+1][(i+1)%N_],rg[j][(i+1)%N_]))
    bmesh.ops.remove_doubles(bm,verts=bm.verts,dist=.0005); bmesh.ops.recalc_face_normals(bm,faces=bm.faces); return fin(bm,name,m,None,loc)
def conveyor(): # head pulley above the truck, belt climbs from the stock heap behind
    g=empty('conv'); A,B=V((-2.2,62,2.2)),V((-2.2,3.0,14.6)); d=(B-A).normalized(); up=V((1,0,0)).cross(d).normalized(); L=(B-A).length; at=lambda s,x=0,u=0: A+d*s+V((x,0,0))+up*u
    for x in(-1.35,1.35):
        for u in(-1.5,.25): rod(g,YD,at(4,x,u),at(L-.3,x,u),.13,10)
        n=26
        for i in range(n+1): s=4+(L-4.4)*i/n; rod(g,YD,at(s,x,-1.5),at(s,x,.25),.06,8); i<n and rod(g,YD,at(s,x,-1.5 if i%2 else .25),at(s+(L-4.4)/n,x,.25 if i%2 else -1.5),.055,8)
        # walkway rail
        rod(g,YE,at(4,x*1.75,1.35),at(L-.5,x*1.75,1.35),.035,8); [rod(g,YE,at(4+(L-5)*i/22,x*1.75,.1),at(4+(L-5)*i/22,x*1.75,1.35),.03,6) for i in range(23)]
    for i in range(27): s=4+(L-4.4)*i/26; rod(g,GR,at(s,-1.35,-1.5),at(s,1.35,-1.5),.05,6)
    def slab(m,s0,s1,x,u,w,t):
        o=bx(g,m,0,0,0,w,s1-s0,t,r=.01); o.location=at((s0+s1)/2,x,u); o.rotation_euler=(math.atan2(d.z,d.y),0,0); return o
    slab(RU,1,L,0,.52,1.5,.05); [setattr(slab(RU,1,L,q*.98,.68,.62,.05),'rotation_euler',(math.atan2(d.z,d.y),-q*.5*1.0,0)) for q in(-1,1)]; slab(RU,1,L,0,-.62,1.9,.05)
    [slab(GR,4,L-1.5,q*2.0,.05,.85,.05) for q in(-1,1)]
    for i in range(40): c=at(2+(L-3)*i/40,0,.42); rod(g,GR,c-V((.8,0,0)),c+V((.8,0,0)),.09,10)
    cy(g,WORN,*at(L,0,-.05),.58,2.2,'x',32); cy(g,GR,*at(L,1.9,-.05),.34,1.3,'x',24); bx(g,YE,*at(L-.2,2.7,-.05),.9,1.1,1.0,r=.05)
    [bx(g,YE,*at(L-1.0,q*1.42,.5),.08,2.6,1.6,rx=math.atan2(d.z,d.y)) for q in(-1,1)]
    for y,sp in((10.5,2.6),(30,2.2),(46,1.8)): # legs
        s=(A.y-y)/abs(d.y); top=at(s,0,-1.55); z0=gz(-2.2,y)
        for q in(-1,1): rod(g,YD,V((-2.2+q*sp,y,z0-.2)),V((-2.2+q*1.3,y,top.z)),.20,14); bx(g,GR,-2.2+q*sp,y,z0+.1,1.4,1.4,.5,r=.03)
        [rod(g,YD,V((-2.2-sp*(1-k)-1.3*k,y,z0+(top.z-z0)*k)),V((-2.2+sp*(1-k2)+1.3*k2,y,z0+(top.z-z0)*k2)),.075,8) for k,k2 in((.1,.5),(.5,.1),(.5,.9),(.9,.5))]
        rod(g,YD,V((-2.2-sp*.5-.65,y,z0+(top.z-z0)*.5)),V((-2.2+sp*.5+.65,y,z0+(top.z-z0)*.5)),.09,8)
    return at,L,d,up
def build2():
    global random
    random.seed(5); g_=src[src.index('def ground():'):src.index('def imp(n):')].replace('ax(-95,90,-22,16,.12,3.)','ax(-210,130,-16,33,.14,4.5)').replace('ax(-36,85,-23,8,.12,3.)','ax(-120,210,-17,9,.14,4.5)'); exec(g_,globals()); ground()
    bl=[m for n in('02','03','04','05','06') for m in imp('namaqualand_boulder_'+n)]; sm=imp('rock_07')+imp('rock_09')+bl; cl=imp('namaqualand_cliff_02'); siz={m.name:max((max(v.co[i] for v in m.vertices)-min(v.co[i] for v in m.vertices)) for i in range(3)) for m in sm}
    for i in range(4200):
        x,y=(random.uniform(-14,32),random.uniform(-16,9)) if i<3300 else (random.uniform(-60,34),random.uniform(-30,45)); s=.03+.28*random.random()**6
        if abs(y)<4.6 and s>.10: continue
        m=random.choice(sm); put(m,(x,y,gz(x,y)+s*.12),s/siz[m.name])
    for x,y,s in((9,-8.6,.7),(13.5,-9.2,.45),(4,-9.5,1.1),(-9,-11,1.5),(-12,-9.5,.9),(9,11,1.6),(-10,10,1.3)): m=random.choice(bl); put(m,(x,y,gz(x,y)+s*.2),s/siz[m.name])
    for r,(R_,z0,sc) in enumerate(((92,2.5,2.2),(118,17,2.6))): # quarry face in an arc behind
        for i in range(15): a=math.radians(80+i*10.5+r*4); put(cl[0],(R_*math.cos(a),R_*math.sin(a),z0+3.*sc),(sc,sc,sc*random.uniform(.95,1.3)),(0,0,a-PI/2+random.uniform(-.12,.12)))
    sk=scan('stock','quarry_wall_02',.22,(1.0,.88,.78,1),nstr=1.6)
    for x,y,r,hh in((-2.2,68,19,11),(-34,58,17,9.5),(-62,38,18,10),(30,72,18,10)): heapmesh(r,hh,70,'stock',sk,(x,y,gz(x,y)-.4),.35,.8)
    ob=[]
    for X in(x1,x2):
        t=empty('truck',None,(X(0),0,.02),UP); truck(t); wh=[o for o in t.children if o.name.startswith('wheel')]; a0=[o.rotation_euler.z for o in wh]; mv=empty('load',None,(X(0),0,0)); ob.append(mv)
        for f in range(0,FN+2):
            v=(X(f+1)-X(f))*24; ac=(X(f+1)-2*X(f)+X(f-1))*576; bob=.018*min(1,v/3)*MN.noise(V((f*.16,X(0),0)))*2; pit=-.004*ac+.006*min(1,v/3)*MN.noise(V((f*.11,X(0)+4,0)))
            key(t,f,location=(X(f),0,.02+bob),rotation_euler=(PI/2,-0.0,0)); t.rotation_euler=Euler((PI/2,0,0)); t.rotation_mode='QUATERNION'; key(t,f,rotation_quaternion=(Euler((0,pit,0)).to_quaternion()@Euler((PI/2,0,0)).to_quaternion())); mv.rotation_mode='QUATERNION'; key(mv,f,location=(X(f),0,bob),rotation_quaternion=Euler((0,pit,0)).to_quaternion())
            for o,a in zip(wh,a0): key(o,f,rotation_euler=(0,0,a-(X(f)-X(0))/1.95))
    at,L,d,up=conveyor()
    # ---- rock on the belt, falling, rolling to rest on the growing heap
    ld=ob[0]; TB=-2.2; vb=2.4; head=at(L,0,.62); E0,E1=-150,int(24*3.05); apex=lambda f: 6.3+3.3*ease(-130,100,f)**.9
    inner=scan('fill','quarry_wall_02',.45,(.95,.84,.74,1),nstr=1.8); fl=heapmesh(4.6,2.85,40,'fill',inner,(TB,.1,0),.22,1.6); fl.parent=ld; fl.scale=(.98,.80,1)
    for f in range(0,110,2): key(fl,f,location=(TB,.1,apex(f)-3.02))
    n=0
    def rest(r,a,f): return V((TB+r*math.cos(a)*1.0,.1+r*math.sin(a)*.82,apex(f)-.62*r+.02))
    for i in range(420):
        s=.14+.42*random.random()**2.4; r=4.4*math.sqrt(random.random()); a=random.uniform(0,T2); p=rest(r,a,0); m=random.choice(bl); o=put(m,p,s/siz[m.name]); o.parent=ld
    fe=E0
    while fe<E1:
        fe+=1/13; s=.08+.46*random.random()**2.3; m=random.choice(bl); o=put(m,(0,0,0),s/siz[m.name]); o.rotation_mode='QUATERNION'; o.parent=ld; u=random.gauss(0,.42); u=max(-.95,min(.95,u)); up_=.02+s*.35+abs(u)*.18+random.uniform(0,.22); q0=o.rotation_euler.to_quaternion() if o.rotation_mode!='QUATERNION' else Euler([random.uniform(0,6) for _ in range(3)]).to_quaternion(); ax_=V((random.gauss(0,1),random.gauss(0,1),random.gauss(0,1))).normalized(); wv=random.uniform(1,6)
        v0=V((random.gauss(0,.22),-vb+random.gauss(0,.18),-.1+random.gauss(0,.2))); p0=at(L,u,.5+up_)+V((0,-.25,0)); fb=int(max(0,fe-(L-2)/vb*24)); r=min(4.3,abs(random.gauss(0,2.1))); a=random.uniform(0,T2)
        # time until it meets the heap
        tl=0
        while True:
            tl+=1/48; p=p0+v0*tl+V((0,0,-4.9*tl*tl)); rr=math.hypot(p.x-TB,(p.y-.1)/.82); ff=fe+tl*24
            if p.z<apex(ff)-.62*rr+.1 or tl>3: break
        land=fe+tl*24; roll=14+r*5; F2=int(land+roll)+1
        if F2<0: r2=rest(r,a,0); o.location=r2; o.rotation_quaternion=q0; continue
        for f in range(0,min(FN,F2)+1):
            if f<fe:
                k=(fe-f)/24*vb
                if k>L-2: 
                    if f==0 or f%12: pass
                pos=at(max(1.5,L-k),u,.5+up_)+V((0,-.25*max(0,1-k),0)); qq=q0
                if f>0 and f<fe-2 and f%8: continue
            elif f<land: t=(f-fe)/24; pos=p0+v0*t+V((0,0,-4.9*t*t)); qq=q0@Matrix.Rotation(wv*t,3,ax_).to_quaternion()
            else:
                w=min(1,(f-land)/roll); w=1-(1-w)**2; pl=p0+v0*tl+V((0,0,-4.9*tl*tl)); e=rest(r,a,land+roll); pos=pl.lerp(e,w); pos.z=max(pos.z,apex(f)-.62*math.hypot(pos.x-TB,(pos.y-.1)/.82)+.02)+.18*abs(math.sin(w*PI*2.5))*(1-w); qq=q0@Matrix.Rotation(wv*tl+3.5*w*r*.6,3,ax_).to_quaternion()
            key(o,f,location=pos,rotation_quaternion=qq)
        for l in o.animation_data.action.layers:
            for st in l.strips:
                for cb in st.channelbags:
                    for fc in cb.fcurves:
                        for kp in fc.keyframe_points: kp.interpolation='LINEAR'
        n+=1
    print('moving rocks',n,flush=True)
    k=src.index("    w=bpy.data.worlds.new('w')"); e=src.index("    c=bpy.data.cameras.new('cam')"); exec('if 1:\n'+src[k:e],globals())
    c=bpy.data.cameras.new('cam'); cam=bpy.data.objects.new('cam',c); link(cam); S.camera=cam; c.lens=28; c.clip_end=900; c.dof.use_dof=True; c.dof.aperture_fstop=1.4; cam.rotation_mode='QUATERNION'
    for f in range(0,FN+2):
        sh=1+2.2*math.exp(-((f/24-8.1)/.7)**2); nz=lambda s,a: a*sh*(MN.noise(V((f*.035,s,0)))+.35*MN.noise(V((f*.16,s+5,0)))); u=ease(0,264,f); q=ease(20,170,f); p=V((13.5+10.5*q,-21.5+11.2*q,3.0-.8*q+.4*u))+V((nz(1,.05),nz(2,.05),nz(3,.04))); w=ease(125,205,f); tg=V((-3.2,.4,6.9)).lerp(V((-1.5,.6,6.0)),q).lerp(V((-9,.5,5.)),w)+V((nz(7,.14),nz(8,.14),nz(9,.12)))
        key(cam,f,location=p,rotation_quaternion=(tg-p).to_track_quat('-Z','Y')); foc=min(25,math.dist(p,(x1(f)+4,0,3))) if f<190 else 40; c.dof.focus_distance=max(8,foc); c.dof.keyframe_insert('focus_distance',frame=f)
    v=bpy.data.volumes.new('dust'); v.filepath=f'{HERE}/bsm/d_0001.vdb'; v.is_sequence=True; v.frame_duration=FN; v.frame_start=1; v.frame_offset=0; o=bpy.data.objects.new('dust',v); link(o)
    s=N('dust'); a=s.n('Attribute',attribute_name='density'); vs=s.n('VolumePrincipled',Color=(.90,.78,.64,1),Anisotropy=.3); vs.inputs['Density Attribute'].default_value=''; s.set(vs.inputs['Density'],s.ma('MULTIPLY',a.outputs['Fac'],.55)); s.t.links.new(vs.outputs[0],s.out.inputs[1]); v.materials.append(s.m)
    S.frame_end=FN; bpy.ops.wm.save_as_mainfile(filepath=f'{HERE}/belt.blend'); print('saved',flush=True)
if sys.argv[1]=='build': build2()
else:
    bpy.ops.wm.open_mainfile(filepath=f'{HERE}/belt.blend'); a,b,st,w,h,sp=map(int,sys.argv[2:8]); S=setup(w,h,sp); S.cycles.max_bounces=3; S.cycles.diffuse_bounces=2
    for f in range(a,b+1,st):
        if os.path.exists(f'{HERE}/br/{f:04d}.png'): continue # already made
        S.frame_set(f); S.render.filepath=f'{HERE}/br/{f:04d}.png'; bpy.ops.render.render(write_still=True)
