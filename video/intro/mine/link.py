"""Scene L: two cities, one table; a light runs along a glass fibre through MyPlatform in the middle (4.5 s, 108 frames). link.py build | render A B STEP W H SPP"""
import sys,os; MODE=sys.argv[1]; src=open('mine.py').read(); exec(src[:src.index("if __name__")]); o_=open('office.py').read(); exec(o_[o_.index("def key("):o_.index("def build4")]); FN=108; T2=2*PI
def tower(n,seed,on,strength,haze,far):
    s=N(n); x=s.n('SeparateXYZ',Vector=s.n('TexCoord').outputs['Object']); ge=s.n('SeparateXYZ',Vector=s.n('NewGeometry').outputs['Position']); u=s.ma('ADD',ge.outputs[0],ge.outputs[1]); z=ge.outputs[2]; cu,cz=s.ma('FLOOR',s.ma('DIVIDE',u,3.)),s.ma('FLOOR',s.ma('DIVIDE',z,3.6)); cv=s.n('CombineXYZ'); s.set(cv.inputs[0],cu); s.set(cv.inputs[1],cz); s.set(cv.inputs[2],s.ma('FLOOR',s.ma('DIVIDE',ge.outputs[1],60.))); wn=s.t.nodes.new('ShaderNodeTexWhiteNoise'); s.set(wn.inputs['Vector'],cv)
    a=s.ma('GREATER_THAN',s.ma('FRACT',s.ma('DIVIDE',u,3.)),.16); b=s.ma('GREATER_THAN',s.ma('FRACT',s.ma('DIVIDE',z,3.6)),.30); w=s.ma('MULTIPLY',a,b); lit=s.ma('MULTIPLY',w,s.ma('GREATER_THAN',wn.outputs['Value'],on)); base=s.mix(w,(.16,.155,.15,1),(.03,.045,.065,1)); q=s.n('BsdfPrincipled'); s.set(q.inputs['Base Color'],base); s.set(q.inputs['Roughness'],s.ma('SUBTRACT',.75,s.ma('MULTIPLY',w,.68))); s.set(q.inputs['Emission Color'],s.mix(wn.outputs['Color'],(1,.66,.36,1),(1,.88,.70,1))); s.set(q.inputs['Emission Strength'],s.ma('MULTIPLY',lit,strength)); hz=s.ma('SUBTRACT',1.,s.ma('EXPONENT',s.ma('DIVIDE',ge.outputs[1],-far))); he=s.n('Emission',Color=haze,Strength=1.); mx=s.n('MixShader'); s.set(mx.inputs[0],hz); s.set(mx.inputs[1],q); s.set(mx.inputs[2],he); s.t.links.new(mx.outputs[0],s.out.inputs[0]); return s.m
def build():
    wood_=wood(); steel=mat('steel',(.05,.052,.055),.35,1.,.03,300); br=mat('brass',(.55,.36,.14),.27,1.,.04,400,.06); wall=mat('wall',(.30,.29,.28),.85,0,.2,90,.04); dk=mat('darkwood',(.040,.024,.016),.22,0,.08,300,.25)
    rbox(None,dk,0,.10,-.02,3.4,1.3,.04,.005)
    # two cities either side of the middle window post
    R=random.Random(5); A,B=tower('ta',1,.93,.8,(.62,.60,.62,1),1500.),tower('tb',2,.945,1.3,(.42,.44,.54,1),2600.); gr=N('ground'); gr.bsdf(Base_Color=(.10,.10,.11,1),Roughness=.9); bx(None,gr.m,0,2500,-151,9000,4600,2,r=.01)
    for k,(m,sg,lo,hi) in enumerate(((A,-1,25,95),(B,1,45,170))):
        for i in range(420):
            y=420*(7.)**R.random(); x=sg*R.uniform(.012,.80)*y; h=R.uniform(lo,hi)*(1+(.9 if k else .5)*(R.random()>.88))*(.7+.3*min(1,abs(x)/y*4)); w_,d_=R.uniform(20,48),R.uniform(20,48); bx(None,m,x+sg*14,y,h/2-150,w_,d_,h,r=.01)
            if k and h>150 and R.random()<.6: bx(None,m,x+14,y,h-150+8,w_*.55,d_*.55,16,r=.01); cy(None,steel,x+14,y,h-150+30,.6,30,'z',8)
    Y=.95; rbox(None,steel,0,Y,.9,.11,.10,2.6,.004); [rbox(None,steel,x,Y,.9,.04,.06,2.6,.004) for x in(-1.55,1.55)]; rbox(None,steel,0,Y,-.03,4,.10,.05,.004); rbox(None,wall,0,-3,.7,5,.1,3.2,.002); rbox(None,wall,0,-1,2.2,5,4,.05,.002)
    # the disc: clear glass, engraved, on a brass foot
    g=N('discglass'); g.bsdf(Base_Color=(.96,.99,1,1),Roughness=.0,IOR=1.46,Transmission_Weight=1.); cy(None,g.m,0,0,.150,.125,.022,'y',128,bev=.003); rbox(None,br,0,0,.012,.12,.05,.024,.004,4)
    lt=N('letters'); em=lt.bsdf(Base_Color=(.92,.95,.98,1),Roughness=.35,Emission_Color=(.75,.88,1,1),Emission_Strength=.25); node=next(x for x in lt.t.nodes if x.type=='BSDF_PRINCIPLED').inputs['Emission Strength']
    for f,v in((1,.35),(46,.35),(54,3.),(66,1.1),(108,.8)): node.default_value=v; node.keyframe_insert('default_value',frame=f)
    c=bpy.data.curves.new('t','FONT'); c.body='MyPlatform'; c.align_x='CENTER'; c.align_y='CENTER'; c.size=.043; c.extrude=.0008; c.font=bpy.data.fonts.load(FONT); c.materials.append(lt.m); t=bpy.data.objects.new('t',c); t.location=(0,-.0125,.150); t.rotation_euler=(PI/2,0,0); link(t)
    rg=N('ring'); rg.bsdf(Base_Color=(.7,.85,1,1),Emission_Color=(.55,.78,1,1),Emission_Strength=.3); rn=next(x for x in rg.t.nodes if x.type=='BSDF_PRINCIPLED').inputs['Emission Strength']
    for f,v in((1,.15),(46,.15),(54,7.),(68,1.),(108,.5)): rn.default_value=v; rn.keyframe_insert('default_value',frame=f)
    bpy.ops.mesh.primitive_torus_add(major_radius=.117,minor_radius=.0011,major_segments=160,minor_segments=12,location=(0,-.0118,.150),rotation=(PI/2,0,0)); bpy.context.object.data.materials.append(rg.m)
    # glass fibre from each side; a short pulse of light runs along it
    wv=lambda x:(.020*math.sin(x*5.2)*(abs(x)>.13)*min(1,(abs(x)-.13)/.25),.0042)
    fb=N('fibre'); X=fb.n('SeparateXYZ',Vector=fb.n('NewGeometry').outputs['Position']).outputs[0]; vl=fb.n('Value'); vo=vl.outputs[0]; vo.default_value=-2
    for f,v in((1,-.72),(48,-.10),(56,.10),(104,.72),(108,.78)): vo.default_value=v; vo.keyframe_insert('default_value',frame=f)
    d=fb.ma('ABSOLUTE',fb.ma('SUBTRACT',X,vo)); glow=fb.ma('POWER',fb.ma('MAXIMUM',fb.ma('SUBTRACT',1.,fb.ma('DIVIDE',d,.085)),0.),1.6); q=fb.n('BsdfPrincipled',Base_Color=(.85,.93,1,1),Roughness=.06,IOR=1.45,Transmission_Weight=.75); q.inputs['Emission Color'].default_value=(.60,.82,1,1); fb.set(q.inputs['Emission Strength'],fb.ma('ADD',.05,fb.ma('MULTIPLY',glow,70.))); fb.t.links.new(q.outputs[0],fb.out.inputs[0])
    for a,b in((-1.75,-.058),(.058,1.75)):
        cu=bpy.data.curves.new('f','CURVE'); cu.dimensions='3D'; cu.bevel_depth=.0028; cu.bevel_resolution=6; sp=cu.splines.new('NURBS'); n=80; sp.points.add(n-1); sp.use_endpoint_u=True
        for i in range(n): x=a+(b-a)*i/(n-1); y,z=wv(x); sp.points[i].co=(x,y,z,1)
        cu.materials.append(fb.m); link(bpy.data.objects.new('f',cu)); cy(None,br,a if abs(a)<1 else b,0,.0045,.0055,.020,'x',32,bev=.0008)
    w=bpy.data.worlds.new('w'); S.world=w; w.use_nodes=True; t=w.node_tree; bg=next(x for x in t.nodes if x.type=='BACKGROUND'); tc=t.nodes.new('ShaderNodeTexCoord'); sx=t.nodes.new('ShaderNodeSeparateXYZ'); rp=t.nodes.new('ShaderNodeValToRGB'); t.links.new(tc.outputs['Generated'],sx.inputs[0]); t.links.new(sx.outputs[2],rp.inputs[0]); cr=rp.color_ramp; cr.elements[0].position=.0; cr.elements[0].color=(1.0,.60,.38,1); cr.elements[1].position=.6; cr.elements[1].color=(.20,.33,.56,1); e=cr.elements.new(.10); e.color=(.96,.74,.58,1); e=cr.elements.new(.26); e.color=(.55,.62,.74,1); t.links.new(rp.outputs[0],bg.inputs[0]); bg.inputs[1].default_value=1.
    l=bpy.data.lights.new('a','AREA'); l.shape='RECTANGLE'; l.size=2.; l.size_y=1.; l.energy=10; l.color=(1,.86,.70); o=bpy.data.objects.new('a',l); o.location=(-.8,-1.5,1.6); o.rotation_euler=(V((0,0,.1))-V(o.location)).to_track_quat('-Z','Y').to_euler(); link(o); o.visible_camera=False; o.visible_transmission=False
    c=bpy.data.cameras.new('cam'); cam=bpy.data.objects.new('cam',c); link(cam); S.camera=cam; c.lens=35; c.clip_start=.01; c.clip_end=3000; c.dof.use_dof=True; c.dof.aperture_fstop=3.2; cam.rotation_mode='QUATERNION'
    for f in range(0,FN+2,2):
        u=f/FN; e_=u*u*(3-2*u); p=V((-.34,-1.02,.30)).lerp(V((.22,-.90,.25)),.5*u+.5*e_); tg=V((-.05,0,.145)).lerp(V((.03,0,.145)),e_); key(cam,f,location=p,rotation_quaternion=(tg-p).to_track_quat('-Z','Y')); c.dof.focus_distance=(tg-p).length; c.dof.keyframe_insert('focus_distance',frame=f)
    S.frame_end=FN; bpy.ops.wm.save_as_mainfile(filepath=f'{HERE}/link.blend'); print('saved')
FONT=sorted(__import__('glob').glob('/usr/share/fonts/truetype/**/LiberationSans-Bold.ttf',recursive=True)+__import__('glob').glob('../**/600-normal.ttf',recursive=True))[-1]
if MODE=='build': build()
else:
    bpy.ops.wm.open_mainfile(filepath=f'{HERE}/link.blend'); a,b,st,w,h,sp=map(int,sys.argv[2:8]); S=setup(w,h,sp); S.cycles.max_bounces=8; S.cycles.transmission_bounces=8; S.view_settings.look='AgX - Base Contrast'; S.view_settings.exposure=.3; os.makedirs(HERE+'/kr',exist_ok=True)
    # glare round the pulse is added when the frames are joined
    for f in range(a,b+1,st):
        p=f'{HERE}/kr/{f:04d}.png'
        if os.path.exists(p): continue
        S.frame_set(f); S.render.filepath=p; bpy.ops.render.render(write_still=True)
