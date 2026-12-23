import bpy,sys,math,random,os
from mathutils import Vector as V, noise
name=sys.argv[1]; Q=sys.argv[2] if len(sys.argv)>2 else 'lo'
H=os.path.dirname(os.path.abspath(__file__)); T=lambda f:H+'/tex/'+f
random.seed(4)
bpy.ops.wm.read_factory_settings(use_empty=True)
S=bpy.context.scene; S.render.engine='CYCLES'; C=S.cycles
C.samples={'lo':20,'hi':48}[Q]; C.use_denoising=True; C.max_bounces=8
S.render.resolution_x,S.render.resolution_y={'lo':(800,450),'hi':(1600,900)}[Q]
S.view_settings.view_transform='AgX'; S.view_settings.look='AgX - Medium High Contrast'
def link(o): S.collection.objects.link(o); return o
def mesh(n,v,f,m=None,uv=None,smooth=False):
    d=bpy.data.meshes.new(n); d.from_pydata(v,[],f)
    if uv:
        l=d.uv_layers.new()
        for p in d.polygons:
            for k,i in enumerate(p.loop_indices): l.data[i].uv=uv(p,k,d.loops[i].vertex_index)
    if smooth: d.polygons.foreach_set('use_smooth',[True]*len(d.polygons))
    d.update(); o=link(bpy.data.objects.new(n,d))
    if m: d.materials.append(m)
    return o
class M:
    def __init__(s,n='m'):
        s.m=bpy.data.materials.new(n); s.m.use_nodes=True; s.t=s.m.node_tree; s.t.nodes.clear(); s.out=s.n('OutputMaterial')
    def n(s,k,**i):
        x=s.t.nodes.new('ShaderNode'+k)
        for a,b in i.items():
            a=a.replace('_',' ')
            if a in x.inputs: s.set(x.inputs[a],b)
            else: setattr(x,a.replace(' ','_'),b)
        return x
    def set(s,i,b):
        if hasattr(b,'is_output'): s.t.links.new(b,i)
        else: i.default_value=b
    def o(s,b,sock='Surface'): s.t.links.new(b.outputs[0],s.out.inputs[sock]); return s.m
    def math(s,op,a,b=0.):
        x=s.n('Math',operation=op); s.set(x.inputs[0],a); s.set(x.inputs[1],b); return x.outputs[0]
    def mix(s,f,a,b,bl='MIX'):
        x=s.n('Mix',data_type='RGBA',blend_type=bl); s.set(x.inputs[0],f); s.set(x.inputs[6],a); s.set(x.inputs[7],b); return x.outputs[2]
    def img(s,f,vec=None,nc=False,box=False):
        x=s.t.nodes.new('ShaderNodeTexImage'); x.image=bpy.data.images.load(T(f),check_existing=True)
        if nc: x.image.colorspace_settings.name='Non-Color'
        if box: x.projection='BOX'; x.projection_blend=.3
        if vec: s.t.links.new(vec,x.inputs[0])
        return x.outputs[0]
def pbr(col=(.8,.8,.8,1),rough=.5,metal=0.,bump=0,scale=10,**k):
    m=M(); b=m.n('BsdfPrincipled'); m.set(b.inputs['Base Color'],col); b.inputs['Roughness'].default_value=rough; b.inputs['Metallic'].default_value=metal
    for a,x in k.items(): b.inputs[a.replace('_',' ')].default_value=x
    if bump:
        nz=m.n('TexNoise',Scale=scale,Detail=8.); c=m.n('TexCoord'); m.t.links.new(c.outputs['Object'],nz.inputs[0])
        bp=m.n('Bump',Strength=bump,Distance=.02); m.t.links.new(nz.outputs[0],bp.inputs['Height']); m.t.links.new(bp.outputs[0],b.inputs['Normal'])
    return m.o(b)
def tex(n,scale,tint=(1,1,1,1),metal=0.,rough=None):
    m=M(); g=m.n('NewGeometry'); mp=m.n('Mapping'); m.t.links.new(g.outputs['Position'],mp.inputs[0]); mp.inputs['Scale'].default_value=(scale,)*3
    v=mp.outputs[0]; b=m.n('BsdfPrincipled'); m.set(b.inputs['Base Color'],m.mix(1.,m.img(n+'_Diffuse.jpg',v,box=True),tint,'MULTIPLY'))
    m.set(b.inputs['Roughness'],m.img(n+'_Rough.jpg',v,True,True) if rough is None else rough); b.inputs['Metallic'].default_value=metal
    bp=m.n('Bump',Strength=.5,Distance=.1); m.t.links.new(m.img(n+'_Diffuse.jpg',v,box=True),bp.inputs['Height']); m.t.links.new(bp.outputs[0],b.inputs['Normal'])
    return m.o(b)
def emit(c,s): m=M(); return m.o(m.n('Emission',Color=c,Strength=s))
def box(c,s,m,r=0,bev=0):
    x,y,z=[a/2 for a in s]; v=[(a,b,d) for a in(-x,x) for b in(-y,y) for d in(-z,z)]
    o=mesh('b',v,[(0,1,3,2),(4,6,7,5),(0,4,5,1),(2,3,7,6),(0,2,6,4),(1,5,7,3)],m); o.location=c; o.rotation_euler[2]=r
    if bev: b=o.modifiers.new('b','BEVEL'); b.width=bev; b.segments=3
    return o
def beam(a,b,w,m):
    a,b=V(a),V(b); o=box((a+b)/2,(w,w,(b-a).length),m); o.rotation_mode='QUATERNION'; o.rotation_quaternion=(b-a).to_track_quat('Z','Y'); return o
def tube(p,r,m,cyc=False,radii=None):
    c=bpy.data.curves.new('c','CURVE'); c.dimensions='3D'; s=c.splines.new('POLY'); s.points.add(len(p)-1)
    for i,q in enumerate(p): s.points[i].co=(*q,1); s.points[i].radius=radii[i] if radii else 1
    s.use_cyclic_u=cyc; c.bevel_depth=r; c.bevel_resolution=3; o=link(bpy.data.objects.new('c',c)); c.materials.append(m); return o
def lathe(pr,m,n=64):
    v=[(r*math.cos(2*math.pi*k/n),r*math.sin(2*math.pi*k/n),z) for r,z in pr for k in range(n)]
    f=[(i*n+k,i*n+(k+1)%n,(i+1)*n+(k+1)%n,(i+1)*n+k) for i in range(len(pr)-1) for k in range(n)]
    return mesh('l',v,f,m,smooth=True)
def ball(c,r,m,s=(1,1,1)):
    n=48; o=lathe([(max(1e-4,r*math.sin(math.pi*i/n)),-r*math.cos(math.pi*i/n)) for i in range(n+1)],m); o.location=c; o.scale=s; return o
def cam(p,t,lens=50,f=None,foc=None):
    c=bpy.data.cameras.new('c'); c.lens=lens; c.clip_end=20000; c.clip_start=.01; o=link(bpy.data.objects.new('c',c)); o.location=p
    o.rotation_euler=(V(t)-V(p)).to_track_quat('-Z','Y').to_euler(); S.camera=o
    if f: c.dof.use_dof=True; c.dof.aperture_fstop=f; c.dof.focus_distance=(V(foc or t)-V(p)).length
def world(h=None,s=1.,rot=0,bg=None):
    w=bpy.data.worlds.new('w'); S.world=w; w.use_nodes=True; t=w.node_tree; t.nodes.clear(); o=t.nodes.new('ShaderNodeOutputWorld'); b=t.nodes.new('ShaderNodeBackground'); b.inputs[1].default_value=s
    if h:
        e=t.nodes.new('ShaderNodeTexEnvironment'); e.image=bpy.data.images.load(T(h+'.hdr')); mp=t.nodes.new('ShaderNodeMapping'); mp.inputs['Rotation'].default_value[2]=math.radians(rot); c=t.nodes.new('ShaderNodeTexCoord')
        t.links.new(c.outputs['Generated'],mp.inputs[0]); t.links.new(mp.outputs[0],e.inputs[0]); t.links.new(e.outputs[0],b.inputs[0])
        if bg:
            b2=t.nodes.new('ShaderNodeBackground'); b2.inputs[0].default_value=bg; lp=t.nodes.new('ShaderNodeLightPath'); mx=t.nodes.new('ShaderNodeMixShader')
            t.links.new(lp.outputs[0],mx.inputs[0]); t.links.new(b.outputs[0],mx.inputs[1]); t.links.new(b2.outputs[0],mx.inputs[2]); t.links.new(mx.outputs[0],o.inputs[0]); return
    else: b.inputs[0].default_value=bg
    t.links.new(b.outputs[0],o.inputs[0])
def sun(d,e,ang=.5,c=(1,.95,.88)):
    l=bpy.data.lights.new('s','SUN'); l.energy=e; l.angle=math.radians(ang); l.color=c; o=link(bpy.data.objects.new('s',l)); o.rotation_euler=(-V(d)).to_track_quat('-Z','Y').to_euler()
def area(p,t,e,sz,c=(1,1,1)):
    l=bpy.data.lights.new('a','AREA'); l.energy=e; l.size=sz; l.color=c; o=link(bpy.data.objects.new('a',l)); o.location=p; o.rotation_euler=(V(t)-V(p)).to_track_quat('-Z','Y').to_euler()
GOLD=(1,.62,.2,1)
def ll(lon,lat,r=1.): a,b=math.radians(lon),math.radians(lat); return V((math.cos(b)*math.cos(a),math.cos(b)*math.sin(a),math.sin(b)))*r
RT=[[(32.2,-28.9),(33,-31),(27,-35),(18,-36),(10,-26),(-5,-8),(-17,8),(-19.5,18),(-14.5,31),(-11,40),(-10,44.5),(-6,48.6),(-1,50),(1.6,51),(3.6,52)],
[(-46,-24.3),(-38,-28),(-10,-35),(18,-37.5),(40,-34),(70,-22),(92,-6),(104.5,-7)],
[(103,1),(97,5.7),(88,6),(80,4.8),(70,8),(60,12),(51.5,12.8),(45,12),(43,13),(40,17.5),(36.5,23),(34,27.2)],
[(32.3,31.6),(27,33),(20,35),(13,36),(10.5,37.9),(3,37.7),(-3,36),(-6,35.9),(-9.8,37),(-10,44),(-6,48.4),(-1,49.9),(1.6,51)],
[(56.8,25.4),(60,24),(65,17),(71,9),(79.8,4.8)],[(-73.5,40),(-55,42),(-30,47),(-8,49.2),(-1,49.9)],[(3.3,6),(2,0),(-8,2),(-17,8)],[(18,-33.9),(17,-35)],[(-43,-23.3),(-30,-8),(-25,10),(-19.5,18)]]
def smooth(w,r):
    P=[ll(*a) for a in w]; P=[2*P[0]-P[1]]+P+[2*P[-1]-P[-2]]; o=[]
    for i in range(1,len(P)-2):
        for k in range(24):
            t=k/24; a,b,c,d=P[i-1:i+3]; o.append((.5*((2*b)+(c-a)*t+(2*a-5*b+4*c-d)*t*t+(3*b-a-3*c+d)*t**3)).normalized()*r)
    return o+[P[-2].normalized()*r]
def globe(night):
    n,k=180,360
    v=[ll(-180+360*j/k,-90+180*i/n) for i in range(n+1) for j in range(k+1)]
    f=[(i*(k+1)+j,i*(k+1)+j+1,(i+1)*(k+1)+j+1,(i+1)*(k+1)+j) for i in range(n) for j in range(k)]
    m=M(); im=m.img('earth.jpg'); sp=m.n('SeparateColor'); m.t.links.new(im,sp.inputs[0])
    oc=m.n('MapRange'); m.set(oc.inputs[0],m.math('SUBTRACT',sp.outputs[2],sp.outputs[0])); oc.inputs[1].default_value=.12; oc.inputs[2].default_value=.24
    g=m.n('Gamma',Gamma=1.9); m.t.links.new(im,g.inputs[0]); hs=m.n('HueSaturation',Saturation=.92,Value=.95); m.t.links.new(g.outputs[0],hs.inputs['Color'])
    b=m.n('BsdfPrincipled'); m.set(b.inputs['Base Color'],m.mix(oc.outputs[0],hs.outputs[0],(.006,.028,.075,1))); rr=m.n('MapRange'); m.set(rr.inputs[0],oc.outputs[0]); rr.inputs[3].default_value=.9; rr.inputs[4].default_value=.34; m.set(b.inputs['Roughness'],rr.outputs[0])
    bw=m.n('RGBToBW'); m.t.links.new(im,bw.inputs[0]); bp=m.n('Bump',Strength=.5,Distance=.006); m.t.links.new(bw.outputs[0],bp.inputs['Height']); m.t.links.new(bp.outputs[0],b.inputs['Normal']); m.o(b)
    uv=lambda p,q,i:((i%(k+1))/k,(i//(k+1))/n)
    mesh('e',v,f,m.m,uv,True)
    c=M(); tc=c.n('TexCoord'); w=c.n('TexNoise',Scale=2.2,Detail=4.); c.t.links.new(tc.outputs['Object'],w.inputs[0]); mp=c.n('Mapping'); c.t.links.new(tc.outputs['Object'],mp.inputs[0]); mp.inputs['Scale'].default_value=(1,1,2.1)
    ad=c.n('VectorMath',operation='MULTIPLY_ADD'); c.t.links.new(w.outputs[1],ad.inputs[0]); ad.inputs[1].default_value=(.9,.9,.5); c.t.links.new(mp.outputs[0],ad.inputs[2])
    z=c.n('TexNoise',Scale=3.1,Detail=14.,Roughness=.66); c.t.links.new(ad.outputs[0],z.inputs[0]); r=c.n('MapRange'); c.t.links.new(z.outputs[0],r.inputs[0]); r.inputs[1].default_value=.53; r.inputs[2].default_value=.78; r.inputs[4].default_value=.85
    mx=c.n('MixShader'); c.t.links.new(r.outputs[0],mx.inputs[0]); c.t.links.new(c.n('BsdfTransparent').outputs[0],mx.inputs[1]); c.t.links.new(c.n('BsdfDiffuse',Color=(.95,.96,1,1)).outputs[0],mx.inputs[2]); c.o(mx)
    mesh('cl',[a*1.006 for a in v],f,c.m,uv,True)
    a=M(); geo=a.n('NewGeometry'); cx=a.n('VectorMath',operation='CROSS_PRODUCT'); a.t.links.new(geo.outputs['Position'],cx.inputs[0]); a.t.links.new(geo.outputs['Incoming'],cx.inputs[1]); ln=a.n('VectorMath',operation='LENGTH'); a.t.links.new(cx.outputs[0],ln.inputs[0]); bb=ln.outputs['Value']
    inn=a.math('MULTIPLY',a.math('POWER',a.math('MINIMUM',bb,1.),9.),.16); ou=a.n('MapRange'); a.set(ou.inputs[0],bb); ou.inputs[1].default_value=1.045; ou.inputs[2].default_value=1.; fall=a.math('MULTIPLY',inn,a.math('POWER',ou.outputs[0],2.2))
    dt=a.n('VectorMath',operation='DOT_PRODUCT'); a.t.links.new(geo.outputs['Position'],dt.inputs[0]); dt.inputs[1].default_value=SUN; lit=a.n('MapRange'); a.t.links.new(dt.outputs['Value'],lit.inputs[0]); lit.inputs[1].default_value=-.35; lit.inputs[2].default_value=.6
    st=a.math('MULTIPLY',a.math('MULTIPLY',fall,lit.outputs[0]),4.); e=a.n('Emission',Color=(.18,.48,1,1)); a.set(e.inputs[1],st)
    add=a.n('AddShader'); a.t.links.new(e.outputs[0],add.inputs[0]); a.t.links.new(a.n('BsdfTransparent').outputs[0],add.inputs[1]); a.o(add)
    N=len(f); mesh('at',[q*1.045 for q in v],[tuple(reversed(q)) for q in f],a.m,uv,True)
def routes(main_bright):
    G2=(1,.45,.07,1); thin=emit(G2,1.1); hot=emit((1,.5,.1,1),3.2); wh=emit((1,.8,.5,1),6)
    for i,w in enumerate(RT):
        p=smooth(w,1.012); tube(p,.0016 if i else .0026,thin if i else emit(G2,2.))
        for h in ([.18,.62] if i else [.3,.72]):
            e=int(h*len(p)); s=max(0,e-26); q=p[s:e+1]; tube(q,.0042,hot,radii=[(j+1)/len(q) for j in range(len(q))]); ball(q[-1],.0068,wh)
        for lon,lat in ([w[0],w[-1]] if i in(0,1,2) else [w[0]]):
            c=ll(lon,lat,1.012); ball(c,.008,wh); u=c.normalized(); a=u.orthogonal().normalized(); b=u.cross(a)
            for rr,mm in((.02,hot),(.034,thin)): tube([c+(a*math.cos(t*math.pi/24)+b*math.sin(t*math.pi/24))*rr for t in range(48)],.0011,mm,True)
def stars(n,cen):
    m=emit((.8,.88,1,1),2.5)
    for _ in range(n):
        d=V([random.gauss(0,1) for _ in range(3)]).normalized()*40
        ball(d,random.choice([.015,.02,.02,.035]),m)
COL=[(.42,.06,.035,1),(.03,.11,.26,1),(.55,.56,.55,1),(.03,.2,.17,1),(.6,.25,.04,1),(.12,.13,.15,1),(.05,.22,.42,1),(.35,.05,.05,1)]
def cont_m():
    r=[]
    for c in COL:
        m=M(); tc=m.n('TexCoord'); w=m.n('TexWave',Scale=11.,Distortion=0.); m.t.links.new(tc.outputs['Object'],w.inputs[0]); w.bands_direction='X'
        nz=m.n('TexNoise',Scale=1.3,Detail=8.); m.t.links.new(tc.outputs['Object'],nz.inputs[0]); b=m.n('BsdfPrincipled',Roughness=.5); m.set(b.inputs['Base Color'],m.mix(m.math('MULTIPLY',nz.outputs[0],.5),c,(.16,.12,.1,1)))
        bp=m.n('Bump',Strength=.7,Distance=.06); m.t.links.new(w.outputs[1],bp.inputs['Height']); m.t.links.new(bp.outputs[0],b.inputs['Normal']); r.append(m.o(b))
    return r
def water(rough=.09,sc=.12,st=.55):
    m=M(); g=m.n('NewGeometry'); b=m.n('BsdfPrincipled',Roughness=rough); b.inputs['Base Color'].default_value=(.008,.03,.045,1); prev=None
    for s,d in((sc*.35,1.6),(sc*2.2,.35),(sc*9,.07)):
        z=m.n('TexNoise',Scale=s,Detail=6.,Distortion=.4); m.t.links.new(g.outputs['Position'],z.inputs[0]); bp=m.n('Bump',Strength=st,Distance=d); m.t.links.new(z.outputs[0],bp.inputs['Height'])
        if prev: m.t.links.new(prev,bp.inputs['Normal'])
        prev=bp.outputs[0]
    m.t.links.new(prev,b.inputs['Normal']); return m.o(b)
def ship(o,ang,cm,L=300,W=44):
    par=link(bpy.data.objects.new('ship',None)); before=set(bpy.data.objects)
    hull=pbr((.012,.025,.05,1),.42,bump=.1,scale=.3); red=pbr((.3,.03,.02,1),.5); wt=pbr((.75,.76,.75,1),.45); dk=pbr((.12,.14,.15,1),.7)
    st=60; zs=[-2,1.5,1.5,9,18]; v=[];f=[];fm=[]
    for i in range(st+1):
        t=i/st; x=(t-.5)*L
        for z in zs:
            fl=max(0,z)/18; bow=1-max(0,(t-(.80+.06*fl))/(.2-.06*fl))**2.1; bow=max(0,bow); stern=1-.28*max(0,(.08-t)/.08)**2
            h=W/2*bow*stern; rake=max(0,(t-.9)/.1)*fl*9; sh=max(0,(t-.86)/.14)**1.6*6*fl
            v+=[(x+rake,-h,z+sh),(x+rake,h,z+sh)]
    k=len(zs)*2
    for i in range(st):
        for j in range(len(zs)-1):
            a=i*k+j*2; f+=[(a,a+k,a+k+2,a+2),(a+1,a+3,a+k+3,a+k+1)]; fm+=[1 if j<2 else 0]*2
        a=i*k+k-2; f.append((a,a+k,a+k+1,a+1)); fm.append(2)
    f+=[(j*2,j*2+2,j*2+3,j*2+1) for j in range(len(zs)-1)]; fm+=[0]*(len(zs)-1)
    h=mesh('hull',v,f); [h.data.materials.append(q) for q in(hull,red,dk)]; h.data.polygons.foreach_set('material_index',fm)
    bays=[x for x in range(-126,112,14) if not(-96<x<-66) and not(38<x<62)]
    for bx in bays:
        nw=15 if bx<92 else 11; ht=random.randint(5,7) if bx<80 else 4
        for r in range(nw):
            hh=ht-random.choice([0,0,0,1,1,2])
            for z in range(hh): box((bx,(r-(nw-1)/2)*2.62,19.4+z*2.62),(12.2,2.44,2.55),random.choice(cm))
        box((bx+7,0,24),(.7,W*.93,12),dk)
    box((50,0,36),(13,W*.9,36),wt); box((50,0,56),(11,W*1.02,4),wt); box((56.2,0,56.4),(.5,W*.98,1.7),pbr((.02,.04,.06,1),.08))
    for z in range(22,53,4): box((56.6,0,z),(.2,W*.82,1.2),pbr((.03,.05,.07,1),.1))
    beam((50,0,58),(50,0,72),.9,wt); box((50,0,66),(1,9,1),wt); box((-80,0,34),(12,17,32),wt); box((-80,0,52),(9,11,8),pbr((.02,.09,.2,1),.4))
    for q in set(bpy.data.objects)-before:
        if q.parent is None: q.parent=par
    par.location=o; par.rotation_euler[2]=ang; return par
def crane(x,y,m,boom=0):
    y0=y
    for a in(-13,13):
        for b in(0,30): beam((x+a,y0+b,4),(x+a*.72,y0+b,48),2.1,m)
        beam((x+a*.9,y0,20),(x+a*.9,y0+30,20),1.7,m); beam((x+a*.72,y0,48),(x+a*.72,y0+30,48),1.9,m); beam((x+a*.96,y0+2,8),(x+a*.8,y0+30,44),.8,m)
    beam((x-13,y0,20),(x+13,y0,20),1.7,m); beam((x-11,y0+30,46),(x+11,y0+30,46),1.7,m)
    for a in(-4,4):
        beam((x+a,y0+48,52),(x+a,y0-64,52),1.7,m); beam((x+a*1.8,y0,48),(x+a*.3,y0+3,80),1.3,m); beam((x+a*.4,y0+3,80),(x+a,y0-28,53),.45,m); beam((x+a*.4,y0+3,80),(x+a,y0-58,53),.45,m); beam((x+a*.4,y0+3,80),(x+a,y0+44,53),.45,m)
    for t in range(-60,48,9): beam((x-4,y0+t,52),(x+4,y0+t+4,52),.5,m)
    box((x,y0+30,56),(8,16,6),pbr((.7,.72,.72,1),.5)); ty=y0-22-random.random()*14; box((x,ty,50),(7,6,2.4),pbr((.7,.72,.72,1),.5)); box((x+5,ty+3,47.4),(2.4,3,3),pbr((.05,.08,.1,1),.1))
    for a in(-2.4,2.4): beam((x+a,ty,49),(x+a,ty,41),.12,m)
    box((x,ty,40.6),(12.2,2.4,.7),pbr((.8,.55,.05,1),.5)); return ty
def port():
    cm=cont_m(); mesh('w',[(-9000,-9000,0),(9000,-9000,0),(9000,9000,0),(-9000,9000,0)],[(0,1,2,3)],water())
    ship((-10,0,0),0,cm); q=tex('concrete_floor_worn_001',.05,(.75,.75,.75,1))
    box((0,425,-2),(1800,790,10),q)
    for x in range(-600,601,14): box((x,29,1),(1.6,2,5),pbr((.02,.02,.02,1),.8))
    cr=pbr((.03,.12,.28,1),.45)
    for x in(-120,-52,20,92,260,330): 
        ty=crane(x,34,cr); box((x,ty,39),(12.2,2.44,2.6),random.choice(cm))
    for bx in range(-430,470,14):
        if (bx//14)%7==0: continue
        for by in range(100,330,3):
            if (by//3)%9>5: continue
            for z in range(random.choice([1,2,3,3,4])): box((bx,by,4.4+z*2.6),(12.2,2.44,2.55),random.choice(cm))
    for x in range(-300,300,120): beam((x,92,3),(x,92,38),.8,pbr((.5,.5,.5,1),.4)); box((x,92,38),(7,2,1),emit((1,.8,.5,1),6))
def depth_pass(path,far):
    m=M(); c=m.n('CameraData'); m.o(m.n('Emission',Strength=1.)); e=[n for n in m.t.nodes if n.type=='EMISSION'][0]; m.set(e.inputs[0],m.math('DIVIDE',c.outputs['View Distance'],far)); 
    bpy.context.view_layer.material_override=m.m; world(bg=(1,1,1,1)); S.view_settings.view_transform='Raw'; S.view_settings.look='None'; C.samples=8; C.use_denoising=False; S.render.image_settings.file_format='PNG'; S.render.filepath=path; S.render.image_settings.color_depth='16'; bpy.ops.render.render(write_still=True)
BS=tuple(bpy.data.images.load(T('boardi.png')).size); MS=tuple(bpy.data.images.load(T('modali.png')).size)
OUT=f'{H}/out/{name}_clear.png'; S.render.filepath=OUT; S.render.image_settings.file_format='PNG'; dep=None
if name=='spin':
    A,B=int(sys.argv[3]),int(sys.argv[4]); NF=int(sys.argv[5]); C.samples=10; C.max_bounces=2; C.transparent_max_bounces=6; S.render.resolution_x,S.render.resolution_y=960,540; S.render.use_persistent_data=True
    SUN=ll(48,24); world(bg=(.10,.14,.2,1)); before=set(bpy.data.objects); globe(0); G2=(1,.45,.07,1); thin=emit(G2,1.1); hot=emit((1,.5,.1,1),3.2); wh=emit((1,.8,.5,1),6); PT=[smooth(w,1.012) for w in RT]; e=link(bpy.data.objects.new('spin',None))
    for i,(w,p) in enumerate(zip(RT,PT)): tube(p,.0024 if i==0 else .0016,thin)
    ports=[ll(*a,1.012) for w,k in zip(RT,(2,2,2,1,1,1,1,1,1)) for a in((w[0],w[-1]) if k==2 else (w[0],))]
    for c in ports: ball(c,.008,wh)
    for q in set(bpy.data.objects)-before:
        if q is not e and q.name[:2]!='at': q.parent=e
    sun(SUN,4.2,.5); p=ll(16,8,5.1); r=p.cross(V((0,0,1))).normalized(); cam(p,-r*.68,50)
    for F in range(A,B):
        t=F/24; e.rotation_euler[2]=math.radians(-26+7.5*t); b4=set(bpy.data.objects)
        for i,p in enumerate(PT):
            L=len(p); n=2 if L>150 else 1
            for h in range(n):
                k=int(((t*46/L+h/n+i*.23)%1)*L); q=p[max(0,k-26):k+1]
                if len(q)>2: tube(q,.0042,hot,radii=[(j+1)/len(q) for j in range(len(q))]); ball(q[-1],.0068,wh)
        for j,c in enumerate(ports):
            u=c.normalized(); a=u.orthogonal().normalized(); b=u.cross(a)
            for off in(0,.5):
                ph=(t*.55+j*.17+off)%1; R0=.01+.036*ph; tube([c+(a*math.cos(x*math.pi/20)+b*math.sin(x*math.pi/20))*R0 for x in range(40)],.0016*(1-ph)+.0001,hot,True)
        new=set(bpy.data.objects)-b4
        for q in new: q.parent=e
        S.render.filepath=f'{H}/spin/{F:04d}.png'; bpy.ops.render.render(write_still=True)
        for q in new: d=q.data; bpy.data.objects.remove(q); (bpy.data.meshes if d.id_type=='MESH' else bpy.data.curves).remove(d)
    sys.exit()
if name in('globe','globe2'):
    S.render.film_transparent=True; S.render.image_settings.color_mode='RGBA'; C.samples=24; C.max_bounces=3
    if name=='globe': SUN=ll(48,24); world(bg=(.10,.14,.2,1)); globe(0); routes(1); sun(SUN,4.2,.5); p=ll(16,8,5.1); r=p.cross(V((0,0,1))).normalized(); cam(p,-r*.68,50)
    else: SUN=ll(66,26); world(bg=(.10,.14,.2,1)); globe(1); routes(1); sun(SUN,4.6,.5); p=ll(20,4,2.75); cam(p,ll(20,40,.78),42)
elif name=='pit':
    world('qwantani_sunset_puresky',.8,60); sun((-.7,.5,.42),4,.6,(1,.86,.68)); N=520; R=900; v=[]
    def hh(x,y):
        w=V((x*.004,y*.004,3)); r=math.hypot(x*.85,y)+noise.noise(w)*95+noise.noise(w*3)*22; a=math.atan2(y,x)/(2*math.pi)
        if r>640: return noise.noise(w*1.2)*26+(r-640)*.03
        s=(640-r)/47+a; fl=math.floor(s); u=s-fl; u=min(1,max(0,(u-.55)/.45)); return max(-330,-(fl-a+u)*30)+noise.noise(V((x*.05,y*.05,1)))*2.4+noise.noise(V((x*.2,y*.2,1)))*.8
    v=[((i/N-.5)*2*R*1.5,(j/N-.5)*2*R*1.5,hh((i/N-.5)*2*R*1.5,(j/N-.5)*2*R*1.5)) for j in range(N+1) for i in range(N+1)]
    m=M(); g=m.n('NewGeometry'); mp=m.n('Mapping'); m.t.links.new(g.outputs['Position'],mp.inputs[0]); mp.inputs['Scale'].default_value=(.02,)*3
    st=m.n('SeparateXYZ'); m.t.links.new(g.outputs['Normal'],st.inputs[0]); sl=m.n('MapRange'); m.t.links.new(st.outputs[2],sl.inputs[0]); sl.inputs[1].default_value=.55; sl.inputs[2].default_value=.92
    gr=lambda f: (lambda h:(m.t.links.new(m.img(f,mp.outputs[0],box=True),h.inputs['Color']),h.outputs[0])[1])(m.n('HueSaturation',Saturation=.12,Value=1.5))
    wall=m.mix(1.,gr('rock_face_03_Diffuse.jpg'),(.82,.5,.33,1),'MULTIPLY'); flat=m.mix(1.,gr('red_laterite_soil_stones_Diffuse.jpg'),(1.,.7,.5,1),'MULTIPLY')
    nz=m.n('TexNoise',Scale=.006,Detail=5.); m.t.links.new(g.outputs['Position'],nz.inputs[0]); rg=m.n('MapRange'); m.t.links.new(nz.outputs[0],rg.inputs[0]); rg.inputs[1].default_value=.52; rg.inputs[2].default_value=.68; rg.inputs[4].default_value=.35
    c=m.mix(sl.outputs[0],wall,flat); c=m.mix(rg.outputs[0],c,(.2,.27,.22,1)); b=m.n('BsdfPrincipled',Roughness=.95); m.set(b.inputs['Base Color'],c); bp=m.n('Bump',Strength=.8,Distance=3.); m.t.links.new(m.img('rock_face_03_Diffuse.jpg',mp.outputs[0],box=True),bp.inputs['Height']); m.t.links.new(bp.outputs[0],b.inputs['Normal'])
    k=N+1; mesh('pit',v,[(j*k+i,j*k+i+1,(j+1)*k+i+1,(j+1)*k+i) for j in range(N) for i in range(N)],m.o(b))
    ty=pbr((.75,.4,.03,1),.5); tk=pbr((.02,.02,.02,1),.8)
    from math import atan2
    for a in range(0,360,9):
        for rr in(560,420,300):
            if random.random()<.55: continue
            x,y=rr*math.cos(math.radians(a))/.85,rr*math.sin(math.radians(a)); q=[hh(x+dx,y+dy) for dx in(-8,8) for dy in(-8,8)]
            if max(q)-min(q)>5: continue
            z=sum(q)/4+3; an=math.radians(a+90); box((x,y,z+2),(13,7,5),ty,an); box((x+8*math.cos(an),y+8*math.sin(an),z+1),(4,6,4),ty,an); box((x,y,z-1.5),(14,7.5,3),tk,an)
    cam((60,-1000,330),(0,40,-170),36); dep=(3500,)
elif name=='copper':
    world('industrial_sunset_02_puresky',.7,150); cop=M(); tc=cop.n('NewGeometry'); b=cop.n('BsdfPrincipled',Metallic=1.); z=cop.n('TexNoise',Scale=9.,Detail=10.); cop.t.links.new(tc.outputs['Position'],z.inputs[0]); z2=cop.n('TexVoronoi',Scale=60.); cop.t.links.new(tc.outputs['Position'],z2.inputs[0])
    cop.set(b.inputs['Base Color'],cop.mix(z.outputs[0],(.98,.42,.24,1),(.62,.2,.1,1))); r=cop.n('MapRange'); cop.t.links.new(z.outputs[0],r.inputs[0]); r.inputs[3].default_value=.22; r.inputs[4].default_value=.52; cop.set(b.inputs['Roughness'],r.outputs[0])
    b1=cop.n('Bump',Strength=.35,Distance=.02); cop.t.links.new(z.outputs[0],b1.inputs['Height']); b2=cop.n('Bump',Strength=.18,Distance=.004); cop.t.links.new(z2.outputs[0],b2.inputs['Height']); cop.t.links.new(b1.outputs[0],b2.inputs['Normal']); cop.t.links.new(b2.outputs[0],b.inputs['Normal']); cop=cop.o(b)
    mesh('g',[(-60,-60,0),(60,-60,0),(60,60,0),(-60,60,0)],[(0,1,2,3)],tex('concrete_floor_worn_001',.35,(.55,.55,.57,1),rough=.28)); stl=pbr((.35,.36,.38,1),.3,1.); wd=pbr((.3,.19,.1,1),.8,bump=.3)
    for i in range(7):
        for j in range(-3,4):
            for lv in range(2 if (i*3+j)%4 else 1):
                x,y,z0=j*1.55+(.1*math.sin(i*5)),i*1.6,.1+lv*1.0
                for q in(-.35,.35): box((x+q,y,z0-.05),(.1,1.05,.1),wd)
                for p in range(24): box((x+random.uniform(-.014,.014),y+random.uniform(-.014,.014),z0+.018+p*.035),(1.0,1.0,.024),cop,random.uniform(-.008,.008),.004)
                for q in(-.22,.22): box((x+q,y,z0+.425),(.032,1.05,.88),stl)
    area((-4,-1,5),(0,3,0),500,3,(1,.8,.6)); area((6,8,5),(0,3,.5),700,4,(.65,.8,1)); cam((-2.6,-3.1,1.75),(.5,2.2,.75),38,2.2,(-.6,-.4,.9))
elif name=='bulk':
    world('qwantani_sunset_puresky',.85,150); sun((-.75,.35,.4),4.2,.6,(1,.85,.66)); NX,NY=420,420
    def bh(x,y):
        best=0
        for xc,y0,y1 in((-34,-10,330),(26,20,330),(86,-40,330),(-94,0,330)):
            e=max(0,y0-y,y-y1); r=math.hypot(x-xc,e); top=17+1.2*math.cos(y*.33+xc); best=max(best,top-r*.72)
        if best<=0: return best*0+noise.noise(V((x*.2,y*.2,0)))*.12
        return best+noise.noise(V((x*.13,y*.13,2)))*.9+noise.noise(V((x*.6,y*.6,5)))*.32+noise.noise(V((x*1.7,y*1.7,1)))*.14
    P=[(-130+260*i/NX,-60+400*(j/NY)**1.5) for j in range(NY+1) for i in range(NX+1)]; k=NX+1
    m=M(); g=m.n('NewGeometry'); b=m.n('BsdfPrincipled',Roughness=.95); sx=m.n('SeparateXYZ'); m.t.links.new(g.outputs['Position'],sx.inputs[0]); mr=m.n('MapRange'); m.t.links.new(sx.outputs[2],mr.inputs[0]); mr.inputs[1].default_value=.1; mr.inputs[2].default_value=1.4
    z=m.n('TexNoise',Scale=.35,Detail=10.); m.t.links.new(g.outputs['Position'],z.inputs[0]); z2=m.n('TexVoronoi',Scale=3.2); m.t.links.new(g.outputs['Position'],z2.inputs[0])
    ore=m.mix(z.outputs[0],(.22,.05,.022,1),(.40,.125,.055,1)); m.set(b.inputs['Base Color'],m.mix(mr.outputs[0],(.24,.15,.11,1),ore)); b1=m.n('Bump',Strength=.3,Distance=.2); m.t.links.new(z2.outputs[0],b1.inputs['Height']); m.t.links.new(b1.outputs[0],b.inputs['Normal'])
    mesh('ore',[(x,y,bh(x,y)) for x,y in P],[(j*k+i,j*k+i+1,(j+1)*k+i+1,(j+1)*k+i) for j in range(NY) for i in range(NX)],m.o(b),smooth=True); mesh('far',[(-4000,-60,-.4),(4000,-60,-.4),(4000,5000,-.4),(-4000,5000,-.4)],[(0,1,2,3)],m.m)
    yl=pbr((.82,.4,.03,1),.45,bump=.05,scale=.5); dk=pbr((.05,.055,.06,1),.6); wt=pbr((.75,.76,.75,1),.5); om=pbr((.25,.07,.03,1),.95)
    def stacker(y):
        cx=-4
        for a in(-5,5):
            for c in(-5,5): beam((cx+a,y+c,1),(cx+a*.6,y+c*.6,15),1.1,yl); box((cx+a,y+c,.8),(1.6,3.4,1.6),dk)
        box((cx,y,15.5),(9,9,1.4),yl); box((cx+1,y,18.5),(5,5,5),wt); beam((cx,y,16),(cx,y,34),1.1,yl); tip=V((27,y+3,27)); root=V((cx,y,19)); bk=V((cx-24,y-2,21))
        for q in(-1.3,1.3):
            o=V((0,q,0)); beam(root+o,tip+o,.55,yl); beam(root+o+V((0,0,2.6)),tip+o+V((0,0,1.2)),.4,yl); beam(root+o,bk+o,.6,yl); beam(V((cx,y,34)),tip*.55+root*.45+o+V((0,0,1.9)),.22,yl); beam(V((cx,y,34)),tip*.93+root*.07+o+V((0,0,1.3)),.22,yl); beam(V((cx,y,34)),bk+o,.22,yl)
            for u in range(12): a=root.lerp(tip,u/12)+o; c=root.lerp(tip,(u+1)/12)+o; beam(a if u%2 else a+V((0,0,2.5-u*.11)),c+V((0,0,2.4-u*.11)) if u%2 else c,.2,yl)
        beam(root+V((0,0,.6)),tip+V((0,0,.6)),1.5,dk); box(bk+V((0,0,-1.5)),(7,5,5),dk); box((cx+4,y-3.6,14),(2.6,2.6,2.8),wt); box((cx+4,y-4.95,14.3),(2.1,.1,1.4),dk)
        for _ in range(420):
            u=random.random(); s0=random.uniform(.12,.42); box((27+1.2*(1-u*.2)+random.gauss(0,.3+.35*u),y+3+random.gauss(0,.35+.4*u),26.5-9.5*u),(s0,s0,s0*.9),om,random.random()*3)
    stacker(62); stacker(215)
    for y in range(-58,330,6): box((-4,y,.9),(.3,.3,1.6),dk); box((-4,y,1.7),(3,.3,.3),dk)
    box((-4,140,2),(2.2,400,.25),om)
    for y in(20,120): beam((-64,y,0),(-64,y,26),.5,wt); box((-64,y,26),(4,1,.8),emit((1,.8,.5,1),5))
    ty=pbr((.72,.36,.02,1),.45)
    for x,y in((-58,34),(57,58)): box((x,y,4.6),(7.4,12,4.2),ty,0,.3); box((x,y-6.8,4),(6,3,4.6),ty,0,.3); box((x,y-8.4,5.4),(4.6,.2,1.5),dk); [box((x+a,y+c,1.7),(1.8,3.4,3.4),dk,0,.6) for a in(-3,3) for c in(-5.5,3.5)]
    cam((-22,-52,13.5),(14,60,14.5),30); dep=(1200,)
elif name in('port','fog'):
    if name=='port': world('qwantani_sunset_puresky',1.,200); sun((.55,-.62,.34),3.6,.6,(1,.84,.64)); port(); cam((292,-196,48),(38,6,31),35); dep=(9000,)
    else: world('belfast_sunset_puresky',.8,40); port(); cam((292,-196,48),(38,6,31),35); dep=(1200,)
elif name in('board','deal'):
    S.view_settings.look='None'; S.view_settings.view_transform='Standard'
    world('belfast_sunset_puresky',.34,20); f,w,h=(('boardi.png',*BS) if name=='board' else('modali.png',*MS)); A=w/h; hh=2.; ww=hh*A
    m=M(); m.o(m.n('Emission',Strength=.97)); e=[n for n in m.t.nodes if n.type=='EMISSION'][0]; m.set(e.inputs[0],m.img(f))
    uv=lambda p,k,i:[(0,0),(1,0),(1,1),(0,1)][i]; r=math.radians(-9 if name=='board' else 8)
    fr=pbr((.03,.035,.045,1),.22,1.); b=box((0,.045,1.32),(ww+.07,.07,hh+.07),fr,r,.025); s=mesh('s',[(-ww/2,0,-hh/2),(ww/2,0,-hh/2),(ww/2,0,hh/2),(-ww/2,0,hh/2)],[(0,1,2,3)],m.m,uv); s.location=(math.sin(-r)*0,-.001*1,1.32); s.rotation_euler[2]=r
    s.location=V((0,.045,1.32))+V((math.sin(r)*.0372,-math.cos(r)*.0372,0)); mesh('t',[(-30,-8,.2),(30,-8,.2),(30,5,.2),(-30,5,.2)],[(0,1,2,3)],pbr((.02,.03,.045,1),.16)); cam((.2,-5.6,1.5),(0,0,1.24),44,1.6); area((-4,-2,4),(0,0,1),120,2,(1,.8,.55))
elif name=='operator':
    world('studio_small_09',.55,0,bg=(.55,.68,.82,1)); mesh('f',[(-30,-30,0),(30,-30,0),(30,30,0),(-30,30,0)],[(0,1,2,3)],pbr((.5,.62,.75,1),.2)); gold=pbr((1,.66,.28,1),.16,1.); sk=pbr((.02,.035,.07,1),.7)
    gl=M(); gb=gl.n('BsdfPrincipled',Roughness=.42,IOR=1.3); gb.inputs['Base Color'].default_value=(.86,.93,1,1); gb.inputs['Transmission Weight'].default_value=1.; gl=gl.o(gb)
    for s in(-1,1):
        x=s*3.05; ball((x,.95,1.9),.27,sk,(.88,.95,1.18)); ball((x,.98,.35),.8,sk,(.92,.45,1.42)); ball((x,.98,.9),.62,sk,(1.1,.42,.78)); box((x,.95,1.6),(.27,.22,.4),sk,0,.09)
        box((x,.25,1.42),(2.1,.05,2.8),gl,0,.02)
        for q in(-1.06,1.06): box((x+q,.25,1.42),(.035,.07,2.84),gold)
        for z in(.02,2.83): box((x,.25,z),(2.15,.07,.035),gold)
    n=128
    for R,w in((1.12,.075),(.93,.018)): tube([(R*math.cos(2*math.pi*k/n),0,1.45+R*math.sin(2*math.pi*k/n)) for k in range(n)],w,gold,True)
    lens=pbr((.03,.09,.2,1),.08,0.,Coat_Weight=1.); o=lathe([(1e-4,-.05),(.86,-.05),(.9,0),(.86,.05),(1e-4,.05)],lens); o.location=(0,.05,1.45); o.rotation_euler[0]=math.pi/2
    th=emit(GOLD,3.); card=pbr((.97,.97,.96,1),.35); seal=pbr((.75,.42,.1,1),.25,1.)
    for s in(-1,1):
        for d,zz in((0,1.62),(1,1.28)): tube([(s*(1.12+.9*t/20),-.02-.12*math.sin(math.pi*t/20),zz) for t in range(21)],.008,th)
    for x,z,r in((-1.6,1.62,.12),(1.52,1.28,-.14)):
        box((x,-.2,z),(.46,.025,.3),card,r,.01); l=pbr((.45,.5,.58,1),.6); o=.215
        for a,b in(((-.23,.15),(0,-.01)),((.23,.15),(0,-.01))): beam((x+a[0]*math.cos(r),-o+a[0]*math.sin(r)-.0,z+a[1]),(x+b[0],-o,z+b[1]),.007,l)
        ball((x,-.222,z-.015),.034,seal,(1,.3,1))
    area((0,-4,5),(0,0,1.2),260,4); area((-5,4,4),(-2,0,1),420,3,(.75,.88,1)); area((5,4,4),(2,0,1),420,3,(1,.88,.72)); cam((0,-9.6,1.9),(0,0,1.3),41,3.2,(0,-.1,1.4))
elif name=='pen':
    world('studio_small_09',.5,30); navy=pbr((.008,.03,.11,1),.1,0.,Coat_Weight=1.); gold=pbr((1,.66,.28,1),.14,1.); ink=pbr((.006,.018,.09,1),.25); pap=pbr((.93,.91,.87,1),.75,bump=.06,scale=90)
    box((0,0,-.02),(9,12,.04),pap,.1); mesh('d',[(-40,-40,-.05),(40,-40,-.05),(40,40,-.05),(-40,40,-.05)],[(0,1,2,3)],pbr((.05,.026,.014,1),.25,bump=.15,scale=3))
    g=pbr((.05,.07,.12,1),.7); bk=[]
    def txt(t,f,size,x,y,m,ex=0,w=0):
        c=bpy.data.curves.new('t','FONT'); c.body=t; c.font=bpy.data.fonts.load(T(f)); c.size=size; c.extrude=ex; c.space_line=1.05
        if w: c.text_boxes[0].width=w
        o=link(bpy.data.objects.new('t',c)); o.location=(x,y,.006+ex); c.materials.append(m); return o
    txt("Seller's statement",'ser5.ttf',.5,-2.75,3.55,g); txt('SELL-26-008   Iron Ore, 50,000 metric tons','ser.ttf',.25,-2.75,3.1,g)
    txt('I confirm this offer is true to the best of my knowledge, and that any documents I or my source provide are genuine and unaltered.','ser.ttf',.275,-2.75,2.6,g,w=3.75)
    txt('Signed','ser.ttf',.2,-2.75,.55,g); beam((-2.75,-.62,.003),(2.6,-.62,.003),.012,g)
    sg=txt('The Seller','sig.ttf',1.25,-2.2,-.45,ink,.003); bpy.context.view_layer.update(); d=sg.evaluated_get(bpy.context.evaluated_depsgraph_get()).to_mesh()
    vs=[sg.matrix_world@q.co for q in d.vertices]; e=max(vs,key=lambda q:q.x); print('sig end',e,'min x',min(q.x for q in vs)); pts=[V((e.x-.01,e.y,.008))]
    before=set(bpy.data.objects); nib=lathe([(.004,0),(.02,.06),(.06,.2),(.13,.42),(.165,.56),(.14,.66),(.12,.76)],gold); nib.scale=(1,.4,1)
    beam((0,-.012,.06),(0,-.062,.46),.009,ink); ball((0,-.064,.47),.02,ink)
    lathe([(.12,.7),(.15,.78),(.165,1.4),(.19,1.5)],navy); lathe([(.19,1.5),(.215,1.51),(.215,1.6),(.2,1.61)],gold); lathe([(.2,1.61),(.235,2.4),(.24,3.4),(.225,4.2)],navy); lathe([(.225,4.2),(.245,4.21),(.245,4.3),(.22,4.31)],gold); lathe([(.22,4.31),(.21,4.8),(.15,5.05),(.0001,5.1)],navy)
    e=link(bpy.data.objects.new('pen',None))
    for q in set(bpy.data.objects)-before:
        if q is not e: q.parent=e
    e.location=pts[-1]; e.rotation_mode='QUATERNION'; e.rotation_quaternion=V((.62,.42,.78)).to_track_quat('Z','Y')
    area((-5,5,5),(0,0,0),620,2.5,(1,.86,.68)); area((5,-3,6),(0,0,0),260,4,(.75,.87,1)); cam((-.7,-5.9,4.3),(.12,.75,.1),46,11,(0,.3,0))
bpy.ops.render.render(write_still=True)
if dep: depth_pass(OUT.replace('.png','_d.png'),dep[0])
