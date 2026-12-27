"""Scene 7, closing, part 1: the loaded ship leaves the port at sunrise, the camera rises (0-9.5 s, frames 0-228). closing.py build | render A B STEP W H SPP"""
import sys,os; p_=open('port.py').read(); exec(p_[:p_.index("def build3")].replace("FN=240","FN=240")); SUN=V((.42,.88,.21)).normalized()
def trail(p):
    """foam: a long fading band behind the stern and two bow waves"""
    s=N('trail'); g=s.n('TexCoord').outputs['Object']; X=s.n('SeparateXYZ',Vector=g); mp=s.n('Mapping',Vector=g,Scale=(.35,1.,1.)); n=s.ramp(s.noise(mp,.22,10,.72),.40,.66).outputs[0]; back=s.ma('DIVIDE',s.ma('MULTIPLY',X.outputs[0],-1.),900.); ay=s.ma('ABSOLUTE',X.outputs[1]); w=s.ma('ADD',11.,s.ma('MULTIPLY',s.ma('MAXIMUM',back,0.),42.)); edge=s.ma('MAXIMUM',s.ma('SUBTRACT',1.,s.ma('DIVIDE',ay,w)),0.); fade=s.ma('POWER',s.ma('MAXIMUM',s.ma('SUBTRACT',1.,s.ma('MAXIMUM',back,0.)),0.),1.7); a=s.ma('MINIMUM',s.ma('MULTIPLY',s.ma('MULTIPLY',s.ma('POWER',edge,.55),fade),s.ma('ADD',s.ma('MULTIPLY',n,1.0),.10)),.92)
    d=s.n('BsdfPrincipled',Base_Color=(.80,.86,.87,1),Roughness=.75); t=s.n('BsdfTransparent'); x=s.n('MixShader'); s.set(x.inputs[0],a); s.set(x.inputs[1],t); s.set(x.inputs[2],d); s.t.links.new(x.outputs[0],s.out.inputs[0])
    bm=bmesh.new(); bm.faces.new([bm.verts.new(c) for c in((14,-13,.14),(14,13,.14),(-900,60,.14),(-900,-60,.14))]); fin(bm,'trail',s.m,p,smooth=False)
    s=N('bow'); g=s.n('TexCoord').outputs['UV']; X=s.n('SeparateXYZ',Vector=g); n=s.ramp(s.noise(s.n('TexCoord').outputs['Object'],.30,10,.75),.42,.60).outputs[0]; q=s.ma('SUBTRACT',1.,s.ma('PINGPONG',s.ma('SUBTRACT',X.outputs[1],.5),1.)); q=s.ma('POWER',s.ma('MAXIMUM',s.ma('SUBTRACT',s.ma('MULTIPLY',q,2.),1.),0.),1.4); a=s.ma('MULTIPLY',s.ma('MULTIPLY',q,s.ma('POWER',s.ma('MAXIMUM',s.ma('SUBTRACT',1.,X.outputs[0]),0.),1.2)),s.ma('ADD',s.ma('MULTIPLY',n,.9),.1)); d=s.n('BsdfPrincipled',Base_Color=(.80,.86,.87,1),Roughness=.75); t=s.n('BsdfTransparent'); x=s.n('MixShader'); s.set(x.inputs[0],a); s.set(x.inputs[1],t); s.set(x.inputs[2],d); s.t.links.new(x.outputs[0],s.out.inputs[0])
    for sd in(-1,1):
        bm=bmesh.new(); uv=bm.loops.layers.uv.new('uv'); K=40; rows=[]
        for i in range(K+1):
            u=i/K; x_=164-330*u; c=sd*(1.5+14.5*min(1,u*5)**.7+40*max(0,u-.15)); w_=2.5+9*u; rows.append([bm.verts.new((x_,c+w_*k,.16)) for k in(-1,0,1)])
        for i in range(K):
            for k in(0,1):
                f=bm.faces.new((rows[i][k],rows[i+1][k],rows[i+1][k+1],rows[i][k+1]))
                for l,(a_,b_) in zip(f.loops,((i,k),(i+1,k),(i+1,k+1),(i,k+1))): l[uv].uv=(a_/K,b_/2)
        fin(bm,'bow',s.m,p,smooth=False)
def build7():
    global S,COL
    bpy.ops.wm.open_mainfile(filepath=f'{HERE}/harbour.blend'); S=bpy.context.scene; globals()['S']=S; COL=next(c for c in ([S.collection]+list(S.collection.children_recursive)) if any(o.name.startswith('quay') for o in c.objects)); globals()['COL']=COL
    D=next(o for o in COL.objects if o.name.startswith('dupe') and o.parent is None); D.animation_data_clear(); [bpy.data.objects.remove(o) for o in list(D.children_recursive) if o.name.startswith('wake')]
    # small ship of its own: 11 kn = 5.7 m/s
    A_=math.radians(19); h=V((math.cos(A_),math.sin(A_),0)); P0=V((-250,190,WZ)); q=empty('sail')
    D.parent=q; D.location=(0,0,0); sub=[o for o in D.children if o.parent==D]; ship=[o for o in sub if o.location.length<1e-3 or True]
    for f in(0,FN+2): key(q,f,location=P0+h*5.7*f/24,rotation_euler=(0,0,A_))
    linear(q); trail(q); bpy.context.view_layer.update(); print('dupe children',len(sub),[tuple(round(v) for v in (q.matrix_world.inverted()@o.matrix_world.translation)) for o in sub[:3]])
    # morning sky: soft peach at the horizon near the sun, pale blue above
    w=bpy.data.worlds.new('dawn'); S.world=w; w.use_nodes=True; t=w.node_tree; bg=next(x for x in t.nodes if x.type=='BACKGROUND'); L=t.links.new; nn=t.nodes.new; tc=nn('ShaderNodeTexCoord'); sx=nn('ShaderNodeSeparateXYZ'); rp=nn('ShaderNodeValToRGB'); L(tc.outputs['Generated'],sx.inputs[0]); L(sx.outputs[2],rp.inputs[0]); cr=rp.color_ramp; cr.elements[0].position=.0; cr.elements[0].color=(.93,.76,.62,1); cr.elements[1].position=.7; cr.elements[1].color=(.24,.44,.74,1); e=cr.elements.new(.09); e.color=(.88,.80,.73,1); e=cr.elements.new(.28); e.color=(.55,.70,.86,1)
    dt=nn('ShaderNodeVectorMath'); dt.operation='DOT_PRODUCT'; L(tc.outputs['Generated'],dt.inputs[0]); dt.inputs[1].default_value=SUN; g=nn('ShaderNodeValToRGB'); L(dt.outputs['Value'],g.inputs[0]); c=g.color_ramp; c.elements[0].position=.72; c.elements[0].color=(0,0,0,1); c.elements[1].position=1.; c.elements[1].color=(1.,.62,.32,1); e=c.elements.new(.93); e.color=(.16,.10,.06,1); e=c.elements.new(.985); e.color=(.42,.27,.15,1); ad=nn('ShaderNodeMix'); ad.data_type='RGBA'; ad.blend_type='ADD'; ad.inputs[0].default_value=1; L(rp.outputs[0],ad.inputs[6]); L(g.outputs[0],ad.inputs[7])
    n=nn('ShaderNodeTexNoise'); n.inputs['Scale'].default_value=2.2; n.inputs['Detail'].default_value=9; m=nn('ShaderNodeMapping'); m.inputs['Scale'].default_value=(1,1,5); L(tc.outputs['Generated'],m.inputs[0]); L(m.outputs[0],n.inputs['Vector']); r=nn('ShaderNodeMapRange'); r.inputs[1].default_value=.52; r.inputs[2].default_value=.75; r.inputs[4].default_value=.45; L(n.outputs[0],r.inputs[0]); mx=nn('ShaderNodeMix'); mx.data_type='RGBA'; L(r.outputs[0],mx.inputs[0]); L(ad.outputs[2],mx.inputs[6]); mx.inputs[7].default_value=(1.,.86,.76,1); L(mx.outputs[2],bg.inputs[0]); bg.inputs[1].default_value=.95
    s_=next(o for o in S.objects if o.type=='LIGHT' and o.data.type=='SUN'); s_.data.energy=4.6; s_.data.color=(1,.74,.50); s_.data.angle=.02; s_.rotation_euler=(-SUN).to_track_quat('-Z','Y').to_euler()
    cam=S.camera; cam.animation_data_clear(); cam.data.animation_data_clear(); c=cam.data; c.lens=30; c.clip_end=20000; cam.rotation_mode='QUATERNION'; side=V((-h.y,h.x,0))
    for f in range(0,FN+2):
        t=f/24; sp=P0+h*5.7*t; u=max(0,(t-2.2)/7.6); z=16*math.exp(math.log(1500/16)*(u*u*(3-2*u) if u<1 else 1)); k=ease(2.2,9.6,t); back=lambda a,b: a+(b-a)*k; p=sp+h*back(-150,-260)-side*back(62,20)+V((0,0,z)); tg=sp+h*back(95,70)-side*back(4,0)+V((0,0,back(20,0)))
        nz=lambda s,a:a*MN.noise(V((f*.025,s,0))); p+=V((nz(1,.5),nz(2,.5),nz(3,.35))); key(cam,f,location=p,rotation_quaternion=(tg-p).to_track_quat('-Z','Y'))
    S.frame_end=FN; bpy.ops.wm.save_as_mainfile(filepath=f'{HERE}/closing2.blend'); print('saved',flush=True)
if sys.argv[1]=='build': build7()
else:
    bpy.ops.wm.open_mainfile(filepath=f'{HERE}/closing2.blend'); a,b,st,w,h,sp=map(int,sys.argv[2:8]); S=setup(w,h,sp); S.cycles.max_bounces=3; S.cycles.diffuse_bounces=2; S.view_settings.exposure=.15
    for f in range(a,b+1,st):
        if os.path.exists(f'{HERE}/lr/{f:04d}.png'): continue
        S.frame_set(f); S.render.filepath=f'{HERE}/lr/{f:04d}.png'; bpy.ops.render.render(write_still=True)
