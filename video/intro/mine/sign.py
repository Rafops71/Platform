"""Scene 6, their own word (9 s). sign.py buildA | buildB | renderA/renderB A B STEP W H SPP.  A = laptop, the box is ticked (1-108), B = pen signs a paper sales contract (109-216)"""
import sys,os,json; o_=open('office.py').read(); MODE=sys.argv[1]
if MODE=='buildA':
    o_=o_[:o_.index("if sys.argv[1]=='build'")].replace("../app4/scr'","../app4/scrC'").replace("/office.blend","/signA.blend")
    i=o_.index("    A0=("); j=o_.index("    def at(t,i):"); o_=o_[:i]+"""    pts=[(0.,V((.02,-.42,.27)),sc(620,430)),(1.7,sc(600,560)+nr*.30+V((.012,0,.008)),sc(600,560)),(3.0,sc(610,610)+nr*.262,sc(610,610)),(4.7,sc(612,615)+nr*.246+V((-.004,0,0)),sc(612,615))]
"""+o_[j:]
    exec(o_); build4(); sys.exit()
exec(o_[:o_.index("def build4")])
A4=f'{HERE}/../app4'; MM=.001
def buildB():
    # units: 1 blender unit = 1 cm would lose the light setup; keep metres. Paper = 120 x 80 mm part of a sheet, signature origin at (16, 32) mm from its lower left
    dw=mat('darkwood',(.050,.028,.017),.30,0,.12,300,.25); rbox(None,dw,0,.1,-.0165,1.6,.9,.03,.003); pap=mat('under',(.74,.72,.67),.85,0,.2,900,.04)
    for i in range(4): rbox(None,pap,.0012*i-.002,.03-.0009*i,-.00125+i*.00028,.2100,.2970,.00024,.00005,2,rot=(0,0,.006*i-.012))
    s=N('contract'); P=s.n('TexCoord').outputs['Object']; X=s.n('SeparateXYZ',Vector=P); u=s.ma('DIVIDE',s.ma('ADD',X.outputs[0],.075),.210); v=s.ma('DIVIDE',s.ma('ADD',X.outputs[1],.1085),.297)
    uv=s.n('CombineXYZ'); s.set(uv.inputs[0],u); s.set(uv.inputs[1],v); im=bpy.data.images.load(f'{A4}/paper.png'); t=s.t.nodes.new('ShaderNodeTexImage'); t.image=im; t.extension='EXTEND'; t.interpolation='Cubic'; s.t.links.new(uv.outputs[0],t.inputs[0])
    iu=s.ma('DIVIDE',s.ma('SUBTRACT',X.outputs[0],-.060+.010+.004-.006+.004),.064); iv=s.ma('DIVIDE',s.ma('SUBTRACT',X.outputs[1],-.040+.0318-.011),.030); iuv=s.n('CombineXYZ'); s.set(iuv.inputs[0],iu); s.set(iuv.inputs[1],iv)
    ii=bpy.data.images.load(f'{A4}/ink/0109.png'); ii.source='SEQUENCE'; ii.colorspace_settings.name='Non-Color'; k=s.t.nodes.new('ShaderNodeTexImage'); k.image=ii; k.extension='CLIP'; k.interpolation='Cubic'; q=k.image_user; q.frame_duration=230; q.frame_start=1; q.frame_offset=0; q.use_auto_refresh=True; s.t.links.new(iuv.outputs[0],k.inputs[0]); sp=s.n('SeparateColor'); s.set(sp.inputs[0],k); ink,wet=sp.outputs[0],sp.outputs[1]
    fib=s.noise(P,900.,6,.7); fib2=s.noise(P,5200.,4,.6); base=s.mix(s.ma('MULTIPLY',fib,.16),(.86,.845,.80,1),(.70,.68,.62,1)); m=s.n('Mix'); m.data_type='RGBA'; m.blend_type='MULTIPLY'; m.inputs[0].default_value=1.; s.set(m.inputs[6],base); s.set(m.inputs[7],t); col=s.mix(ink,m.outputs[2],(.002,.005,.035,1))
    rg=s.ma('SUBTRACT',.88,s.ma('MULTIPLY',wet,.52)); b=s.n('BsdfPrincipled',IOR=1.45); s.set(b.inputs['Base Color'],col); s.set(b.inputs['Roughness'],rg); s.set(b.inputs['Specular IOR Level'],s.ma('SUBTRACT',.5,s.ma('MULTIPLY',ink,.40))); h=s.ma('ADD',s.ma('MULTIPLY',s.ma('ADD',fib,s.ma('MULTIPLY',fib2,.6)),s.ma('SUBTRACT',1.,wet)),s.ma('MULTIPLY',wet,1.6)); bp=s.n('Bump'); bp.inputs['Strength'].default_value=.35; bp.inputs['Distance'].default_value=.00009; s.set(bp.inputs['Height'],h); s.t.links.new(bp.outputs[0],b.inputs['Normal']); s.t.links.new(b.outputs[0],s.out.inputs[0])
    bm=bmesh.new(); bmesh.ops.create_grid(bm,x_segments=2,y_segments=2,size=.5); bmesh.ops.scale(bm,vec=(.2100,.2970,1),verts=bm.verts); bmesh.ops.translate(bm,vec=(.030,.040,0),verts=bm.verts); fin(bm,'sheet',s.m,None,(0,0,0))
    # fountain pen: tip at the origin, body along +Z of `pen`
    PEN=empty('pen',None,(0,0,0)); T_=empty('tilt',PEN,(0,0,0),(math.radians(-14),math.radians(38),0)); lac=mat('lacquer',(.006,.007,.012),.10,0,.02,500,.0); gold=mat('gold',(.80,.50,.17),.20,1.,.03,900,.05); feed=mat('feed',(.012,.012,.013),.38,0,.05,400)
    # nib: a curved gold leaf narrowing to the tip, with slit and breather hole
    bm=bmesh.new(); n,mm=36,14; vs=[]
    for i in range(n+1):
        a=i/n; z=.0004+.0215*a; w=.00028+.0040*min(1,a*1.45)**.85*(1-.12*max(0,a-.7)/.3); r=.0042; row=[]
        for j in range(mm+1): g=(j/mm-.5)*2; ang=g*w/r; row.append(bm.verts.new((r*math.sin(ang),-(r*math.cos(ang)-r)*1.0-.0030*a**1.3*1.0+.0,z)))
        vs.append(row)
    for i in range(n):
        for j in range(mm): bm.faces.new((vs[i][j],vs[i][j+1],vs[i+1][j+1],vs[i+1][j]))
    nb=fin(bm,'nib',gold,T_,(0,0,0)); sol=nb.modifiers.new('s','SOLIDIFY'); sol.thickness=.00035; [setattr(p,'use_smooth',True) for p in nb.data.polygons]
    slit=mat('slit',(.004,.004,.004),.6); rod(T_,slit,(0,-.00012,.0010),(0,-.0021,.0125),.00009,8); rod(T_,slit,(0,-.0016,.0127),(0,-.0032,.0127),.0006,16)
    tipb=mat('iridium',(.72,.71,.69),.16,1.); lathe(tipb,[(0,0),(.00030,.0002),(.00036,.0005),(.00026,.0009),(0,.0011)],72,T_); 
    lathe(feed,[(0,.003),(.0006,.0032),(.0022,.012),(.0030,.0215),(0,.0215)],72,T_,(0,.0010,0)); lathe(gold,[(.0036,.0200),(.0052,.0203),(.0054,.0212),(.0052,.0222),(.0036,.0224)],72,T_); lathe(lac,[(.0040,.0222),(.0050,.0224),(.0047,.030),(.0051,.040),(.0056,.0425),(.0056,.0430)],72,T_); lathe(gold,[(.0056,.0430),(.0062,.0432),(.0063,.0442),(.0062,.0452),(.0056,.0454)],72,T_); lathe(lac,[(.0060,.0454),(.0064,.0460),(.0068,.075),(.0068,.110),(.0060,.128),(.0030,.134),(0,.135)],72,T_)
    pj=json.load(open(f'{A4}/pen.json')); x0,y0=-.060+.010+.004+.004,-.040+.0318
    for i,(x,y,zz,bef,aft) in enumerate(pj):
        f=105+i; t_=f/24; t0,t1=json.load(open(f'{A4}/pen_t.json')); z=zz*MM
        if bef: d=max(0,t0-t_); z=.020*(d/.45)**1.5; x-=6*d
        if aft: d=t_-t1; z=.030*(d/.5)**1.6; x+=26*d; y+=10*d
        key(PEN,f,location=(x0+x*MM,y0+y*MM,z+.00002),rotation_euler=(.03*math.sin(t_*7.),.02*math.sin(t_*9.+1),math.radians(-38)+.05*math.sin(t_*4.3)))
    w=bpy.data.worlds.new('w'); S.world=w; w.use_nodes=True; bg=next(q for q in w.node_tree.nodes if q.type=='BACKGROUND'); bg.inputs[0].default_value=(.80,.86,1,1); bg.inputs[1].default_value=.30
    def area(nm,loc,to,sx,sy,e,c):
        l=bpy.data.lights.new(nm,'AREA'); l.shape='RECTANGLE'; l.size=sx; l.size_y=sy; l.energy=e; l.color=c; o=bpy.data.objects.new(nm,l); o.location=loc; o.rotation_euler=(V(to)-V(loc)).to_track_quat('-Z','Y').to_euler(); link(o)
    for i in range(3): area(f'win{i}',(-.75+.36*i,1.05,.62),(0,0,0),.30,.75,6.,(1,.95,.87))
    area('fill',(.9,-.7,.8),(0,0,0),.8,.6,2.2,(.85,.92,1)); c=bpy.data.cameras.new('cam'); cam=bpy.data.objects.new('cam',c); link(cam); S.camera=cam; c.lens=60; c.clip_start=.005; c.dof.use_dof=True; c.dof.aperture_fstop=12.; cam.rotation_mode='QUATERNION'
    pts=[(4.5,V((-.075,-.120,.088)),V((-.026,-.002,0))),(6.0,V((-.045,-.108,.084)),V((-.022,-.004,0))),(7.6,V((-.020,-.104,.088)),V((-.014,-.004,0))),(9.7,V((-.013,-.116,.100)),V((-.016,-.006,0)))]
    def at(t,i):
        j=max([q for q in range(len(pts)) if pts[q][0]<=t]+[0]); j=min(j,len(pts)-2); a,b=pts[j],pts[j+1]; u=min(1,(t-a[0])/(b[0]-a[0])); tn=lambda q:(pts[min(q+1,len(pts)-1)][i]-pts[max(q-1,0)][i])/(pts[min(q+1,len(pts)-1)][0]-pts[max(q-1,0)][0])*.8; h=b[0]-a[0]; return a[i]*(2*u**3-3*u*u+1)+tn(j)*h*(u**3-2*u*u+u)+b[i]*(3*u*u-2*u**3)+tn(j+1)*h*(u**3-u*u)
    for f in range(108,232):
        t=f/24; p,tg=at(t,1),at(t,2); nz=lambda s,a:a*MN.noise(V((f*.03,s,0))); p=p+V((nz(1,.0004),0,nz(3,.0004))); key(cam,f,location=p,rotation_quaternion=(tg-p).to_track_quat('-Z','Y')); c.dof.focus_distance=(tg-p).length; c.dof.keyframe_insert('focus_distance',frame=f)
    S.frame_end=230; bpy.ops.wm.save_as_mainfile(filepath=f'{HERE}/signB.blend'); print('saved',flush=True)
if MODE=='buildB': buildB()
else:
    bpy.ops.wm.open_mainfile(filepath=f'{HERE}/sign{MODE[-1]}.blend'); a,b,st,w,h,sp=map(int,sys.argv[2:8]); S=setup(w,h,sp); S.cycles.max_bounces=4; S.view_settings.look='AgX - Base Contrast'; S.view_settings.exposure=.2 if MODE[-1]=='A' else .75
    for f in range(a,b+1,st):
        if os.path.exists(f'{HERE}/sr/{f:04d}.png'): continue
        S.frame_set(f); S.render.filepath=f'{HERE}/sr/{f:04d}.png'; bpy.ops.render.render(write_still=True)
