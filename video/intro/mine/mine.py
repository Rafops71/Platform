"""Realistic mine shot (Blender Cycles). python mine.py build | still FRAME W H SPP OUT | frames A B STEP W H SPP
Machines are modelled here; rocks and ground are free scans (Poly Haven, CC0); rocks fall with real physics, dust is a smoke simulation."""
import bpy,bmesh,math,random,sys,os
from mathutils import Vector as V,Matrix,Euler
from mathutils import noise as MN
PI=math.pi; random.seed(7); HERE=os.path.dirname(os.path.abspath(__file__)); F0,F1=1,116
bpy.ops.wm.read_factory_settings(use_empty=True); S=bpy.context.scene; S.render.engine='CYCLES'; S.render.fps=24; S.frame_start=F0; S.frame_end=F1
COL=S.collection
def link(o,p=None):
    COL.objects.link(o)
    if p: o.parent=p
    return o
def empty(n,p=None,loc=(0,0,0),rot=(0,0,0)): o=bpy.data.objects.new(n,None); o.location=loc; o.rotation_euler=rot; return link(o,p)
# ---------------- materials
class N:
    def __init__(s,n): s.m=bpy.data.materials.new(n); s.m.use_nodes=True; s.t=s.m.node_tree; s.t.nodes.clear(); s.out=s.t.nodes.new('ShaderNodeOutputMaterial')
    def n(s,k,**i):
        x=s.t.nodes.new('ShaderNode'+k)
        for a,b in i.items():
            if hasattr(x,a) and a not in x.inputs: setattr(x,a,b)
            else: s.set(x.inputs[a.replace('_',' ')] if a.replace('_',' ') in x.inputs else x.inputs[a],b)
        return x
    def set(s,i,b):
        if hasattr(b,'outputs'): s.t.links.new(b.outputs[0],i)
        elif hasattr(b,'is_output'): s.t.links.new(b,i)
        else: i.default_value=b
    def ma(s,op,a,b=0.,c=None):
        x=s.t.nodes.new('ShaderNodeMath'); x.operation=op; s.set(x.inputs[0],a); s.set(x.inputs[1],b)
        if c is not None: s.set(x.inputs[2],c)
        return x
    def mix(s,f,a,b,bl='MIX'):
        x=s.t.nodes.new('ShaderNodeMix'); x.data_type='RGBA'; x.blend_type=bl; s.set(x.inputs[0],f); s.set(x.inputs[6],a); s.set(x.inputs[7],b); return x.outputs[2]
    def ramp(s,f,a,b,ca=(0,0,0,1),cb=(1,1,1,1)):
        x=s.t.nodes.new('ShaderNodeValToRGB'); x.color_ramp.elements[0].position=a; x.color_ramp.elements[1].position=b; x.color_ramp.elements[0].color=ca; x.color_ramp.elements[1].color=cb; s.set(x.inputs[0],f); return x
    def img(s,f,vec,nc=False,box=False):
        x=s.t.nodes.new('ShaderNodeTexImage'); x.image=bpy.data.images.load(os.path.join(HERE,'as/tex',f),check_existing=True)
        if nc: x.image.colorspace_settings.name='Non-Color'
        if box: x.projection='BOX'; x.projection_blend=.25
        s.set(x.inputs[0],vec); return x
    def noise(s,vec,sc,det=6,rough=.6): return s.n('TexNoise',Vector=vec,Scale=sc,Detail=det,Roughness=rough)
    def bsdf(s,**k):
        b=s.n('BsdfPrincipled',**k); s.t.links.new(b.outputs[0],s.out.inputs[0]); return b
DUST=(.36,.275,.20,1)
def paint(name,col,rough=.5,dirt=1.,chips=1.,metal=0.,rustc=(.10,.045,.022,1)):
    """painted steel after years of work: faded, chipped at the edges, streaked, dust on every ledge"""
    s=N(name); g=s.n('NewGeometry'); P=g.outputs['Position']; oc=s.n('TexCoord').outputs['Object']; oi=s.n('ObjectInfo')
    v=s.n('VectorMath',operation='ADD'); s.set(v.inputs[0],P); vv=v.outputs[0]; s.set(v.inputs[1],(3.,7.,1.))
    big=s.noise(vv,.55,5); fine=s.noise(vv,7,8,.7); sp=s.noise(vv,38,4,.7)
    base=s.mix(s.ramp(big,.3,.75).outputs[0],col,tuple(c*.72+.03 for c in col[:3])+(1,))
    base=s.mix(s.ma('MULTIPLY',s.ramp(fine,.45,.8).outputs[0],.35),base,tuple(c*.45 for c in col[:3])+(1,))
    # edge wear
    bv=s.n('Bevel',Radius=.06); bv.samples=4; dt=s.n('VectorMath',operation='DOT_PRODUCT'); s.set(dt.inputs[0],bv); s.set(dt.inputs[1],g.outputs['Normal'])
    ed=s.ma('SUBTRACT',1.,dt.outputs['Value']); e2=s.ma('MULTIPLY',ed,7.); w=s.ma('MULTIPLY',e2,s.ramp(s.noise(vv,3.2,9,.8),.40,.60).outputs[0]); cs=s.ramp(s.noise(vv,2.6,12,.78),.612,.63).outputs[0]
    chip=s.ma('MINIMUM',s.ma('MULTIPLY',s.ma('ADD',s.ma('MULTIPLY',w,1.5),cs),chips),1.)
    k=s.mix(chip,base,s.mix(fine,rustc,(.16,.14,.12,1)))
    # vertical rain and oil streaks
    mp=s.n('Mapping',Vector=P,Scale=(5.,5.,.22)); st=s.ramp(s.noise(mp,1.4,5,.6),.55,.8).outputs[0]; k=s.mix(s.ma('MULTIPLY',st,.62*dirt),k,(.075,.05,.033,1))
    # scuffs, old mud and grease that collects in corners
    ms=s.n('Mapping',Vector=P,Scale=(.5,1.,7.),Rotation=(0,.12,0)); sc_=s.ramp(s.noise(ms,2.2,10,.75),.60,.66).outputs[0]; k=s.mix(s.ma('MULTIPLY',sc_,.55*chips),k,(.20,.17,.14,1))
    ao=s.n('AmbientOcclusion',Distance=.55); ao.samples=4; gr=s.ma('MULTIPLY',s.ma('SUBTRACT',1.,s.ma('POWER',ao.outputs['AO'],1.6)),.85*dirt); k=s.mix(gr,k,(.050,.036,.026,1))
    md=s.ramp(s.noise(vv,.9,12,.72),.50,.60).outputs[0]; k=s.mix(s.ma('MULTIPLY',md,.55*dirt),k,(.135,.095,.065,1))
    # dust: settles on what faces up, sprays up from the wheels
    nz=s.n('SeparateXYZ',Vector=g.outputs['Normal']).outputs[2]; pz=s.n('SeparateXYZ',Vector=P).outputs[2]
    up=s.ramp(nz,.15,.85).outputs[0]; low=s.n('MapRange',Value=pz); low.inputs[1].default_value=.3; low.inputs[2].default_value=5.; low.inputs[3].default_value=.95; low.inputs[4].default_value=.05
    dn=s.ramp(s.noise(vv,1.7,9,.68),.3,.68).outputs[0]; d=s.ma('MULTIPLY',s.ma('MAXIMUM',s.ma('MULTIPLY',up,.9),s.ma('MULTIPLY',low.outputs[0],dn)),dirt); d=s.ma('MINIMUM',s.ma('ADD',d,.05*dirt),.97)
    k=s.mix(d,k,s.mix(sp,DUST,(.24,.18,.13,1)))
    r=s.ma('ADD',s.ma('MULTIPLY',d,.45),s.ma('ADD',s.ma('MULTIPLY',fine,.22),rough-.12)); r=s.ma('MINIMUM',r,1.)
    bp=s.n('Bump',Strength=.22,Distance=.012,Height=s.ma('ADD',fine,s.ma('MULTIPLY',s.ma('SUBTRACT',1.,chip),.8))); s.set(bp.inputs['Normal'],bv)
    s.bsdf(Base_Color=k,Roughness=r,Metallic=metal,Normal=bp); return s.m
def scan(name,tx,sc,tint=(1,1,1,1),big=True,disp=0,nstr=1.):
    s=N(name); P=s.n('NewGeometry').outputs['Position']; m=s.n('Mapping',Vector=P,Scale=(sc,)*3); c=s.img(tx+'_Diffuse.jpg',m,box=True).outputs[0]
    c=s.mix(1.,c,tint,'MULTIPLY')
    if big: c=s.mix(s.ma('MULTIPLY',s.ramp(s.noise(P,.13,5),.35,.7).outputs[0],.45),c,s.mix(1.,c,(.62,.55,.5,1),'MULTIPLY'))
    nm=s.n('NormalMap',Strength=nstr,Color=s.img(tx+'_nor_gl.jpg',m,True,True)); s.bsdf(Base_Color=c,Roughness=.95,Normal=nm); return s.m
YE=paint('yellow',(.62,.375,.030,1),.40); YD=paint('yellow2',(.47,.275,.026,1),.48); GR=paint('steel',(.055,.055,.058,1),.45,.7,1.2,.5); BK=paint('black',(.018,.018,.02,1),.6,.75,.3); WH=paint('white',(.55,.54,.5,1),.5,.7,.8); WORN=paint('worn',(.115,.095,.082,1),.36,.42,1.6,.8)
def rubber():
    s=N('rubber'); g=s.n('NewGeometry'); P=g.outputs['Position']; tc=s.n('TexCoord').outputs['Object']; n=s.noise(tc,2.5,9,.7); r=s.n('VectorMath',operation='LENGTH'); mp=s.n('Mapping',Vector=tc,Scale=(1,1,0)); s.set(r.inputs[0],mp)
    d=s.ma('MINIMUM',s.ma('ADD',s.ma('MULTIPLY',s.ramp(n,.32,.66).outputs[0],.50),.10),.80); k=s.mix(d,(.017,.016,.016,1),DUST); f=s.noise(tc,28,6,.7)
    s.bsdf(Base_Color=k,Roughness=.93,Normal=s.n('Bump',Strength=.35,Distance=.015,Height=f)); return s.m
RU=rubber()
def glass():
    s=N('glass'); P=s.n('NewGeometry').outputs['Position']; d=s.ramp(s.noise(P,1.8,8,.7),.35,.75).outputs[0]; a=s.n('BsdfPrincipled',Base_Color=(.012,.018,.022,1),Roughness=.06,Metallic=0.,IOR=1.6); b=s.n('BsdfPrincipled',Base_Color=DUST,Roughness=.9); x=s.n('MixShader'); s.set(x.inputs[0],s.ma('ADD',s.ma('MULTIPLY',d,.28),.05)); s.set(x.inputs[1],a); s.set(x.inputs[2],b); s.t.links.new(x.outputs[0],s.out.inputs[0]); return s.m
GL=glass()
def lamp():
    s=N('lamp'); s.bsdf(Base_Color=(.8,.8,.75,1),Roughness=.15,Emission_Color=(1,.86,.62,1),Emission_Strength=5.); return s.m
LT=lamp()
# ---------------- shapes, in "front = +x, up = +y" coordinates under a root turned upright
def fin(bm,n,m,p,loc=(0,0,0),rot=(0,0,0),bev=0,seg=2,smooth=True):
    if bev: bmesh.ops.bevel(bm,geom=[e for e in bm.edges if e.calc_face_angle(0)>.5],offset=bev,segments=seg,affect='EDGES',profile=.6)
    me=bpy.data.meshes.new(n); bm.normal_update(); bm.to_mesh(me); bm.free(); me.materials.append(m); o=bpy.data.objects.new(n,me); o.location=loc; o.rotation_euler=rot
    if smooth: me.polygons.foreach_set('use_smooth',[True]*len(me.polygons)); md=None; me.set_sharp_from_angle(angle=.6)
    return link(o,p)
def bx(p,m,x,y,z,a,b,c,rx=0,ry=0,rz=0,r=.03):
    r=r*.38; bm=bmesh.new(); bmesh.ops.create_cube(bm,size=1); bmesh.ops.scale(bm,vec=(a,b,c),verts=bm.verts); return fin(bm,'b',m,p,(x,y,z),(rx,ry,rz),min(r,a*.3,b*.3,c*.3))
def cy(p,m,x,y,z,r,l,ax='z',n=32,r2=None,bev=.02):
    bm=bmesh.new(); bmesh.ops.create_cone(bm,cap_ends=True,segments=n,radius1=r,radius2=r if r2 is None else r2,depth=l); return fin(bm,'c',m,p,(x,y,z),{'z':(0,0,0),'y':(PI/2,0,0),'x':(0,PI/2,0)}[ax],min(bev,r*.2,l*.2))
def rod(p,m,a,b,r,n=12):
    a,b=V(a),V(b); d=b-a; bm=bmesh.new(); bmesh.ops.create_cone(bm,cap_ends=True,segments=n,radius1=r,radius2=r,depth=d.length); o=fin(bm,'r',m,p,(a+b)/2); o.rotation_mode='QUATERNION'; o.rotation_quaternion=d.to_track_quat('Z','Y'); return o
def plate(p,m,pts,w,z=0,bev=.03):
    bev*=.4
    bm=bmesh.new(); vs=[bm.verts.new((x,y,z-w/2)) for x,y in pts]; f=bm.faces.new(vs); e=bmesh.ops.extrude_face_region(bm,geom=[f]); bmesh.ops.translate(bm,vec=(0,0,w),verts=[v for v in e['geom'] if isinstance(v,bmesh.types.BMVert)]); bmesh.ops.recalc_face_normals(bm,faces=bm.faces); return fin(bm,'p',m,p,bev=min(bev,w*.3))
def bolts(p,m,cx,cy_,z,R,n,r=.05,l=.07):
    for i in range(n): a=i/n*2*PI; cy(p,m,cx+R*math.cos(a),cy_+R*math.sin(a),z,r,l,'z',6,bev=.008)
def hose(p,m,pts,r):
    c=bpy.data.curves.new('h','CURVE'); c.dimensions='3D'; c.bevel_depth=r; c.bevel_resolution=3; sp=c.splines.new('NURBS'); sp.points.add(len(pts)-1); sp.use_endpoint_u=True; sp.order_u=3
    for q,a in zip(sp.points,pts): q.co=(*a,1)
    c.materials.append(m); o=bpy.data.objects.new('h',c); return link(o,p)
_ty={}
def wheel(p,x,y,z,R,w,side,front=True,ang=0):
    g=empty('wheel',p,(x,y,z),(0,0,ang))
    if (R,w) not in _ty:
        bm=bmesh.new(); pf=[(.60,-.40),(.63,-.47),(.655,-.485),(.66,-.505),(.68,-.505),(.685,-.495),(.76,-.525),(.84,-.52),(.85,-.532),(.865,-.53),(.87,-.51),(.93,-.485),(.958,-.44),(.965,-.2),(.968,0),(.965,.2),(.958,.44),(.93,.485),(.87,.51),(.865,.53),(.85,.532),(.84,.52),(.76,.525),(.685,.495),(.68,.505),(.66,.505),(.655,.485),(.63,.47),(.60,.40)]; n=96; rg=[]
        for i in range(n): a=i/n*2*PI; rg.append([bm.verts.new((R*r*math.cos(a),R*r*math.sin(a),w*q)) for r,q in pf])
        for i in range(n):
            for j in range(len(pf)-1): bm.faces.new((rg[i][j],rg[(i+1)%n][j],rg[(i+1)%n][j+1],rg[i][j+1]))
        # deep block tread: shoulder lugs and staggered centre blocks
        nl=30
        for i in range(nl):
            for s in(-1,1):
                a=(i+(.5 if s>0 else 0))/nl*2*PI
                for (zc,zw,da,lw,h,tw) in((s*.375,.23,0,.150,.030,.10),(s*.175,.215,.32,.150,.032,.34)):
                    b2=bmesh.ops.create_cube(bm,size=1)['verts']
                    M=Matrix.Rotation(a+da/nl*2*PI,4,'Z')@Matrix.Translation((R*(.955+h/2-.012),0,w*zc))@Matrix.Rotation(s*tw,4,'X')@Matrix.Diagonal((R*h+.03,R*lw,w*zw,1)); bmesh.ops.transform(bm,matrix=M,verts=b2)
        bmesh.ops.recalc_face_normals(bm,faces=bm.faces); o=fin(bm,'tyre',RU,g,bev=0); _ty[(R,w)]=o.data
    else: link(bpy.data.objects.new('tyre',_ty[(R,w)]),g)
    f=side
    cy(g,YD,0,0,0,R*.62,w*(.30 if front else .1),bev=.03)
    bm=bmesh.new(); pr=[(.625,.44),(.60,.455),(.575,.44),(.56,.36),(.50,.25 if front else .12),(.40,.23 if front else .10),(.36,.30 if front else .16),(.22,.40 if front else .22),(.0,.42 if front else .23)]; n=64; rg=[]
    for i in range(n): a=i/n*2*PI; rg.append([bm.verts.new((R*r*math.cos(a),R*r*math.sin(a),f*w*q)) for r,q in pr[:-1]])
    ct=bm.verts.new((0,0,f*w*pr[-1][1]))
    for i in range(n):
        for j in range(len(pr)-2): bm.faces.new((rg[i][j],rg[(i+1)%n][j],rg[(i+1)%n][j+1],rg[i][j+1]))
        bm.faces.new((rg[i][-1],rg[(i+1)%n][-1],ct))
    bmesh.ops.recalc_face_normals(bm,faces=bm.faces); fin(bm,'rim',YD,g); bolts(g,GR,0,0,f*w*(.245 if front else .115),R*.45,20,.045,.09); bolts(g,GR,0,0,f*w*(.42 if front else .235),R*.14,8,.035,.05); return g
def truck(root):
    t=root; bx(t,GR,-.2,2.45,1.05,11.4,.85,.45); bx(t,GR,-.2,2.45,-1.05,11.4,.85,.45); [bx(t,GR,x,2.4,0,.4,.6,2.2) for x in(-5,-1.6,1.2,3.6)]
    bx(t,YD,5.35,1.95,0,.75,1.05,6.3,r=.08); bx(t,BK,5.76,1.95,0,.06,.5,3.2)
    # radiator, grille, shroud
    bx(t,YE,4.7,3.85,0,2.0,2.35,3.5,r=.08); bx(t,BK,5.71,3.85,0,.04,2.0,3.05); [bx(t,GR,5.75,2.98+i*.125,0,.05,.035,3.0,r=.008) for i in range(15)]; [bx(t,GR,5.78,3.85,-1.45+i*.58,.05,2.0,.05,r=.01) for i in range(6)]
    [bx(t,YE,5.76,3.85,q*1.62,.14,2.3,.16) for q in(-1,1)]; bx(t,YE,5.76,4.98,0,.14,.16,3.4); bx(t,YE,5.76,2.76,0,.14,.16,3.4)
    for q in(-1,1):
        plate(t,YE,[(2.3,4.75),(5.55,4.75),(5.75,4.45),(5.75,3.55),(5.55,3.5),(5.45,4.28),(5.0,4.5),(2.75,4.5),(2.2,3.6),(2.0,3.65)],2.1,q*2.95)
        bx(t,BK,5.80,3.95,q*2.95,.1,.42,1.5); [ (cy(t,GR,5.86,3.95,q*(2.62+k*.66),.19,.09,'x',24),cy(t,LT,5.905,3.95,q*(2.62+k*.66),.155,.02,'x',24)) for k in(0,1)]
        cy(t,GR,5.78,2.02,q*2.6,.16,.09,'x',20); cy(t,LT,5.83,2.02,q*2.6,.125,.02,'x',20)
        # suspension cylinder, stairs with handrail
        rod(t,GR,(3.75,1.7,q*1.9),(3.65,4.3,q*1.75),.23,20); rod(t,WH,(3.75,1.5,q*1.92),(3.7,2.6,q*1.85),.17,20)
        a,b=V((6.05,.95,q*3.35)),V((5.95,4.75,q*2.05))
        for dz in(-.33,.33): rod(t,YD,a+V((0,0,dz)),b+V((0,0,dz)),.045)
        for i in range(10): c=a.lerp(b,(i+.4)/10); bx(t,GR,c.x+.02,c.y,c.z,.26,.045,.66,r=.01)
        for dz in(-.38,.38): rod(t,YE,a+V((.28,1.1,dz)),b+V((.25,1.0,dz)),.028); [rod(t,YE,a.lerp(b,k)+V((.03,0,dz)),a.lerp(b,k)+V((.27,1.05,dz)),.024) for k in(.05,.5,.97)]
    bx(t,YD,3.95,4.86,0,3.75,.12,7.9); [bx(t,GR,5.0,4.94,-3.8+i*.4,1.5,.03,.06,r=.008) for i in range(20)]
    # cab, air filters, cabinet, mirrors, exhaust
    bx(t,YE,3.6,5.35,2.45,1.9,.85,1.95,r=.07); [bx(t,YE,3.6+a*.87,6.2,2.45+b*.9,.13,1.1,.13) for a in(-1,1) for b in(-1,1)]; bx(t,BK,3.6,6.2,2.45,1.62,1.0,1.68); bx(t,GL,4.50,6.2,2.45,.03,1.0,1.7); bx(t,GL,3.6,6.2,3.39,1.65,1.0,.03); bx(t,GL,3.6,6.2,1.51,1.65,1.0,.03); bx(t,WH,3.62,6.82,2.45,2.25,.16,2.2,r=.05); rod(t,BK,(4.55,5.8,2.2),(4.55,6.4,2.75),.02)
    for q in(-2.0,-3.0): cy(t,YD,4.55,5.55,q,.40,1.15,'y',32); cy(t,BK,4.55,6.2,q,.44,.18,'y',32)
    bx(t,YE,3.2,5.5,-2.5,1.2,1.15,2.2,r=.05); cy(t,GR,3.1,5.7,-.3,.32,1.7,'y',28); cy(t,WORN,3.9,5.5,-.6,.14,1.2,'y',18); bx(t,YD,3.4,5.25,.5,1.0,.65,1.0)
    for q in(-1,1): rod(t,GR,(5.7,5.0,q*3.9),(5.95,6.15,q*4.15),.03); bx(t,BK,5.97,5.85,q*4.17,.09,.75,.42,ry=q*.2); bx(t,GL,5.915,5.85,q*4.17,.01,.66,.35,ry=q*.2)
    P=[(5.78,-3.85+i*.77) for i in range(11)]
    for x,z in P: rod(t,YE,(x,4.9,z),(x,5.95,z),.026)
    for y in(5.42,5.95):
        rod(t,YE,(5.78,y,-3.87),(5.78,y,3.87),.03); [rod(t,YE,(2.3,y,q*3.87),(5.78,y,q*3.87),.03) for q in(-1,1)]
    for q in(-1,1): [rod(t,YE,(2.3+i*.87,4.9,q*3.87),(2.3+i*.87,5.95,q*3.87),.026) for i in range(4)]
    [hose(t,BK,[(2.4,2.9,z),(2.9,3.3,z+.1),(3.4,2.8,z+.2),(3.9,3.4,z+.15)],.045) for z in(1.35,1.6,-1.4,-1.7)]
    cy(t,YD,.6,2.3,2.4,.62,2.4,'x',32); cy(t,YD,.6,2.3,-2.4,.62,2.4,'x',32); [cy(t,GR,.6+k,2.3,q*2.4,.635,.09,'x',32) for k in(-.8,.8) for q in(-1,1)]
    cy(t,GR,-2.9,1.95,0,.95,3.0,'z',32); [rod(t,GR,(-.6,2.2,q*1.35),(.9,4.6,q*1.35),.22,20) for q in(-1,1)]
    # dump body
    B=empty('body',t); sd=[(-6.7,5.15),(-5.9,3.75),(-1,3.25),(1.95,3.45),(2.7,7.35),(-6.95,6.6)]
    for q in(-1,1):
        plate(B,YE,sd,.10,q*3.95)
        for i in range(9): xx=-5.9+i*.98; bx(B,YE,xx,5.2-.02*abs(i-5),q*4.09,.17,2.75,.22,rz=-.03,r=.05)
        bx(B,YE,-2.1,6.98,q*4.06,9.75,.34,.40,rz=.078,r=.07); bx(B,YD,-2.0,3.7,q*4.05,7.6,.3,.3,r=.05)
    plate(B,YD,[(-6.7,5.15),(-5.9,3.72),(-1,3.2),(2.0,3.42),(2.0,3.6),(-1,3.42),(-5.8,3.95),(-6.6,5.25)],7.9)
    bx(B,YE,2.33,5.4,0,.16,4.0,7.9,rz=-.19); [bx(B,YE,2.5,5.4,-3.2+i*1.28,.2,3.8,.22,rz=-.19) for i in range(6)]
    bx(B,YE,4.3,7.48,0,3.7,.12,8.0,rz=.03); [bx(B,YE,4.3,7.6,-3.3+i*1.32,3.65,.16,.24,rz=.03,r=.05) for i in range(6)]; bx(B,YE,6.15,7.52,0,.2,.36,8.0,r=.06); [bx(B,YE,4.3,7.62,q*3.95,3.7,.42,.14) for q in(-1,1)]
    [plate(B,BK,[(-1.05,3.0),(-1.0,1.9),(-1.12,1.85),(-1.2,3.0)],1.6,q*3.0) for q in(-1,1)]
    for q in(-1,1): wheel(t,3.72,1.95,q*3.25,1.95,1.35,q,True,.3*q); wheel(t,-2.9,1.95,q*3.42,1.95,1.25,q,False,.9); wheel(t,-2.9,1.95,q*1.98,1.95,1.25,q,False,.2)
    return B
def digger(root):
    g=root
    for q in(-1,1):
        bx(g,GR,0,.95,q*3.0,7.6,.8,.9); [cy(g,WORN,x,.95,q*3.0,.78,.9,'z',28) for x in(-4.1,4.1)]; [cy(g,WORN,-3+i*1.0,.42,q*3.0,.34,.9,'z',20) for i in range(7)]
        n=52; per=2*8.2+2*PI*.9
        for i in range(n):
            u=i/n*per
            if u<8.2: x,y,a=-4.1+u,1.88,0
            elif u<8.2+PI*.9: k=(u-8.2)/.9; x,y,a=4.1+.93*math.sin(k),.95+.93*math.cos(k),-k
            elif u<16.4+PI*.9: x,y,a=4.1-(u-8.2-PI*.9),.05,0
            else: k=(u-16.4-PI*.9)/.9; x,y,a=-4.1-.93*math.sin(k),.95-.93*math.cos(k),-k
            bx(g,WORN,x,y,q*3.0,.34,.09,1.25,rz=a,r=.015); bx(g,WORN,x,y+.0,q*3.0,.07,.2,1.22,rz=a,r=.015)
    bx(g,GR,0,1.5,0,3.8,.9,5); cy(g,GR,0,2.2,0,1.9,.6,'y',48)
    h=empty('house',g,(0,2.55,0)); bx(h,GR,-.8,.15,0,9,.4,5.6)
    bx(h,YE,-2.2,1.75,0,7.2,2.8,6.0,r=.16); bx(h,YD,-5.75,1.6,0,1.5,2.6,6.2,r=.45); [bx(h,BK,-2.6,1.85,q*3.02,3.8,1.5,.05) for q in(-1,1)]; [bx(h,GR,-2.6,1.2+i*.15,q*3.06,3.8,.04,.05,rx=.4,r=.008) for i in range(9) for q in(-1,1)]
    for q in(-1,1): [bx(h,YD,-2.2+k,1.75,q*3.02,.06,2.6,.05) for k in(-2.4,2.2)]
    [ (cy(h,GR,-3.4,3.6,z,.24,1.3,'y',24),cy(h,WORN,-3.4,4.6,z,.15,1.0,'y',20)) for z in(-1.5,-.7)]; bx(h,YE,-1.2,3.35,-.8,2.4,.45,2.6,r=.08)
    # panels, seams, handles, side walkway, counterweight lugs
    for q in(-1,1):
        [bx(h,BK,x,1.75,q*3.005,.035,2.5,.02,r=.004) for x in(-5.0,-3.9,-1.0,.1,1.1)]; [bx(h,BK,-2.2,y,q*3.005,6.9,.03,.02,r=.004) for y in(.62,2.85)]; [rod(h,BK,(x,1.5,q*3.09),(x,2.0,q*3.09),.02) for x in(-.75,.35,-3.7)]; [bx(h,GR,x,y,q*3.03,.12,.16,.05,r=.01) for x in(-3.9,-1.0) for y in(.9,2.55)]
        bx(h,GR,-2.2,.28,q*3.35,7.2,.06,.7,r=.01); [rod(h,YE,(-5.6+i*1.36,.3,q*3.66),(-5.6+i*1.36,1.35,q*3.66),.022) for i in range(6)]; [rod(h,YE,(-5.6,y,q*3.66),(1.2,y,q*3.66),.022) for y in(.85,1.35)]
        [cy(h,GR,-6.2,1.0+k,q*2.2,.16,.35,'x',18) for k in(0,1.2)]
    bx(h,BK,-6.52,1.5,0,.03,.8,3.2); [bx(h,GR,-3.0+i*.9,3.25,1.4,.7,.12,1.3,r=.03) for i in range(3)]
    [bx(h,YD,1.8+k,3.0,2.97,.9,.75,.05) for k in(-.5,.5)]; rod(h,BK,(2.4,5.5,1.2),(2.4,6.6,1.2),.02)
    # cab
    bx(h,YE,1.75,2.2,2.0,2.4,2.6,1.9,r=.1); bx(h,BK,1.8,4.35,2.0,2.2,1.8,1.7); bx(h,GL,2.96,4.2,2.0,.04,2.2,1.6); [bx(h,GL,1.8,4.4,2.0+q*.92,2.0,1.6,.04) for q in(-1,1)]; [bx(h,YE,1.8+a*1.12,4.35,2.0+b*.9,.14,1.95,.14) for a in(-1,1) for b in(-1,1)]; bx(h,WH,1.8,5.42,2.0,2.7,.18,2.2,r=.06); [cy(h,LT,3.12,5.3,2.0+k,.11,.05,'x',18) for k in(-.7,-.3,.3,.7)]; [bx(h,GR,3.05,3.4+i*.2,2.0,.05,.03,1.7,r=.008) for i in range(9)]
    for z in(-2.9,2.9):
        for y in(3.75,4.25): rod(h,YE,(-5.4,y,z),(.3,y,z),.028)
        [rod(h,YE,(-5.4+i*1.14,3.1,z),(-5.4+i*1.14,4.25,z),.026) for i in range(6)]
    B=empty('boom',h,(2.4,1.5,-.5)); plate(B,YE,[(-.65,-.55),(-.6,.6),(.6,1.35),(4.3,2.35),(5.6,2.2),(10.6,.62),(11.05,.1),(10.7,-.5),(5.4,.75),(4.5,.75),(.8,-.45)],1.35,bev=.05); [plate(B,YD,[(4.2,.8),(4.2,1.7),(5.1,1.8),(5.1,.85)],1.62) ]; [cy(B,GR,x,y,0,r,1.9,'z',28) for x,y,r in((0,0,.42),(10.7,.05,.32),(4.65,1.25,.27))]; [bx(B,YE,4.9+k*.0,2.5,q*.42,.8,.75,.14) for k in(0,) for q in(-1,1)]
    [hose(B,BK,[(.3,1.35,z),(2.5,2.15,z),(5,2.65,z),(8,1.75,z),(10.3,1.05,z),(11.2,1.2,z)],.05) for z in(-.25,-.1,.1,.25)]
    K=empty('stick',B,(10.7,.05,0)); plate(K,YE,[(-2.0,1.0),(-1.85,.1),(-.3,-.62),(6.3,-.36),(6.55,0),(6.3,.36),(.5,1.2)],1.0,bev=.05); [cy(K,GR,x,y,0,r,1.5,'z',28) for x,y,r in((-1.6,.65,.24),(6.2,0,.24),(.7,1.1,.22),(4.9,.1,.2))]
    Q=empty('bucket',K,(6.2,0,0)); out=[(.35,.55),(.55,-.6),(.1,-1.75),(-.9,-2.45),(-2.1,-2.5),(-3.55,-1.95)]
    inn=[(-3.5,-1.85),(-2.1,-2.36),(-.95,-2.3),(-.05,-1.65),(.38,-.6),(.18,.5)]
    def curve(q,n=7):
        o=[]
        for i in range(len(q)-1):
            a,b,c,d=q[max(0,i-1)],q[i],q[i+1],q[min(len(q)-1,i+2)]
            for k in range(n): t=k/n; o.append(tuple(.5*(2*b[z]+(c[z]-a[z])*t+(2*a[z]-5*b[z]+4*c[z]-d[z])*t*t+(3*b[z]-a[z]-3*c[z]+d[z])*t**3) for z in(0,1)))
        return o+[q[-1]]
    so=out; out=curve(out); inn=curve(inn)
    plate(Q,WORN,out+inn,3.7,bev=.02); [plate(Q,WORN,out+[(-2.4,-.6),(-.3,.6)],.13,q*1.9) for q in(-1,1)]; [bx(Q,WORN,-2.35+.02,-.72,q*1.9,3.0,.26,.2,rz=.50+0.0) for q in()]
    [bx(Q,WORN,-3.85,-1.82,-1.65+i*.66,.95,.22,.27,rz=-.38,r=.07) for i in range(6)]; [bx(Q,GR,.1,.45,q*.62,1.0,1.1,.16) for q in(-1,1)]; [bx(Q,WORN,-1.6,-2.55,-1.4+i*.93,1.5,.07,.22,rz=-.02) for i in range(4)]; [bx(Q,GR,-1.9,-1.55,q*1.98,3.2,.24,.05,rz=.42) for q in(-1,1)]
    link1=[]
    def ram(par,r1,r2): return par,r1,r2
    def cyl(a_o,a,b_o,b,r,k=.56):
        A=empty('ra',a_o,a); E=empty('rb',b_o,b)
        for (o,e,rad,m,s0) in((A,E,r,YE,0),(E,A,r*.56,'chrome',0)):
            bm=bmesh.new(); L=k if o is A else 1-k+.02; bmesh.ops.create_cone(bm,cap_ends=True,segments=24,radius1=rad,radius2=rad,depth=1); bmesh.ops.translate(bm,vec=(0,0,.5),verts=bm.verts); q=fin(bm,'ram',YE if m is YE else CH,o); link1.append((q,o,e,L))
        return A
    CHs=N('chrome'); CHs.bsdf(Base_Color=(.6,.58,.55,1),Metallic=1.,Roughness=.22); CH=CHs.m
    cyl(h,(3.3,.5,-1.45),B,(4.65,1.25,-.95),.26); cyl(h,(3.3,.5,.45),B,(4.65,1.25,.95),.26); cyl(B,(4.9,2.75,0),K,(-1.6,.65,0),.23); cyl(K,(.7,1.35,0),Q,(.25,.85,0),.2)
    return h,B,K,Q,link1
def rams(l):
    bpy.context.view_layer.update()
    for q,o,e,L in l:
        d=o.matrix_world.inverted()@e.matrix_world.translation; q.rotation_mode='QUATERNION'; q.rotation_quaternion=d.to_track_quat('Z','Y'); q.scale=(1,1,d.length*L)
# ---------------- placing: truck faces +x; the excavator stands on a bank behind it and reaches over
UP=(PI/2,0,0); BANK=3.6; DY=15.5
def gz(x,y):
    p=V((x,y,0)); z=.30*(MN.fractal(p*.11,1,2,5))+.09*MN.fractal(p*.9,1,2,5)
    z*=min(1,max(.25,(abs(y)-0)/9)) if y<9 else 1
    edge=8.7+.8*MN.noise(V((y*.22,3,0)))+.4*MN.noise(V((y*.9,8,0))); k=min(1,max(0,(-x-edge)/1.9)); k=max(k,min(1,max(0,(y-14-1.5*MN.noise(V((x*.2,1,0))))/4))); k=k*k*(3-2*k); z+=BANK*k
    for tx in(-3.4,3.4): # wheel ruts along the truck's path
        z-=.10*math.exp(-((y-tx)/.8)**2)*(x>-7)
    for bx_,by,r,hh in((15,9,5,1.4),(-27,9,9,3.),(24,-2,7,1.3),(-20,-13,6,1.6)):
        d=math.hypot(x-bx_,y-by)/r
        if d<1: z+=hh*(1-d*d)**1.6*(1+.4*MN.fractal(p*.8,1,2,4))
    return z
def ground():
    # fine near the machines, coarser far away
    bm=bmesh.new(); xs=[]; 
    def ax(lo,hi,a,b,fi,co):
        r=[lo]; 
        while r[-1]<hi: x=r[-1]; r.append(x+(fi if a<x<b else min(co,fi+.09*max(a-x,x-b,0))))
        return r
    X=ax(-95,90,-22,16,.12,3.); Y=ax(-36,85,-23,8,.12,3.); vs=[[bm.verts.new((x,y,gz(x,y))) for y in Y] for x in X]
    for i in range(len(X)-1):
        for j in range(len(Y)-1): bm.faces.new((vs[i][j],vs[i+1][j],vs[i+1][j+1],vs[i][j+1]))
    s=N('ground'); g=s.n('NewGeometry'); P=g.outputs['Position']; a=s.n('Mapping',Vector=P,Scale=(.16,)*3); b=s.n('Mapping',Vector=P,Scale=(.21,)*3,Rotation=(0,0,.7)); f=s.ramp(s.noise(P,.35,6),.42,.58).outputs[0]
    c=s.mix(f,s.img('rocky_trail_Diffuse.jpg',a,box=True).outputs[0],s.img('dry_ground_rocks_Diffuse.jpg',b,box=True).outputs[0]); nn=s.mix(f,s.img('rocky_trail_nor_gl.jpg',a,True,True).outputs[0],s.img('dry_ground_rocks_nor_gl.jpg',b,True,True).outputs[0])
    c=s.mix(.55,c,s.mix(1.,c,(1.12,.92,.76,1),'MULTIPLY')); st=s.n('SeparateXYZ',Vector=g.outputs['Normal']).outputs[2]; q=s.n('Mapping',Vector=P,Scale=(.2,)*3); c=s.mix(s.ramp(st,.6,.85).outputs[0],s.mix(1.,s.img('quarry_wall_Diffuse.jpg',q,box=True).outputs[0],(1.,.88,.78,1),'MULTIPLY'),c)
    s.bsdf(Base_Color=c,Roughness=.96,Normal=s.n('NormalMap',Strength=1.3,Color=nn)); return fin(bm,'ground',s.m,None)
def imp(n):
    k=set(bpy.data.objects); bpy.ops.import_scene.gltf(filepath=f'{HERE}/as/{n}/{n}.gltf'); r=[o for o in bpy.data.objects if o not in k and o.type=='MESH']
    for o in r:
        o.data.transform(o.matrix_world); o.parent=None; o.matrix_world=Matrix(); vs=[v.co for v in o.data.vertices]; c=V([(max(v[i] for v in vs)+min(v[i] for v in vs))/2 for i in range(3)]); o.data.transform(Matrix.Translation(-c))
        for u in list(o.users_collection): u.objects.unlink(o)
        for m in o.data.materials:
            t=m.node_tree; b=next(x for x in t.nodes if x.type=='BSDF_PRINCIPLED'); l=b.inputs['Base Color'].links
            if l and 'tinted' not in m:
                m['tinted']=1; x=t.nodes.new('ShaderNodeMix'); x.data_type='RGBA'; x.blend_type='MULTIPLY'; x.inputs[0].default_value=1; t.links.new(l[0].from_socket,x.inputs[6]); x.inputs[7].default_value=(.98,.86,.75,1); t.links.new(x.outputs[2],b.inputs['Base Color'])
    for o in list(bpy.data.objects):
        if o not in k and o not in r: bpy.data.objects.remove(o)
    return [o.data for o in r]
def put(me,loc,sc,rot=None): o=bpy.data.objects.new('rk',me); o.location=loc; o.scale=(sc,)*3 if not hasattr(sc,'__len__') else sc; o.rotation_euler=rot or (random.uniform(0,6.3),random.uniform(0,6.3),random.uniform(0,6.3)); return link(o)
def ease(a,b,x): x=min(1,max(0,(x-a)/(b-a))); return x*x*(3-2*x)
BUCK=[(1,-.62),(36,-.62),(74,1.35),(92,1.72),(116,1.72)]
def bang(f):
    for (a,p),(b,q) in zip(BUCK,BUCK[1:]):
        if f<=b: return p+(q-p)*ease(a,b,f)
    return BUCK[-1][1]
def build():
    ground(); T=empty('truck',None,(0,0,.02),UP); body=truck(T)
    G=empty('digger',None,(-14.7,0,BANK+.05),UP); hs,Bm,St,Bu,rl=digger(G); hs.rotation_euler=(0,0,0)
    # arm pose: bucket hinge over the far half of the truck body
    tgt=(14.3,8.5); bxo,byo=2.4,2.55+1.5; dx,dy=tgt[0]-bxo,tgt[1]-byo; d=math.hypot(dx,dy); L1,L2=10.7,6.2; A=math.acos((L1*L1+d*d-L2*L2)/(2*L1*d)); b0=math.atan2(dy,dx)+A; ex,ey=L1*math.cos(b0),L1*math.sin(b0); k0=math.atan2(dy-ey,dx-ex)-b0
    for f in range(F0,F1+1):
        w=.005*math.sin(f*.9)*ease(52,62,f)*(1-ease(78,100,f)); dr=.05*ease(44,76,f)
        Bm.rotation_euler=(0,0,b0+dr+w); St.rotation_euler=(0,0,k0+dr*.6); Bu.rotation_euler=(0,0,bang(f)-(b0+k0)-1.6*dr); [o.keyframe_insert('rotation_euler',frame=f) for o in(Bm,St,Bu)]
        S.frame_set(f); rams(rl)
        for q,*_ in rl: q.keyframe_insert('rotation_quaternion',frame=f); q.keyframe_insert('scale',frame=f)
    S.frame_set(1); bpy.context.view_layer.update()
    # scanned rock everywhere
    bl=[m for n in('02','03','04','05','06') for m in imp('namaqualand_boulder_'+n)]; sm=imp('rock_07')+imp('rock_09')+bl[:]; cl1=imp('namaqualand_cliff_01'); cl2=imp('namaqualand_cliff_02'); fa=imp('rock_face_01')+imp('rock_face_02')
    siz={m.name:max((max(v.co[i] for v in m.vertices)-min(v.co[i] for v in m.vertices)) for i in range(3)) for m in bl+sm}
    for i in range(5200): # stones on the ground, denser near the lens and along the bank
        x,y=(random.uniform(-20,18),random.uniform(-16,9)) if i<4600 else (random.uniform(-50,50),random.uniform(12,50)); s=.035+.30*random.random()**6
        if abs(abs(y)-3.3)<1.1 and s>.12: continue
        m=random.choice(sm); put(m,(x,y,gz(x,y)+s*.12),s/siz[m.name])
    for i in range(420): y=random.uniform(-22,14); x=-8.55+random.gauss(0,.42); s=.16+.75*random.random()**3.5; s=min(s,.4) if abs(y)<5 else s; m=random.choice(bl); put(m,(x,y,gz(x,y)+s*.1),s/siz[m.name])
    for x,y,s in((-8.4,-9.5,1.7),(-10.6,-12,1.2),(12.6,9,1.9),(10.2,11,1.3),(-6.4,-12.5,.8),(15.5,6.4,1.),(6.5,-14.5,.5),(-1.5,-15.5,.35)): m=random.choice(bl); put(m,(x,y,gz(x,y)+s*.2),s/siz[m.name])
    for r,(y0,z0,sc) in enumerate(((34,3.6,1.15),(50,11,1.5),(68,20,1.9))): # benches of the pit wall
        for i in range(-7,8):
            m=cl2[0]; o=put(m,(i*17.*sc+random.uniform(-2,2)+r*6,y0+random.uniform(-1.5,1.5),z0+3.0*sc),(sc*random.uniform(.95,1.15),sc,sc*random.uniform(1.0,1.35)),(0,0,random.choice((0,PI))+random.uniform(-.16,.16)))
        bm=bmesh.new(); bmesh.ops.create_grid(bm,x_segments=90,y_segments=14,size=1)
        for v in bm.verts: X,Y=v.co.x*190,y0+2.2+6.5*(1+v.co.y); v.co=V((X,Y,z0+6.6*sc+.7*MN.fractal(V((X,Y,0))*.12,1,2,4)))
        b2=bmesh.new(); bmesh.ops.create_grid(b2,x_segments=260,y_segments=26,size=1)
        for v in b2.verts: X,Z=v.co.x*190,v.co.y; q=V((X,Z*7,r*9)); v.co=V((X,y0+1.9+1.6*MN.fractal(q*.16,1,2,5)+.5*MN.fractal(q*.7,1,2,4)+Z*.8,z0-1.5+(Z+1)/2*(6.9*sc+1.5)))
        fin(b2,'back',scan('back%d'%r,'quarry_wall',.10,(1.0,.84,.72,1),nstr=1.4),None)
        fin(bm,'bench',scan('bench%d'%r,'dry_ground_rocks',.14,(1.05,.9,.76,1)),None)
    for i in range(16): put(random.choice(cl1),(-60+i*8.2,46+random.uniform(-2,2),8+random.uniform(-1,1)),1.2,(0,0,random.uniform(0,6.3)))
    # ---- load: rocks already in the truck and rocks in the bucket, all with physics
    bpy.ops.rigidbody.world_add(); rw=S.rigidbody_world; rw.collection=bpy.data.collections.new('rb'); rw.substeps_per_frame=14; rw.solver_iterations=16; rw.point_cache.frame_start=1; rw.point_cache.frame_end=F1
    hull={}
    def hullm(m):
        if m.name in hull: return hull[m.name]
        bm=bmesh.new(); vs=m.vertices; [bm.verts.new(vs[i].co*(.97/siz[m.name])) for i in random.Random(1).sample(range(len(vs)),min(90,len(vs)))]; h=bmesh.ops.convex_hull(bm,input=bm.verts); bmesh.ops.delete(bm,geom=list({e for e in h['geom_interior']+h['geom_unused'] if isinstance(e,bmesh.types.BMVert)}),context='VERTS'); me=bpy.data.meshes.new('hull'); bm.to_mesh(me); bm.free(); hull[m.name]=me; return me
    def rb(o,kind,shape,mass=1.,kin=False):
        rw.collection.objects.link(o); r=o.rigid_body
        if r is None:
            with bpy.context.temp_override(object=o,active_object=o,selected_objects=[o]): bpy.ops.rigidbody.object_add()
            r=o.rigid_body
        r.type=kind; r.collision_shape=shape; r.friction=.5; r.restitution=.08; r.mass=mass; r.kinematic=kin; r.use_margin=True; r.collision_margin=.012; r.linear_damping=.05; r.angular_damping=.2
    # collision boxes (thick, invisible)
    def wall(p,x,y,z,a,b,c,rz=0,kin=False): o=bx(p,YE,x,y,z,a,b,c,rz=rz,r=0.0001); o.hide_render=True; o.name='col'; bpy.context.view_layer.update(); rb(o,'PASSIVE','BOX',1,kin); return o
    wall(body,-1.9,3.1,0,9.5,.7,8.4); wall(body,-6.6,4.3,0,2.2,.6,8.4,rz=-1.0); wall(body,2.62,5.4,0,.5,4.4,8.4,rz=-.19); [wall(body,-2,5.3,q*4.2,10,4.2,.5) for q in(-1,1)]
    import itertools
    ot=[(.35,.55),(.55,-.6),(.1,-1.75),(-.9,-2.45),(-2.1,-2.5),(-3.55,-1.95)]
    for (x1,y1),(x2,y2) in zip(ot,ot[1:]):
        L=math.hypot(x2-x1,y2-y1); a=math.atan2(y2-y1,x2-x1); nx,ny=math.sin(a),-math.cos(a); cxx,cyy=(x1+x2)/2,(y1+y2)/2; sg=1 if (nx*(cxx+1.3)+ny*(cyy+1.1))>0 else -1; wall(Bu,cxx+sg*nx*.12,cyy+sg*ny*.12,0,L+.15,.34,4.1,rz=a,kin=True)
    [wall(Bu,-1.4,-1.0,q*2.02,4.6,3.6,.3,kin=True) for q in(-1,1)]
    act=[]
    def rock(p,s): m=random.choice(bl); o=bpy.data.objects.new('ld',hullm(m)); o.location=p; o.scale=(s,)*3; o.rotation_euler=[random.uniform(0,6.3) for _ in range(3)]; link(o); rb(o,'ACTIVE','CONVEX_HULL',2600*.45*s**3); act.append((o,m)); return o
    BM=body.matrix_world.copy(); n=0
    random.seed(11)
    for layer in range(8):
        for ix in range(9):
            for iz in range(8):
                if random.random()<.12: continue
                s=.42+.5*random.random()**2.2; x=-5.4+ix*.9+random.uniform(-.2,.2); z=-3.3+iz*.95+random.uniform(-.2,.2); y=4.15+layer*.8
                if x<-5 and layer<2: continue
                if layer>=5 and (abs(z)>2.7-(layer-5)*.7 or abs(x+2)>3.1-(layer-5)*.7): continue
                rock(BM@V((x,y,z)),s)
    bpy.context.view_layer.update(); QM=Bu.matrix_world.copy()
    for layer in range(11):
        for ix in range(8):
            for iz in range(9):
                s=.17+.52*random.random()**3.2; p=V((-3.1+ix*.44,-1.95+layer*.42,-1.62+iz*.40))
                if p.y< -1.9+.35*abs(p.x+1.4): continue
                rock(QM@(p+V([random.uniform(-.08,.08) for _ in range(3)])),s)
    print('rocks',len(act),flush=True)
    for f in range(1,F1+1):
        S.frame_set(f); 
        if f%10==0: print('sim',f,flush=True)
        for o,m in act: o['f%d'%f]=[x for r in o.matrix_world for x in r]
    for o in list(rw.collection.objects): rw.collection.objects.unlink(o)
    bpy.ops.rigidbody.world_remove()
    bad=0; ok=[]
    for o,m in act: # anything the first squeeze threw out is taken away
        q=o['f34']; p=(q[3],q[7],q[11]); q2=o['f33']; sp=math.dist(p,(q2[3],q2[7],q2[11])); e=o['f%d'%F1]; good=-9<p[0]<3.6 and abs(p[1])<4 and p[2]>3.2 and sp<.35 and e[11]>3.2 and -7.5<e[3]<3.5 and abs(e[7])<4.2
        if good: ok.append((o,m))
        else: bad+=1; bpy.data.objects.remove(o)
    act=ok; print('kept',len(act),'removed',bad,flush=True)
    for o,m in act:
        o.rotation_mode='QUATERNION'; o.data=m; k=1/siz[m.name]
        for f in range(1,F1+1):
            q=o['f%d'%f]; M=Matrix((q[0:4],q[4:8],q[8:12],q[12:16])); l,r,s=M.decompose(); o.location=l; o.rotation_quaternion=r; o.scale=s*k; o.keyframe_insert('location',frame=f); o.keyframe_insert('rotation_quaternion',frame=f)
            del o['f%d'%f]
    # ---- light and camera
    w=bpy.data.worlds.new('w'); S.world=w; w.use_nodes=True; t=w.node_tree; e=t.nodes.new('ShaderNodeTexEnvironment'); e.image=bpy.data.images.load(f'{HERE}/as/tex/quarry_01_puresky.hdr'); mp=t.nodes.new('ShaderNodeMapping'); tc=t.nodes.new('ShaderNodeTexCoord'); t.links.new(tc.outputs[0],mp.inputs[0]); t.links.new(mp.outputs[0],e.inputs[0]); bgd=next(x for x in t.nodes if x.type=='BACKGROUND'); mm=t.nodes.new('ShaderNodeMix'); mm.data_type='RGBA'; mm.inputs[0].default_value=.62; lp=t.nodes.new('ShaderNodeLightPath'); mr=t.nodes.new('ShaderNodeMapRange'); mr.inputs[3].default_value=.42; mr.inputs[4].default_value=.92; t.links.new(lp.outputs['Is Camera Ray'],mr.inputs[0]); t.links.new(mr.outputs[0],bgd.inputs[1]); t.links.new(e.outputs[0],mm.inputs[6]); mm.inputs[7].default_value=(.62,.80,1.0,1); t.links.new(mm.outputs[2],bgd.inputs[0]); mp.inputs['Rotation'].default_value=(0,0,1.2); bgd.inputs[1].default_value=.75; w['bg']=1
    l=bpy.data.lights.new('sun','SUN'); l.energy=6.0; l.angle=.0095; l.color=(1,.92,.81); o=bpy.data.objects.new('sun',l); o.rotation_euler=V((-.55,.42,-.52)).to_track_quat('-Z','Y').to_euler(); link(o)
    c=bpy.data.cameras.new('cam'); cam=bpy.data.objects.new('cam',c); link(cam); S.camera=cam; c.lens=37; c.sensor_width=36; c.dof.use_dof=True; c.dof.aperture_fstop=.9; c.clip_end=600
    for f in range(F0-1,F1+2):
        k=(f-42)/72; nz=lambda s,a: a*(MN.noise(V((f*.035,s,0)))+.35*MN.noise(V((f*.13,s+5,0)))); p=V((12.6-1.3*k,-25.5+1.1*k,3.6+.35*k))+V((nz(1,.05),nz(2,.05),nz(3,.05))); tg=V((-3.6-.4*k,0,6.6))+V((nz(7,.14),nz(8,.1),nz(9,.12)))
        cam.location=p; cam.rotation_mode='QUATERNION'; cam.rotation_quaternion=(tg-p).to_track_quat('-Z','Y'); cam.keyframe_insert('location',frame=f); cam.keyframe_insert('rotation_quaternion',frame=f)
    c.dof.focus_distance=27
    import numpy as np
    X=np.zeros((F1,len(act),3))
    for f in range(1,F1+1):
        S.frame_set(f); X[f-1]=[o.matrix_world.translation for o,m in act]
    np.savez(f'{HERE}/rocks.npz',x=X,s=np.array([max(o.dimensions) for o,m in act])); gap=(X[:,:,2]>7.6)&(X[:,:,2]<10); sp=np.zeros(gap.shape); sp[1:]=np.linalg.norm(np.diff(X,axis=0),axis=2)*24; print('falling per frame',[(f+1,int((sp[f]>2).sum())) for f in range(36,F1,6)])
    v=bpy.data.volumes.new('dust'); v.filepath=f'{HERE}/smoke/d_0002.vdb'; v.is_sequence=True; v.frame_duration=F1-1; v.frame_start=2; v.frame_offset=1; o=bpy.data.objects.new('dust',v); link(o)
    s=N('dust'); a=s.n('Attribute',attribute_name='density'); vs=s.n('VolumePrincipled',Color=(.90,.80,.68,1),Anisotropy=.35); vs.inputs['Density Attribute'].default_value=''; s.set(vs.inputs['Density'],s.ma('MULTIPLY',a.outputs['Fac'],.85)); s.t.links.new(vs.outputs[0],s.out.inputs[1]); v.materials.append(s.m)
    haze()
    bpy.ops.wm.save_as_mainfile(filepath=f'{HERE}/mine.blend'); print('saved',flush=True)
def haze():
    s=N('haze'); v=s.n('VolumeScatter',Color=(.93,.95,1,1),Density=.0012,Anisotropy=.35); s.t.links.new(v.outputs[0],s.out.inputs[1]); bm=bmesh.new(); bmesh.ops.create_cube(bm,size=1); bmesh.ops.scale(bm,vec=(260,150,70),verts=bm.verts); fin(bm,'haze',s.m,None,(0,38,34),smooth=False)
def setup(w,h,spp):
    S=bpy.context.scene; S.render.resolution_x=w; S.render.resolution_y=h; S.cycles.samples=spp; S.cycles.use_denoising=True; S.cycles.denoiser='OPENIMAGEDENOISE'; S.cycles.max_bounces=5; S.cycles.diffuse_bounces=3; S.cycles.glossy_bounces=2; S.cycles.volume_bounces=1; S.cycles.use_adaptive_sampling=True; S.cycles.adaptive_threshold=.03; S.cycles.sample_clamp_indirect=6; S.render.use_motion_blur=True; S.render.motion_blur_shutter=.5; S.render.use_persistent_data=True; S.view_settings.view_transform='AgX'; S.view_settings.look='AgX - Medium High Contrast'; S.view_settings.exposure=.15; S.render.image_settings.file_format='PNG'; return S
if __name__=='__main__':
    m=sys.argv[1]
    if m=='build': build()
    else:
        bpy.ops.wm.open_mainfile(filepath=f'{HERE}/mine.blend')
        if m=='still': f,w,h,s,out=sys.argv[2:7]; S=setup(int(w),int(h),int(s)); S.frame_set(int(f)); S.render.filepath=os.path.abspath(out); bpy.ops.render.render(write_still=True)
        else:
            a,b,st,w,h,s=map(int,sys.argv[2:8]); S=setup(w,h,s)
            for f in range(a,b+1,st): S.frame_set(f); S.render.filepath=f'{HERE}/fr/{f:04d}.png'; bpy.ops.render.render(write_still=True)
