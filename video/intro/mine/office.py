"""Scene 4, the app (10 s, one shot): laptop on a desk above the port. office.py build | render A B STEP W H SPP. Metres."""
import sys,os; src=open('mine.py').read(); exec(src[:src.index("if __name__")]); FN=240; APP=os.path.abspath('../app4/scr'); T2=2*PI
def key(o,f,**k):
    for a,v in k.items(): setattr(o,a,v); o.keyframe_insert(a,frame=f)
def mat(n,c,r=.5,m=0.,bump=0,sc=200,var=.15):
    s=N(n); P=s.n('TexCoord').outputs['Object']; q=s.noise(P,sc,5); k=s.mix(q,tuple(x*(1-var) for x in c)+(1,),tuple(min(1,x*(1+var)) for x in c)+(1,)); sm=s.noise(P,sc*.06,6,.65); kw=dict(Base_Color=k,Roughness=s.ma('ADD',s.ma('MULTIPLY',sm,.18),r-.09),Metallic=m)
    if bump: kw['Normal']=s.n('Bump',Strength=bump,Distance=.0006,Height=q)
    s.bsdf(**kw); return s.m
def movie(n,d,first,strength,step=1,coat=False):
    s=N(n); im=bpy.data.images.load(f'{d}/{first:04d}.png'); im.source='SEQUENCE'; x=s.t.nodes.new('ShaderNodeTexImage'); x.image=im; x.extension='EXTEND'; u=x.image_user; u.frame_duration=FN; u.frame_start=1; u.frame_offset=0; u.use_auto_refresh=True; x.interpolation='Cubic' if coat else 'Linear'
    if coat: b=s.n('BsdfPrincipled',Base_Color=(.004,.004,.005,1),Roughness=.16,IOR=1.35); gm=s.n('Gamma'); s.set(gm.inputs[0],x); gm.inputs[1].default_value=1.75; s.set(b.inputs['Emission Color'],gm); b.inputs['Emission Strength'].default_value=strength
    else: b=s.n('Emission',Strength=strength); s.set(b.inputs[0],x)
    s.t.links.new(b.outputs[0],s.out.inputs[0]); return s.m
def quad(n,m,p,w,h,loc,rot):
    bm=bmesh.new(); uv=bm.loops.layers.uv.new('u'); v=[bm.verts.new(c) for c in((-w/2,0,-h/2),(w/2,0,-h/2),(w/2,0,h/2),(-w/2,0,h/2))]; f=bm.faces.new(v)
    for l,c in zip(f.loops,((0,0),(1,0),(1,1),(0,1))): l[uv].uv=c
    return fin(bm,n,m,p,loc,rot,smooth=False)
def rbox(p,m,x,y,z,a,b,c,r,seg=4,rot=(0,0,0),corner=None):
    """rounded box; corner = radius of the vertical corners"""
    bm=bmesh.new(); bmesh.ops.create_cube(bm,size=1); bmesh.ops.scale(bm,vec=(a,b,c),verts=bm.verts)
    if corner: bmesh.ops.bevel(bm,geom=[e for e in bm.edges if abs(e.verts[0].co.z-e.verts[1].co.z)>c*.5],offset=corner,segments=8,affect='EDGES',profile=.5)
    return fin(bm,'rb',m,p,(x,y,z),rot,r,seg)
def lathe(m,pr,n=72,p=None,loc=(0,0,0)):
    bm=bmesh.new(); g=[[bm.verts.new((r*math.cos(i/n*T2),r*math.sin(i/n*T2),z)) for r,z in pr] for i in range(n)]
    for i in range(n):
        for j in range(len(pr)-1): bm.faces.new((g[i][j],g[(i+1)%n][j],g[(i+1)%n][j+1],g[i][j+1]))
    bmesh.ops.remove_doubles(bm,verts=bm.verts,dist=1e-6); bmesh.ops.recalc_face_normals(bm,faces=bm.faces); return fin(bm,'lathe',m,p,loc)
def wood():
    s=N('wood'); P=s.n('TexCoord').outputs['Object']; m=s.n('Mapping',Vector=P,Scale=(1.1,14,14)); w=s.noise(m,1.6,8,.62); m2=s.n('Mapping',Vector=P,Scale=(5,160,160)); f=s.noise(m2,1.5,4,.6); ring=s.ma('FRACT',s.ma('MULTIPLY',w,5.)); ring=s.ma('PINGPONG',ring,.5)
    k=s.mix(s.ma('MULTIPLY',ring,1.5),(.155,.075,.036,1),(.27,.145,.072,1)); k=s.mix(s.ma('MULTIPLY',s.ramp(f,.5,.75).outputs[0],.55),k,(.075,.035,.018,1)); s.bsdf(Base_Color=k,Roughness=s.ma('ADD',.34,s.ma('MULTIPLY',f,.16)),Normal=s.n('Bump',Strength=.12,Distance=.0005,Height=f),Coat_Weight=.15,Coat_Roughness=.25); return s.m
LW,LD=.316,.222; TILT=math.radians(17); SW_,SH_=.302,.18875
def build4():
    alu=mat('alu',(.42,.43,.45),.36,1.,.05,900,.05); dark=mat('dark',(.012,.012,.013),.5,0,.1,700); keym=mat('keys',(.018,.018,.020),.55,0,.25,1500); wall=mat('wall',(.66,.64,.60),.85,0,.3,120,.04); frame=mat('frame',(.10,.105,.11),.4,.6,.05,300); cer=mat('ceramic',(.70,.69,.66),.16,0,.02,60,.05); cof=mat('coffee',(.030,.012,.005),.08,0,0,40); pap=mat('paper',(.70,.68,.62),.8,0,.2,300,.05); lea=mat('leather',(.045,.030,.022),.5,0,.8,380,.3); fl=mat('floor',(.20,.19,.18),.6,0,.1,20)
    d=rbox(None,wood(),0,.10,-.018,2.1,.95,.036,.004); 
    # laptop
    L=empty('laptop'); rbox(L,alu,0,0,.0075,LW,LD,.012,.0022,5,corner=.011); rbox(L,dark,0,.022,.01365,LW*.90,.102,.0012,.0004,2,corner=.004); rbox(L,mat('pad',(.36,.37,.39),.42,1.,.02,500,.03),0,-.066,.0137,.115,.072,.0006,.0002,2,corner=.005)
    rows=[(.0165,14,.0092,None),(.0182,14,.0150,1.6),(.0182,14,.0150,1.6),(.0182,13,.0150,1.9),(.0182,12,.0150,2.4),(.0182,9,.0150,None)]; y=.0665; W_=LW*.875
    for ri,(st,n,h,ew) in enumerate(rows):
        ws=[1.]*n
        if ri==5: ws=[1,1,1,1.2,5.3,1.2,1,1,1]
        elif ew: ws[-1]=ew; ws[0]=1.+.25*ri
        u=(W_-.003*(n-1))/sum(ws); x=-W_/2
        for q in ws: w=u*q; rbox(L,keym,x+w/2,y,.0149,w,h,.0016,.0006,3,corner=.0016); x+=w+.003
        y-=.0180 if ri else .0145
    lid=empty('lid',L,(0,LD/2-.004,.0125),(-TILT,0,0)); rbox(lid,alu,0,.0026,.102,LW,.0046,.206,.0018,4); rbox(lid,dark,0,-.0001,.102,LW-.004,.0012,.202,.0004,2); quad('screen',movie('screen',APP,1,1.7,coat=True),lid,SW_,SH_,(0,-.00085,.1035),(0,0,0)); cy(L,dark,0,LD/2-.004,.0125,.0046,LW*.78,'x',24,bev=.0005)
    # cup and saucer, steam
    C=(.285,.045,0); lathe(cer,[(0,.004),(.030,.004),(.034,.0025),(.062,.010),(.074,.0145),(.075,.016),(.062,.0125),(.036,.006),(0,.006)],loc=C); lathe(cer,[(0,.008),(.022,.008),(.026,.007),(.031,.014),(.039,.035),(.0415,.062),(.0425,.070),(.0415,.0712),(.0400,.070),(.0385,.060),(.036,.035),(.028,.015),(0,.012)],loc=C); lathe(cof,[(0,.0585),(.0375,.0585),(.0386,.0592)],loc=C)
    hp=[(C[0]+.038+.030*math.sin(a)*1.0,C[1]-.012*math.sin(a),.040+.019*math.cos(a)) for a in [PI*i/12 for i in range(13)]]; c=bpy.data.curves.new('hd','CURVE'); c.dimensions='3D'; c.bevel_depth=.0042; c.bevel_resolution=6; sp=c.splines.new('NURBS'); sp.points.add(12); sp.use_endpoint_u=True; [setattr(q,'co',(*a,1)) for q,a in zip(sp.points,hp)]; c.materials.append(cer); link(bpy.data.objects.new('hd',c))
    s=N('steam'); tc=s.n('TexCoord').outputs['Object']; mp=s.n('Mapping',Vector=tc,Scale=(1,1,.42)); mp.inputs['Location'].default_value=(0,0,0); mp.inputs['Location'].keyframe_insert('default_value',frame=1); mp.inputs['Location'].default_value=(.06,0,-.33); mp.inputs['Location'].keyframe_insert('default_value',frame=FN)
    n=s.ramp(s.noise(mp,34,3,.5),.50,.70).outputs[0]; xs=s.n('SeparateXYZ',Vector=tc); r=s.n('VectorMath',operation='LENGTH'); s.set(r.inputs[0],s.n('Mapping',Vector=tc,Scale=(1,1,0))); fall=s.ma('MAXIMUM',s.ma('SUBTRACT',1.,s.ma('DIVIDE',r.outputs['Value'],.036)),0.); hz=s.ma('MAXIMUM',s.ma('SUBTRACT',1.,s.ma('DIVIDE',xs.outputs[2],.17)),0.); v=s.n('VolumePrincipled',Color=(1,1,1,1),Anisotropy=.4); s.set(v.inputs['Density'],s.ma('MULTIPLY',s.ma('MULTIPLY',n,fall),s.ma('MULTIPLY',hz,42.))); s.t.links.new(v.outputs[0],s.out.inputs[1]); bm=bmesh.new(); bmesh.ops.create_cone(bm,cap_ends=True,segments=24,radius1=.036,radius2=.036,depth=.17); bmesh.ops.translate(bm,vec=(0,0,.085),verts=bm.verts); fin(bm,'steam',s.m,None,(C[0],C[1],.060))
    # notebook, pen, loose sheets
    b=empty('nb',None,(-.33,-.03,0),(0,0,.16)); rbox(b,lea,0,0,.002,.150,.212,.003,.0012,3,corner=.006); rbox(b,pap,.0015,0,.0090,.144,.206,.0110,.0006,2,corner=.004); rbox(b,lea,0,0,.0160,.150,.212,.003,.0012,3,corner=.006); rbox(b,mat('band',(.02,.02,.02),.6),.055,0,.0178,.006,.2125,.0008,.0002)
    pn=empty('pen',b,(-.012,.01,.0222),(0,0,.95)); cy(pn,dark,0,0,0,.0046,.108,'x',28,bev=.001); cy(pn,alu,.060,0,0,.0046,.014,'x',28,r2=.0012,bev=.0002); cy(pn,alu,-.022,0,0,.0049,.004,'x',28,bev=.0004); rbox(pn,alu,-.036,0,.0062,.036,.0022,.0010,.0003)
    # room: window wall with frames, side walls, port behind the glass
    Y=.62; [rbox(None,frame,x,Y,.72,.045,.07,1.7,.004) for x in(-1.55,-.52,.51,1.54)]; rbox(None,frame,0,Y,-.10,3.2,.09,.05,.004); rbox(None,frame,0,Y,1.56,3.2,.09,.05,.004); rbox(None,wall,0,Y+.02,-.45,4,.14,.66,.002); rbox(None,wall,0,Y+.02,1.95,5,.14,.75,.002); [rbox(None,wall,x,-.7,.8,.1,3.4,3.2,.002) for x in(-1.75,1.75)]; rbox(None,wall,0,-.7,2.25,3.6,3.4,.05,.002); rbox(None,fl,0,-.7,-.78,3.6,3.4,.05,.002); rbox(None,wall,0,-2.4,.7,3.6,.1,3.2,.002)
    g=N('winglass'); a=g.n('BsdfTransparent'); b_=g.n('BsdfGlossy',Roughness=.0); mx=g.n('MixShader'); mx.inputs[0].default_value=.045; g.set(mx.inputs[1],a); g.set(mx.inputs[2],b_); g.t.links.new(mx.outputs[0],g.out.inputs[0]); quad('glass',g.m,None,3.1,1.62,(0,Y+.01,.73),(0,0,0))
    quad('port',movie('port',HERE+'/winseq',1,1.35),None,5.6,3.15,(-1.05,3.4,.55),(0,0,0))
    # daylight: big soft light through the window, a touch from the room
    def area(loc,rot,sx,sy,e,col): l=bpy.data.lights.new('a','AREA'); l.shape='RECTANGLE'; l.size=sx; l.size_y=sy; l.energy=e; l.color=col; o=bpy.data.objects.new('a',l); o.location=loc; o.rotation_euler=rot; link(o); o.visible_camera=False; o.visible_glossy=False; return o
    area((0,Y+.12,.95),(-PI/2+.35,0,0),2.9,1.4,30,(.90,.96,1)); area((-.6,-1.6,1.9),(.55,-.2,0),1.6,1.2,7,(1,.93,.85))
    l=bpy.data.lights.new('sun','SUN'); l.energy=2.6; l.angle=.02; l.color=(1,.91,.78); o=bpy.data.objects.new('sun',l); o.rotation_euler=V((.62,-.66,-.62)).to_track_quat('-Z','Y').to_euler(); link(o); bpy.data.objects['port'].visible_shadow=False
    w=bpy.data.worlds.new('w'); S.world=w; w.use_nodes=True; next(x for x in w.node_tree.nodes if x.type=='BACKGROUND').inputs[0].default_value=(.55,.68,.80,1)
    c=bpy.data.cameras.new('cam'); cam=bpy.data.objects.new('cam',c); link(cam); S.camera=cam; c.lens=38; c.clip_start=.01; c.dof.use_dof=True; c.dof.aperture_fstop=4.; cam.rotation_mode='QUATERNION'; bpy.context.view_layer.update()
    M=lid.matrix_world; sc=lambda px,py: M@V((SW_*(px/1280-.5),-.00085,.1035+SH_*(.5-py/800))); nr=(M.to_3x3()@V((0,-1,0))).normalized()
    # view keys: time, point on the screen (page pixels), distance, sideways, up
    A0=(V((.42,-.92,.52)),V((.02,.12,.20))); K=[(3.0,640,400,.335,.012,.006),(5.4,640,420,.325,.0,.0),(6.6,640,205,.185,-.006,.0),(8.15,640,210,.178,.004,.0),(9.25,500,185,.215,.010,.0),(10.1,480,182,.205,.012,.0)]
    pts=[(0.,)+A0,(1.1,A0[0].lerp(V((.12,-.42,.27)),.28),A0[1].lerp(sc(640,400),.35))]+[(t,sc(x,y)+nr*dd+V((dx,0,dz)),sc(x,y)) for t,x,y,dd,dx,dz in K]
    def at(t,i):
        j=max([q for q in range(len(pts)) if pts[q][0]<=t]+[0]); j=min(j,len(pts)-2); a,b=pts[j],pts[j+1]; u=min(1,(t-a[0])/(b[0]-a[0])); tn=lambda q:(pts[min(q+1,len(pts)-1)][i]-pts[max(q-1,0)][i])/(pts[min(q+1,len(pts)-1)][0]-pts[max(q-1,0)][0])*(0 if q in(0,) else 1)*.8; h=b[0]-a[0]; return a[i]*(2*u**3-3*u*u+1)+tn(j)*h*(u**3-2*u*u+u)+b[i]*(3*u*u-2*u**3)+tn(j+1)*h*(u**3-u*u)
    for f in range(0,FN+2):
        t=f/24; p,tg=at(t,1),at(t,2); nz=lambda s,a:a*MN.noise(V((f*.03,s,0))); p=p+V((nz(1,.0016),0,nz(3,.0016))); key(cam,f,location=p,rotation_quaternion=(tg-p).to_track_quat('-Z','Y')); c.dof.focus_distance=(tg-p).length; c.dof.keyframe_insert('focus_distance',frame=f)
    S.frame_end=FN; bpy.ops.wm.save_as_mainfile(filepath=f'{HERE}/office.blend'); print('saved',flush=True)
if sys.argv[1]=='build': build4()
else:
    bpy.ops.wm.open_mainfile(filepath=f'{HERE}/office.blend'); a,b,st,w,h,sp=map(int,sys.argv[2:8]); S=setup(w,h,sp); S.cycles.max_bounces=4; S.view_settings.look='AgX - Base Contrast'; S.view_settings.exposure=.2
    for f in range(a,b+1,st):
        if os.path.exists(f'{HERE}/or/{f:04d}.png'): continue
        S.frame_set(f); S.render.filepath=f'{HERE}/or/{f:04d}.png'; bpy.ops.render.render(write_still=True)
