"""The turning Earth for the final film, in Cycles: NASA Blue Marble, the detailed ships of the harbour, real light.
globe.py build | render DUMPDIR OUT A B STEP W H SPP      camera, light and ships come from ex.js (dump.json)"""
import sys,os,json; _a=sys.argv[1:]; HERE_=os.path.dirname(os.path.abspath(__file__)); GT=os.path.join(HERE_,'..','globe'); K=3458.
if _a[0]=='build':
    s_=open(HERE_+'/harbour.py').read(); exec(s_[:s_.index("sys.argv=['port.py','build']")],globals())
    code=src0[:src0.index("def build3():")]
    # the ships sit on a turning ball, so their paint must follow the ship, not the world
    code=code.replace("g=s.n('NewGeometry'); P=g.outputs['Position']; oi=","g=s.n('NewGeometry'); P=s.n('TexCoord').outputs['Object']; oi=")
    sys.argv=['port.py','none']; exec(compile(code,'defs','exec'),globals())
    HG=P_('hullG',(.030,.085,.060,1),.45,.12,.15); weather(HG,.5,.7,.5,(9.,2.8)); HT=P_('hullT',(.022,.024,.030,1),.45,.12,.15); weather(HT,.55,.75,.5,(9.,2.8)); PD=P_('tdeck',(.23,.060,.040,1),.6,.2,.4); weather(PD,.5,.2,.5)
    for m in(HB,HR): pass
    root=COL
    def coll(n,fn):
        global COL
        c=bpy.data.collections.new(n); c.use_fake_user=True; COL=c; g=fn(); off=[o for o in c.objects if o.parent is None]
        for o in off: o.location.x-=83
        bw(g); COL=root; return c
    def bw(p):
        """bow wave and wake: foam that breaks up behind the ship and bends with the ball"""
        s=N('foam'); P=s.n('TexCoord').outputs['Object']; u=s.n('UVMap').outputs[0]; q=s.n('SeparateXYZ',Vector=u); mp=s.n('Mapping',Vector=P,Scale=(.35,1.,1.)); n=s.ramp(s.noise(mp,.13,9,.78),.40,.62).outputs[0]; ed=s.ma('SUBTRACT',1.,s.ma('ABSOLUTE',s.ma('SUBTRACT',s.ma('MULTIPLY',q.outputs[1],2.),1.))); fa=s.ma('MULTIPLY',s.ma('POWER',q.outputs[0],1.7),s.ramp(ed,.0,.45).outputs[0])
        a=s.n('BsdfPrincipled',Base_Color=(.80,.85,.86,1),Roughness=.8); t=s.n('BsdfTransparent'); x=s.n('MixShader'); s.set(x.inputs[0],s.ma('MULTIPLY',s.ma('MULTIPLY',n,fa),.9)); s.set(x.inputs[1],t); s.set(x.inputs[2],a); s.t.links.new(x.outputs[0],s.out.inputs[0])
        bm=bmesh.new(); uv=bm.loops.layers.uv.new(); n_=60; R=[]
        for i in range(n_+1):
            v=i/n_; X=165-560*v; w=(3+13*min(1,v*4)) if X>0 else 16+.10*(-X); R.append([(bm.verts.new((X,w*y,.55-(X-83)**2/(2*K))),(1-v*.98,(y+1)/2)) for y in(-1,-.5,0,.5,1)])
        for a_,b_ in zip(R,R[1:]):
            for j in range(4):
                fs=[a_[j],a_[j+1],b_[j+1],b_[j]]; f=bm.faces.new([z[0] for z in fs])
                for l,z in zip(f.loops,fs): l[uv].uv=z[1]
        fin(bm,'foam',s.m,p)
    def tanker():
        g=empty('tank',None,(0,0,0)); L,B,D=170,29,9.5; h=hull(g,L,B,D,4.5,HT); h.data.materials[2]=PD; z=D-1.15; tower(g,17,B,z,16,5); shipdetail(g,L,B,D,4.5,17,16,3)
        for y in(-3.4,-2.2,-1.,.2,1.4,2.6): rod(g,WHT if y>0 else CR,(30,y,z+1.6),(152,y,z+1.6),.30,10)
        for x in range(34,152,9): bx(g,GR,x,-.4,z+.8,.35,8.4,1.5)
        for q in range(3): y=-1.9+q*1.9; rod(g,CR,(90+q*2.4,-10.5,z+1.9),(90+q*2.4,10.5,z+1.9),.34,10)
        [rod(g,WHT,(93,s*9,z),(93,s*9,z+13),.45,10) for s in(-1,1)]; [rod(g,WHT,(93,s*9,z+12),(93+s*13,s*7,z+15),.3,8) for s in(-1,1)]; [bx(g,PD,x,s*7,z+.6,4.2,4.2,1.2,r=.1) for x in range(38,150,16) for s in(-1,1)]; return g
    HB0,HR0=HB,HR
    A=coll('S0',lambda:shipA((0,0,0)))
    def bulk():
        global HR
        HR=HG; g=shipB((0,0,0)); HR=HR0; return g
    B=coll('S1',bulk); C=coll('S2',tanker)
    # ---- the ball, in its own axes: x,y,z of the page; u and v from the longitude and latitude
    n1,n2=1440,720; bm=bmesh.new(); uv=bm.loops.layers.uv.new(); G=[]
    for j in range(n2+1):
        a=PI*(j/n2-.5); G.append([bm.verts.new((K*math.cos(a)*math.cos(o),K*math.sin(a),-K*math.cos(a)*math.sin(o))) for o in(2*PI*i/n1-PI for i in range(n1+1))])
    for j in range(n2):
        for i in range(n1):
            f=bm.faces.new((G[j][i],G[j][i+1],G[j+1][i+1],G[j+1][i])); f.smooth=True
            for l,(x,y) in zip(f.loops,((i,j),(i+1,j),(i+1,j+1),(i,j+1))): l[uv].uv=(x/n1,y/n2)
    me=bpy.data.meshes.new('earth'); bm.to_mesh(me); bm.free(); earth=bpy.data.objects.new('earth',me); link(earth)
    s=N('earth'); u=s.n('UVMap').outputs[0]; q=s.n('SeparateXYZ',Vector=u); P=s.n('TexCoord').outputs['Object']; geo=s.n('NewGeometry')
    def tx(f,vec,nc=False,ext='REPEAT'):
        x=s.t.nodes.new('ShaderNodeTexImage'); x.image=bpy.data.images.load(os.path.join(GT,f)); x.interpolation='Cubic'; x.extension=ext
        if nc: x.image.colorspace_settings.name='Non-Color'
        s.set(x.inputs[0],vec); return x.outputs[0]
    lo=s.ma('SUBTRACT',s.ma('MULTIPLY',q.outputs[0],360.),180.); la=s.ma('SUBTRACT',s.ma('MULTIPLY',q.outputs[1],180.),90.)
    lu=s.ma('DIVIDE',s.ma('SUBTRACT',lo,40.),115.); lv=s.ma('DIVIDE',s.ma('ADD',la,18.),65.); lc=s.n('CombineXYZ',X=lu,Y=lv)
    e1=lambda x: s.ma('MULTIPLY',s.ma('SUBTRACT',1.,s.ma('ABSOLUTE',s.ma('SUBTRACT',s.ma('MULTIPLY',x,2.),1.))),14.); inl=s.ma('MAXIMUM',0.,s.ma('MINIMUM',1.,s.ma('MINIMUM',e1(lu),e1(lv))))
    c=s.mix(inl,tx('earth16.jpg',u),tx('lane.jpg',lc,ext='EXTEND')); sep=s.n('SeparateColor',Color=c)
    oc=s.n('MapRange',Value=s.ma('DIVIDE',s.ma('SUBTRACT',sep.outputs[2],sep.outputs[0]),s.ma('ADD',s.ma('ADD',sep.outputs[2],sep.outputs[0]),.0015)),interpolation_type='SMOOTHSTEP'); [setattr(oc.inputs[i],'default_value',v) for i,v in((1,.16),(2,.42),(3,0.),(4,1.))]; oc=oc.outputs[0]
    lum=s.n('RGBToBW',Color=c).outputs[0]; land=s.mix(1.,c,(1.30,1.20,1.02,1),'MULTIPLY'); land=s.n('HueSaturation',Hue=.5,Saturation=1.12,Value=1.,Color=land).outputs[0]
    gr=s.noise(P,.045,8,.72); land=s.mix(s.ma('MULTIPLY',s.ramp(gr,.35,.7).outputs[0],.22),land,s.mix(1.,land,(.45,.48,.42,1),'MULTIPLY'))
    sea=s.mix(s.ramp(sep.outputs[1],.012,.16).outputs[0],(.0050,.030,.085,1),(.018,.120,.175,1)); sea=s.mix(s.ma('MULTIPLY',s.ramp(s.noise(P,.004,8,.7),.35,.7).outputs[0],.35),sea,(.008,.050,.105,1))
    # clouds: the picture of the draft, given finer edges, with their shadow on the ground
    W=s.n('Value'); W.name='CloudShift'; dn=s.ma('MULTIPLY',s.ma('SUBTRACT',s.noise(P,.012,9,.72),.5),.0032)
    def cl(dx,dy): return tx('clouds.png',s.n('CombineXYZ',X=s.ma('ADD',s.ma('ADD',q.outputs[0],W),s.ma('ADD',dn,dx)),Y=s.ma('ADD',q.outputs[1],s.ma('ADD',dn,dy))),True)
    fine=s.ma('ADD',.62,s.ma('MULTIPLY',s.noise(P,.022,10,.74),.76)); cv=s.n('MapRange',Value=s.ma('MULTIPLY',cl(0.,0.),fine),interpolation_type='SMOOTHSTEP'); [setattr(cv.inputs[i],'default_value',v) for i,v in((1,.16),(2,.95),(3,0.),(4,.82))]; cv=cv.outputs[0]; sh=s.ma('MULTIPLY',cl(-.0022,-.0022),.55)
    k=s.mix(oc,land,sea); k=s.mix(sh,k,s.mix(1.,k,(.25,.28,.34,1),'MULTIPLY')); k=s.mix(cv,k,(.86,.88,.90,1))
    rough=s.ma('ADD',s.ma('MULTIPLY',s.ma('SUBTRACT',1.,oc),.9),s.ma('MULTIPLY',oc,.36)); rough=s.ma('MINIMUM',1.,s.ma('ADD',rough,cv))
    hs=s.ma('ADD',s.ma('MULTIPLY',s.ma('MULTIPLY',lum,s.ma('SUBTRACT',1.,oc)),60.),s.ma('ADD',s.ma('MULTIPLY',s.ma('MULTIPLY',s.noise(P,.05,6,.65),oc),2.6),s.ma('MULTIPLY',cv,9.))); bp=s.n('Bump',Strength=.55,Distance=1.,Height=hs)
    b=s.n('BsdfPrincipled',Base_Color=k,Roughness=rough,Normal=bp,IOR=1.333); b.inputs['Specular IOR Level'].default_value=.42
    lw=s.n('LayerWeight',Blend=.5).outputs['Facing']; hz=s.n('Emission',Color=(.40,.66,.95,1),Strength=.80); x=s.n('MixShader'); s.set(x.inputs[0],s.ma('MULTIPLY',s.ma('POWER',lw,3.2),.80)); s.set(x.inputs[1],b); s.set(x.inputs[2],hz); s.t.links.new(x.outputs[0],s.out.inputs[0]); me.materials.append(s.m)
    w=bpy.data.worlds.new('w'); S.world=w; w.use_nodes=True; bg=next(x for x in w.node_tree.nodes if x.type=='BACKGROUND'); bg.inputs[0].default_value=(.62,.78,1.,1); bg.inputs[1].default_value=.55
    l=bpy.data.lights.new('sun','SUN'); l.energy=4.6; l.angle=.012; l.color=(1,.95,.86); link(bpy.data.objects.new('sun',l)); c=bpy.data.cameras.new('cam'); cam=bpy.data.objects.new('cam',c); link(cam); S.camera=cam; c.sensor_width=36; c.sensor_fit='VERTICAL'; c.sensor_height=20.25; c.clip_start=2; c.clip_end=60000
    bpy.ops.file.make_paths_relative() if False else None; bpy.ops.wm.save_as_mainfile(filepath=HERE_+'/globe.blend'); print('saved',flush=True)
else:
    src=open(HERE_+'/mine.py').read(); __file__=HERE_+'/globe.py'; exec(src[:src.index("if __name__")])
    D,out=_a[1],os.path.abspath(_a[2]); a,b,st,w,h,sp=map(int,_a[3:9]); J=json.load(open(D+'/dump.json')); os.makedirs(out,exist_ok=True); bpy.ops.wm.open_mainfile(filepath=HERE_+'/globe.blend'); S=setup(w,h,sp); S.cycles.max_bounces=3; S.cycles.diffuse_bounces=1; S.cycles.adaptive_threshold=.02; S.render.film_transparent=True; S.render.image_settings.color_mode='RGBA'; S.render.use_motion_blur=False; S.view_settings.view_transform='AgX'; S.view_settings.look='AgX - Medium High Contrast'; S.view_settings.exposure=.35
    X=Matrix(((1,0,0,0),(0,0,-1,0),(0,1,0,0),(0,0,0,1))); mt=lambda q:Matrix([[q[c*4+r] for c in range(4)] for r in range(4)]); T=Matrix.Translation; ob=bpy.data.objects; inst={}
    ax=Matrix(((1,0,0,0),(0,0,1,0),(0,-1,0,0),(0,0,0,1)))   # ship: x bow, z up  ->  page: x bow, y up
    def scl(m): m=m.copy(); m.translation*=K; return m
    for f in range(a,b+1,st):
        p=f'{out}/{f:04d}.png'
        if os.path.exists(p) or str(f) not in J: continue
        d=J[str(f)]; ob['earth'].matrix_world=X@mt(d['G']); cam=S.camera; cam.matrix_world=X@scl(mt(d['cam'])); c=cam.data; c.angle_y=math.radians(d['fov']); c.shift_x=d['off']/1080
        ob['sun'].rotation_euler=(X.to_3x3()@V(d['sun'])).to_track_quat('Z','Y').to_euler(); ob['earth'].data.materials[0].node_tree.nodes['CloudShift'].outputs[0].default_value=d['t']*.0011
        for i in inst.values(): i.hide_render=True
        for n,k,vis,m in d['ships']:
            if not vis: continue
            if n not in inst: o=bpy.data.objects.new('ship%d'%n,None); o.instance_type='COLLECTION'; o.instance_collection=bpy.data.collections['S%d'%k]; S.collection.objects.link(o); inst[n]=o
            o=inst[n]; o.hide_render=False; m=mt(m); sc=m.to_scale()[0]; r=m.to_quaternion().to_matrix().to_4x4(); pos=m.translation.normalized()*K; o.matrix_world=X@T(pos)@r@ax@Matrix.Scale(sc*K/166.,4)
        S.render.filepath=p; bpy.ops.render.render(write_still=True); print('done',f,flush=True)
