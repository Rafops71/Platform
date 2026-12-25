"""Scene Q: 1.e4 g6 2.Qh5?? gxh5 - the queen shown too early (4.75 s, 114 frames). chess.py build | render A B STEP W H SPP"""
import sys,os; MODE=sys.argv[1]; src=open('mine.py').read(); exec(src[:src.index("if __name__")]); o_=open('office.py').read(); exec(o_[o_.index("def key("):o_.index("def build4")]); FN=114; T2=2*PI; Q=.055
def piecewood(n,c1,c2,r):
    s=N(n); oi=s.n('ObjectInfo').outputs['Random']; P=s.n('TexCoord').outputs['Object']; off=s.n('CombineXYZ'); s.set(off.inputs[2],s.ma('MULTIPLY',oi,3.)); va=s.n('VectorMath',operation='ADD'); s.set(va.inputs[0],P); s.set(va.inputs[1],off.outputs[0]); m=s.n('Mapping',Vector=va.outputs[0],Scale=(60,60,9)); g=s.noise(m,1.6,7,.62); f=s.noise(s.n('Mapping',Vector=va.outputs[0],Scale=(500,500,40)),1.5,4,.6); k=s.mix(s.ma('PINGPONG',s.ma('MULTIPLY',g,4.),.5),c1,c2); k=s.mix(s.ma('MULTIPLY',s.ramp(f,.52,.75).outputs[0],.35),k,tuple(x*.55 for x in c1[:3])+(1,)); s.bsdf(Base_Color=k,Roughness=s.ma('ADD',r,s.ma('MULTIPLY',f,.14)),Coat_Weight=.35,Coat_Roughness=.18,Normal=s.n('Bump',Strength=.10,Distance=.0003,Height=f)); return s.m
B0=[(0,0),(.0185,0),(.0192,.0012),(.0192,.0050),(.0180,.0066),(.0168,.0076),(.0174,.0092),(.0168,.0112),(.0140,.0130)]
def prof(*p): return B0+list(p)
PR={'P':prof((.0095,.0170),(.0070,.0235),(.0060,.0290),(.0062,.0310),(.0102,.0322),(.0106,.0332),(.0100,.0342),(.0058,.0350),*[(.0092*math.sin(a),.0430-.0092*math.cos(a)) for a in [PI*(.25+.75*i/14) for i in range(15)]]),
 'R':prof((.0125,.0170),(.0106,.0260),(.0100,.0370),(.0104,.0395),(.0135,.0412),(.0137,.0425),(.0130,.0435),(.0138,.0450),(.0140,.0545),(.0132,.0550),(.0098,.0550),(.0092,.0500),(0,.0495)),
 'B':prof((.0115,.0175),(.0080,.0280),(.0064,.0400),(.0064,.0420),(.0112,.0433),(.0116,.0444),(.0108,.0455),(.0066,.0466),(.0062,.0480),(.0098,.0530),(.0106,.0575),(.0090,.0635),(.0050,.0685),(.0028,.0700),(.0040,.0720),(.0036,.0745),(0,.0758)),
 'Q':prof((.0130,.0180),(.0090,.0300),(.0070,.0460),(.0068,.0530),(.0070,.0545),(.0128,.0560),(.0132,.0572),(.0124,.0584),(.0078,.0596),(.0074,.0610),(.0096,.0700),(.0132,.0785),(.0135,.0800),(.0126,.0806),(.0104,.0785),(.0060,.0800),(.0030,.0815),(.0040,.0835),(.0036,.0860),(0,.0872)),
 'K':prof((.0135,.0180),(.0095,.0310),(.0074,.0490),(.0072,.0570),(.0074,.0585),(.0134,.0600),(.0138,.0613),(.0130,.0626),(.0082,.0638),(.0080,.0655),(.0108,.0770),(.0122,.0830),(.0112,.0848),(.0060,.0868),(.0030,.0880),(0,.0884))}
def make(kind,m):
    if kind!='H':
        o=lathe(m,PR[kind],64); 
        if kind=='K': rbox(o,m,0,0,.0935,.0034,.0030,.0120,.0009); rbox(o,m,0,0,.0945,.0100,.0030,.0034,.0009)
        if kind=='R': [rbox(o,m,.0118*math.cos(a),.0118*math.sin(a),.0565,.0044,.0062,.0045,.0006,rot=(0,0,a)) for a in [T2*i/6 for i in range(6)]]
        if kind=='Q': [cy(o,m,.0128*math.cos(a),.0128*math.sin(a),.0808,.0014,.0022,'z',12,bev=.0006) for a in [T2*i/10 for i in range(10)]]
        return o
    # knight: the outline of a horse's head, swollen in the middle, then smoothed
    o=lathe(m,prof((.0120,.0150),(.0110,.0160),(0,.0162)),64); pts=[(-.0125,.014),(-.0135,.024),(-.0120,.034),(-.0085,.044),(-.0050,.0520),(-.0035,.0600),(-.0010,.0555),(.0035,.0530),(.0085,.0480),(.0140,.0410),(.0165,.0360),(.0150,.0325),(.0115,.0320),(.0085,.0345),(.0040,.0350),(.0030,.0325),(.0065,.0270),(.0105,.0205),(.0120,.014)]
    bm=bmesh.new(); L=[]
    for y,sc_ in((-.0072,.62),(-.0058,.86),(-.003,.97),(0,1),(.003,.97),(.0058,.86),(.0072,.62)): cx,cz=0,.034; L.append([bm.verts.new((cx+(x-cx)*sc_,y*(1.25 if z<.03 else 1.),cz+(z-cz)*(sc_ if z>.02 else 1))) for x,z in pts])
    n=len(pts)
    for a,b in zip(L,L[1:]):
        for i in range(n): bm.faces.new((a[i],a[(i+1)%n],b[(i+1)%n],b[i]))
    bm.faces.new(L[0]); bm.faces.new(L[-1][::-1]); bmesh.ops.recalc_face_normals(bm,faces=bm.faces); h=fin(bm,'horse',m,o); r=h.modifiers.new('r','REMESH'); r.mode='VOXEL'; r.voxel_size=.0007; r.use_smooth_shade=True; q=h.modifiers.new('s','SMOOTH'); q.factor=.5; q.iterations=6
    for s_ in(-1,1): e=lathe(m,[(0,.0011),(.0007,.0009),(.0012,.0002),(.0012,0)],16,h,(.0052,s_*.0062,.0455)); e.rotation_euler=(-s_*PI/2,0,0)
    return o
def build():
    lt=piecewood('box',(.62,.40,.20,1),(.74,.53,.30,1),.28); dk=piecewood('ebony',(.030,.016,.010,1),(.060,.032,.020,1),.24); sq1=piecewood('maple',(.55,.36,.19,1),(.66,.46,.27,1),.30); sq2=piecewood('walnut',(.095,.045,.024,1),(.15,.075,.040,1),.30); fr=piecewood('frame',(.055,.026,.015,1),(.09,.045,.026,1),.26); tb=mat('table',(.035,.022,.016),.28,0,.10,260,.25)
    at=lambda f,r: ((f-3.5)*Q,(r-3.5)*Q)
    for f in range(8):
        for r in range(8): x,y=at(f,r); rbox(None,sq2 if (f+r)%2==0 else sq1,x,y,-.004,Q-.0003,Q-.0003,.008,.0003,2)
    w=8*Q; [rbox(None,fr,x,y,-.0045,a,b,.011,.0016,3) for x,y,a,b in((0,-w/2-.017,w+.068,.034),(0,w/2+.017,w+.068,.034),(-w/2-.017,0,.034,w),(w/2+.017,0,.034,w))]; rbox(None,tb,.1,.1,-.030,2.6,1.9,.040,.004)
    rk='RHBQKBHR'; R=random.Random(4); pc={}
    def put(k,m,f,r,face): o=make(k,m); x,y=at(f,r); o.location=(x+R.uniform(-.0015,.0015),y+R.uniform(-.0015,.0015),.0001); o.rotation_euler=(0,0,face+R.uniform(-.12,.12)); return o
    for f in range(8):
        a=put(rk[f],lt,f,0,PI/2); b=put(rk[f],dk,f,7,-PI/2); pc[(f,0)]=a; pc[(f,7)]=b
        put('P',lt,f,3 if f==4 else 1,0); pc[(f,6)]=put('P',dk,f,5 if f==6 else 6,0)
    E=lambda x:max(0,min(1,x))**2*(3-2*max(0,min(1,x))); qn=pc[(3,0)]; pw=pc[(6,6)]; p0,p1=V((*at(3,0),.0001)),V((*at(7,4),.0001)); g0,g1=V((*at(6,5),.0001)),V((*at(7,4),.0001)); pv=empty('tip',None,tuple(p1)); 
    # the queen: slides out, is pushed, tips over the edge side, rolls
    for f in range(0,FN+2):
        t=f/24; u=E((t-.35)/1.25); p=p0.lerp(p1,u); push=E((t-2.62)/.40); d=V((.72,-.69,0)); tau=max(0,t-2.72); ang=min(PI/2-.085,8.5*tau*tau*1.15) 
        if ang>=PI/2-.085: b_=tau-math.sqrt((PI/2-.085)/9.775); ang-=.13*abs(math.sin(b_*13))*math.exp(-b_*7)
        roll=.9*(1-math.exp(-max(0,tau-.4)*1.5)); ax=V((0,0,1)).cross(d).normalized(); up=.0192*math.sin(ang)*1. if ang>0 else 0; pos=p+d*(.030*push+.010*math.sin(ang)); pos.z=.0001+up
        rot=Matrix.Rotation(-roll*.55,3,'Z')@Matrix.Rotation(ang,3,ax)@Matrix.Rotation(roll,3,'Z'); side=V((-d.y,d.x,0))*(-.020*roll); key(qn,f,location=pos+side,rotation_euler=rot.to_euler('XYZ',qn.rotation_euler)); key(pw,f,location=g0.lerp(g1,E((t-2.25)/.62)))
    # evening window behind, as in the glass scene
    e=N('dusk'); x=e.n('SeparateXYZ',Vector=e.n('TexCoord').outputs['Object']); r=e.ramp(e.ma('ADD',e.ma('MULTIPLY',x.outputs[2],.36),.5),0.,1.); r.color_ramp.elements[0].color=(1.,.60,.36,1); r.color_ramp.elements[1].color=(.45,.62,.86,1); q=r.color_ramp.elements.new(.42); q.color=(.98,.84,.68,1); em=e.n('Emission',Strength=1.5); e.set(em.inputs[0],r); e.t.links.new(em.outputs[0],e.out.inputs[0]); wn=quad('win',e.m,None,6.5,2.6,(-3.4,.9,.75),(0,0,math.radians(80))); steel=mat('steel',(.05,.052,.055),.35); wall=mat('wall',(.42,.40,.38),.85,0,.2,60,.04)
    [bx(None,steel,-3.3,y,.75,.05,.08,2.7,r=.003) for y in(-1.2,.75,2.7)]; bx(None,wall,-3.45,.9,-.75,.1,8,.5); bx(None,wall,-.5,3.6,.6,7,.1,3); bx(None,wall,0,0,-.8,9,9,.05)
    w_=bpy.data.worlds.new('w'); S.world=w_; w_.use_nodes=True; bg=next(x for x in w_.node_tree.nodes if x.type=='BACKGROUND'); bg.inputs[0].default_value=(.7,.8,1,1); bg.inputs[1].default_value=.16
    def area(loc,sx,sy,en,c): l=bpy.data.lights.new('a','AREA'); l.shape='RECTANGLE'; l.size=sx; l.size_y=sy; l.energy=en; l.color=c; o=bpy.data.objects.new('a',l); o.location=loc; o.rotation_euler=(V((0,0,0))-V(loc)).to_track_quat('-Z','Y').to_euler(); link(o); o.visible_camera=False
    area((-1.4,.7,.9),1.4,1.,22,(1,.84,.66)); area((.9,-1.2,1.2),.9,.7,9,(1,.93,.85)); area((.7,1.3,1.1),.6,.6,5,(.8,.9,1))
    c=bpy.data.cameras.new('cam'); cam=bpy.data.objects.new('cam',c); link(cam); S.camera=cam; c.lens=50; c.clip_start=.01; c.dof.use_dof=True; c.dof.aperture_fstop=4.; cam.rotation_mode='QUATERNION'; h5=V((*at(7,4),0))
    for f in range(0,FN+2,2):
        u=f/FN; e_=u*u*(3-2*u); p=(h5+V((.30,-.17,.155))).lerp(h5+V((.235,-.115,.098)),e_); tg=(h5+V((-.075,-.015,.022))).lerp(h5+V((-.012,-.002,.024)),e_); key(cam,f,location=p,rotation_quaternion=(tg-p).to_track_quat('-Z','Y')); S.frame_set(f); fo=qn.matrix_world.translation.lerp(h5,E((f/24-.6)/1.)); c.dof.focus_distance=(fo-p).dot((tg-p).normalized()); c.dof.keyframe_insert('focus_distance',frame=f)
    S.frame_end=FN; bpy.ops.wm.save_as_mainfile(filepath=f'{HERE}/chess.blend'); print('saved')
if MODE=='build': build()
else:
    bpy.ops.wm.open_mainfile(filepath=f'{HERE}/chess.blend'); a,b,st,w,h,sp=map(int,sys.argv[2:8]); S=setup(w,h,sp); S.view_settings.look='AgX - Base Contrast'; S.view_settings.exposure=.2; os.makedirs(HERE+'/qr',exist_ok=True)
    for f in range(a,b+1,st):
        p=f'{HERE}/qr/{f:04d}.png'
        if os.path.exists(p): continue
        S.frame_set(f); S.render.filepath=p; bpy.ops.render.render(write_still=True)
