"""Scene 5, contact through the Operator (10 s). contact.py buildA | buildB | renderA/renderB A B STEP W H SPP.  A = laptop (1-96), B = phone on another desk at dusk (97-240)"""
import sys,os; o_=open('office.py').read(); MODE=sys.argv[1]
if MODE=='buildA':
    o_=o_[:o_.index("if sys.argv[1]=='build'")].replace("../app4/scr'","../app4/scrA'").replace("/office.blend","/contactA.blend")
    i=o_.index("    A0=("); j=o_.index("    def at(t,i):"); o_=o_[:i]+"""    pts=[(0.,V((.10,-.40,.275)),sc(640,330)),(1.5,sc(640,205)+nr*.245+V((.012,0,.006)),sc(640,205)),(2.9,sc(640,175)+nr*.200,sc(640,175)),(4.2,sc(640,150)+nr*.186+V((-.005,0,0)),sc(640,150))]
"""+o_[j:]
    exec(o_); [setattr(im,'filepath',APP+'/0001.png') for im in bpy.data.images if im.filepath.endswith('scrA/0001.png')]; build4(); sys.exit()
exec(o_[:o_.index("def build4")].replace("../app4/scr'","../app4/scrB'"))
def city():
    """a city at dusk, far below: towers with lit windows, all of it out of focus"""
    s=N('tower'); P=s.n('TexCoord').outputs['Object']; g=s.n('NewGeometry'); x=s.n('SeparateXYZ',Vector=g.outputs['Position']); u=s.ma('ADD',x.outputs[0],x.outputs[1]); z=x.outputs[2]
    cu,cz=s.ma('FLOOR',s.ma('DIVIDE',u,2.6)),s.ma('FLOOR',s.ma('DIVIDE',z,3.4)); cv=s.n('CombineXYZ'); s.set(cv.inputs[0],cu); s.set(cv.inputs[1],cz); wn=s.t.nodes.new('ShaderNodeTexWhiteNoise'); s.set(wn.inputs['Vector'],cv); on=s.ma('GREATER_THAN',wn.outputs['Value'],.60)
    a=s.ma('LESS_THAN',s.ma('PINGPONG',s.ma('SUBTRACT',s.ma('FRACT',s.ma('DIVIDE',u,2.6)),.5),1.),.34); b=s.ma('LESS_THAN',s.ma('PINGPONG',s.ma('SUBTRACT',s.ma('FRACT',s.ma('DIVIDE',z,3.4)),.5),1.),.30); e=s.ma('MULTIPLY',on,s.ma('MULTIPLY',a,b)); col=s.mix(wn.outputs['Color'],(1,.60,.27,1),(1,.84,.62,1))
    q=s.n('BsdfPrincipled',Base_Color=(.05,.06,.08,1),Roughness=.35); s.set(q.inputs['Emission Color'],col); s.set(q.inputs['Emission Strength'],s.ma('MULTIPLY',e,5.)); s.t.links.new(q.outputs[0],s.out.inputs[0]); R=random.Random(8)
    for i in range(170):
        y=R.uniform(130,900); xx=R.uniform(-.75,.75)*y; h=R.uniform(35,95)*(1+.8*(R.random()>.82)); bx(None,s.m,xx,y,h/2-85,R.uniform(18,36),R.uniform(18,36),h,r=.01)
    red=N('red'); red.bsdf(Base_Color=(0,0,0,1),Emission_Color=(1,.05,.02,1),Emission_Strength=60.); wh=N('hl'); wh.bsdf(Base_Color=(0,0,0,1),Emission_Color=(1,.9,.7,1),Emission_Strength=70.)
    for i in range(46): # traffic on an avenue
        d=1 if i%2 else -1; x0=R.uniform(-150,150); q=bx(None,wh.m if d>0 else red.m,0,150+(6 if d>0 else 0),-62,1.8,1.,.9,r=.01)
        for f in(96,242): key(q,f,location=(x0+d*11*(f-96)/24,150+(6 if d>0 else 0),-62))
def buildB():
    dark=mat('dark',(.010,.010,.011),.35,0,.02,700); ti=mat('titan',(.13,.13,.14),.32,1.,.03,900,.05); lea=mat('leather',(.050,.018,.010),.45,0,.8,380,.3); pap=mat('paper',(.70,.68,.62),.8,0,.2,300,.05); wall=mat('wall',(.30,.29,.28),.85,0,.2,90,.04); fr=mat('frame',(.03,.03,.032),.4,.6,.05,300); br=mat('brass',(.55,.36,.14),.27,1.,.04,400,.06); shade=N('shade'); shade.bsdf(Base_Color=(.80,.72,.60,1),Roughness=.9,Emission_Color=(1,.62,.32,1),Emission_Strength=1.6)
    dw=mat('darkwood',(.040,.024,.016),.30,0,.12,300,.25); rbox(None,dw,0,.25,-.015,2.4,1.1,.03,.004)
    # phone leaning on a small brass stand
    PH=empty('phone',None,(0,0,.012),(-math.radians(24),0,0)); W_,H_=.0715,.1547*.98; rbox(PH,ti,0,.0040,H_/2,W_+.004,.0078,H_+.004,.0016,4)
    bm=bmesh.new(); bmesh.ops.create_cube(bm,size=1); bmesh.ops.scale(bm,vec=(W_+.0022,.0012,H_+.0022),verts=bm.verts); bmesh.ops.bevel(bm,geom=[e for e in bm.edges if abs(e.verts[0].co.y-e.verts[1].co.y)>.0006],offset=.0105,segments=10,affect='EDGES',profile=.5); fin(bm,'face',dark,PH,(0,-.0002,H_/2))
    sw=.0680; sh=sw*844/390
    s=N('pscreen'); im=bpy.data.images.load(APP+'/0097.png'); im.source='SEQUENCE'; x=s.t.nodes.new('ShaderNodeTexImage'); x.image=im; x.extension='EXTEND'; x.interpolation='Cubic'; u=x.image_user; u.frame_duration=FN; u.frame_start=1; u.frame_offset=0; u.use_auto_refresh=True; gm=s.n('Gamma'); s.set(gm.inputs[0],x); gm.inputs[1].default_value=1.75
    # rounded corners of the screen
    uv=s.n('SeparateXYZ',Vector=s.n('TexCoord').outputs['UV']); ax=s.ma('SUBTRACT',s.ma('ABSOLUTE',s.ma('MULTIPLY',s.ma('SUBTRACT',uv.outputs[0],.5),sw)),sw/2-.0085); ay=s.ma('SUBTRACT',s.ma('ABSOLUTE',s.ma('MULTIPLY',s.ma('SUBTRACT',uv.outputs[1],.5),sh)),sh/2-.0085); ln=s.ma('SQRT',s.ma('ADD',s.ma('POWER',s.ma('MAXIMUM',ax,0.),2.),s.ma('POWER',s.ma('MAXIMUM',ay,0.),2.))); ins=s.ma('LESS_THAN',ln,.0085)
    b=s.n('BsdfPrincipled',Base_Color=(.004,.004,.005,1),Roughness=.10,IOR=1.4); s.set(b.inputs['Emission Color'],s.mix(ins,(0,0,0,1),gm)); s.t.links.new(b.outputs[0],s.out.inputs[0]); es=b.inputs['Emission Strength']
    for f,vv in((1,0.),(108,0.),(113,1.75),(240,1.75)): es.default_value=vv; es.keyframe_insert('default_value',frame=f)
    quad('pscreen',s.m,PH,sw,sh,(0,-.00092,H_/2),(0,0,0)); cy(PH,dark,0,-.0011,H_/2+sh/2-.0052,.0016,.0004,'y',24,bev=.0001)
    rbox(PH,br,0,.0115,.050,.050,.004,.100,.0012,3,corner=None); rbox(PH,br,0,.0015,-.0035,.050,.024,.004,.0010,3); lathe(br,[(0,0),(.040,0),(.042,.0015),(.042,.005),(.040,.007),(0,.007)],loc=(0,.036,0)); rod(None,br,(0,.036,.004),(0,.036,.058),.0042,24)
    # leather folder, papers, fountain pen, glass of water, lamp
    b_=empty('fold',None,(-.235,.035,0),(0,0,.22)); rbox(b_,lea,0,0,.0075,.225,.305,.015,.004,4,corner=.008); [rbox(b_,pap,.012*i-.01,.006*i,.0156+i*.0005,.205,.285,.0005,.0001,2,rot=(0,0,.05*i-.03)) for i in range(2)]
    pn=empty('pen',b_,(.02,-.05,.0225),(0,0,.75)); cy(pn,dark,0,0,0,.0058,.112,'x',28,bev=.001); cy(pn,br,.061,0,0,.0058,.016,'x',28,r2=.0010,bev=.0002); cy(pn,br,-.010,0,0,.0062,.004,'x',28,bev=.0004); rbox(pn,br,-.032,0,.0075,.040,.0024,.0011,.0003)
    gl=N('glassw'); gl.bsdf(Base_Color=(.97,.99,1,1),Roughness=.0,IOR=1.45,Transmission_Weight=1.); lathe(gl.m,[(0,.001),(.031,.001),(.033,.003),(.036,.105),(.0352,.1055),(.0342,.104),(.0318,.011),(0,.010)],loc=(.205,.14,0)); wa=N('waterin'); wa.bsdf(Base_Color=(.97,.99,1,1),Roughness=0.,IOR=1.33,Transmission_Weight=1.); lathe(wa.m,[(0,.0102),(.0316,.0112),(.0333,.070),(0,.070)],loc=(.205,.14,0))
    LX=(-.40,.36); lathe(br,[(0,0),(.075,0),(.077,.003),(.074,.012),(.012,.020),(.0075,.03),(.0075,.34),(0,.345)],loc=(*LX,0)); lathe(shade.m,[(.105,.30),(.106,.301),(.070,.46),(.069,.459),(.105,.30)],loc=(*LX,0)); l=bpy.data.lights.new('bulb','POINT'); l.energy=5.5; l.color=(1,.66,.36); l.shadow_soft_size=.03; o=bpy.data.objects.new('bulb',l); o.location=(*LX,.375); link(o)
    Y=.95; [rbox(None,fr,x,Y,.9,.04,.06,2.4,.004) for x in(-1.7,-.62,.46,1.54)]; rbox(None,fr,0,Y,.02,4,.10,.05,.004); rbox(None,wall,0,Y,-.4,5,.12,.8,.002); [rbox(None,wall,x,-1,.8,.1,4,3.2,.002) for x in(-2.0,2.0)]; rbox(None,wall,0,-1,2.2,4,4,.05,.002); rbox(None,wall,0,-3,.7,4,.1,3.2,.002); rbox(None,wall,0,-1,-.78,4,4,.05,.002)
    g=N('winglass'); a=g.n('BsdfTransparent'); bb=g.n('BsdfGlossy',Roughness=.0); mx=g.n('MixShader'); mx.inputs[0].default_value=.05; g.set(mx.inputs[1],a); g.set(mx.inputs[2],bb); g.t.links.new(mx.outputs[0],g.out.inputs[0]); quad('glass',g.m,None,3.9,2.1,(0,Y+.01,1.08),(0,0,0)); city()
    # dusk sky: orange at the horizon to pale blue above
    w=bpy.data.worlds.new('w'); S.world=w; w.use_nodes=True; t=w.node_tree; bg=next(x for x in t.nodes if x.type=='BACKGROUND'); tc=t.nodes.new('ShaderNodeTexCoord'); sx=t.nodes.new('ShaderNodeSeparateXYZ'); rp=t.nodes.new('ShaderNodeValToRGB'); t.links.new(tc.outputs['Generated'],sx.inputs[0]); t.links.new(sx.outputs[2],rp.inputs[0]); cr=rp.color_ramp; cr.elements[0].position=.0; cr.elements[0].color=(1.0,.52,.27,1); cr.elements[1].position=.55; cr.elements[1].color=(.17,.29,.50,1); e=cr.elements.new(.12); e.color=(.95,.66,.47,1); e=cr.elements.new(.27); e.color=(.48,.52,.62,1); t.links.new(rp.outputs[0],bg.inputs[0]); bg.inputs[1].default_value=1.0
    l=bpy.data.lights.new('a','AREA'); l.shape='RECTANGLE'; l.size=2.6; l.size_y=1.6; l.energy=9; l.color=(.72,.80,1); o=bpy.data.objects.new('a',l); o.location=(.7,-1.6,1.7); o.rotation_euler=(.85,.2,0); link(o); o.visible_glossy=False
    c=bpy.data.cameras.new('cam'); cam=bpy.data.objects.new('cam',c); link(cam); S.camera=cam; c.lens=45; c.clip_start=.01; c.clip_end=3000; c.dof.use_dof=True; c.dof.aperture_fstop=3.6; cam.rotation_mode='QUATERNION'; bpy.context.view_layer.update(); M=PH.matrix_world; sc=lambda px,py: M@V((sw*(px/390-.5),-.00092,H_/2+sh*(.5-py/844))); nr=(M.to_3x3()@V((0,-1,0))).normalized()
    pts=[(4.,V((.17,-.50,.150)),V((-.015,.03,.110))),(5.3,V((.105,-.34,.150)),V((-.002,.01,.098))),(6.7,sc(195,345)+nr*.138+V((.012,0,.004)),sc(195,345)),(8.2,sc(195,345)+nr*.122+V((.003,0,.001)),sc(195,345)),(10.1,sc(195,345)+nr*.114+V((-.003,0,.001)),sc(195,345))]
    def at(t,i):
        j=max([q for q in range(len(pts)) if pts[q][0]<=t]+[0]); j=min(j,len(pts)-2); a,b=pts[j],pts[j+1]; u=min(1,(t-a[0])/(b[0]-a[0])); tn=lambda q:(pts[min(q+1,len(pts)-1)][i]-pts[max(q-1,0)][i])/(pts[min(q+1,len(pts)-1)][0]-pts[max(q-1,0)][0])*.8; h=b[0]-a[0]; return a[i]*(2*u**3-3*u*u+1)+tn(j)*h*(u**3-2*u*u+u)+b[i]*(3*u*u-2*u**3)+tn(j+1)*h*(u**3-u*u)
    for f in range(96,FN+2):
        t=f/24; p,tg=at(t,1),at(t,2); nz=lambda s,a:a*MN.noise(V((f*.03,s,0))); p=p+V((nz(1,.0008),0,nz(3,.0008))); key(cam,f,location=p,rotation_quaternion=(tg-p).to_track_quat('-Z','Y')); c.dof.focus_distance=(tg-p).length; c.dof.keyframe_insert('focus_distance',frame=f)
    S.frame_end=FN; bpy.ops.wm.save_as_mainfile(filepath=f'{HERE}/contactB.blend'); print('saved',flush=True)
if MODE=='buildB': buildB()
else:
    bpy.ops.wm.open_mainfile(filepath=f'{HERE}/contact{MODE[-1]}.blend'); a,b,st,w,h,sp=map(int,sys.argv[2:8]); S=setup(w,h,sp); S.cycles.max_bounces=4 if MODE[-1]=='A' else 7; S.cycles.transmission_bounces=6; S.view_settings.look='AgX - Base Contrast'; S.view_settings.exposure=.2
    for f in range(a,b+1,st):
        if os.path.exists(f'{HERE}/cr/{f:04d}.png'): continue
        S.frame_set(f); S.render.filepath=f'{HERE}/cr/{f:04d}.png'; bpy.ops.render.render(write_still=True)
