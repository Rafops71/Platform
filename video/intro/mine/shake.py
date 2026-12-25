"""The handshake: two CC0 hands (Blender Studio Human Base Meshes, 'Hand - Realistic', Dan Ulrich) with own joints. shake.py build | still F W H SPP OUT"""
import sys,os,json; src=open('mine.py').read(); exec(src[:src.index("if __name__")]); import numpy as np; from mathutils import Quaternion
HB=os.path.abspath('../hand/hand0.blend')
FING={'index':(19,16,3),'middle':(18,15,4),'ring':(17,14,5),'pinky':(13,12,11),'thumb':(23,22,21)}
def rig(tag):
    with bpy.data.libraries.load(HB) as (a,b): b.objects=['Hand  - Realistic']
    o=b.objects[0]; o.name='hand'+tag; link(o); o.location=(0,0,0); me=o.data; fs=me.attributes['.sculpt_face_set']; G={}
    for p in me.polygons: G.setdefault(fs.data[p.index].value,set()).update(p.vertices)
    P=np.array([v.co for v in me.vertices]); mid=lambda a,b: V(P[list(G[a]&G[b])].mean(0))
    arm=bpy.data.armatures.new('arm'+tag); A=bpy.data.objects.new('arm'+tag,arm); link(A); bpy.context.view_layer.objects.active=A; bpy.ops.object.mode_set(mode='EDIT'); J={}
    eb=arm.edit_bones; f=eb.new('fore'); f.head=(.004,.0,.075); f.tail=(.004,.001,-.008); h=eb.new('hand'); h.head=f.tail; h.tail=(.004,.0,-.075); h.parent=f
    for n,(a,b_,c) in FING.items():
        p0,p1,p2=mid(24,a),mid(a,b_),mid(b_,c); d=(p0-p1).normalized(); tip=V(P[list(G[c])].mean(0)); tip=p2+(tip-p2)*1.8
        if n=='thumb': p0=V((.024,.010,-.024)); q0=mid(24,23); chain=[p0,q0,mid(23,22),mid(22,21)]; tip=chain[3]+(V(P[list(G[21])].mean(0))-chain[3])*1.8; chain.append(tip)
        else: chain=[p0+d*.017,p1,p2,tip]
        par=h
        for i in range(len(chain)-1): b=eb.new(f'{n}{i}'); b.head=chain[i]; b.tail=chain[i+1]; b.parent=par; par=b
    bpy.ops.object.mode_set(mode='OBJECT'); mr=[m for m in o.modifiers]; lv=mr[0].total_levels
    bpy.ops.object.select_all(action='DESELECT'); o.select_set(True); A.select_set(True); bpy.context.view_layer.objects.active=A; bpy.ops.object.parent_set(type='ARMATURE_AUTO')
    am=next(m for m in o.modifiers if m.type=='ARMATURE'); am.use_deform_preserve_volume=True; print('groups',len(o.vertex_groups),[m.type for m in o.modifiers],'unweighted',sum(1 for v in me.vertices if not v.groups))
    sb=o.modifiers.new('sub','SUBSURF'); sb.levels=sb.render_levels=2; return o,A
def pose(A,rots,f=None):
    """rots: bone -> list of (axis in the rest hand frame, degrees)"""
    for n,l in rots.items():
        pb=A.pose.bones[n]; B=pb.bone.matrix_local.to_3x3().to_quaternion(); q=Quaternion()
        for ax,d in l: q=Quaternion(V(ax),math.radians(d))@q
        pb.rotation_mode='QUATERNION'; pb.rotation_quaternion=B.inverted()@q@B
        if f is not None: pb.keyframe_insert('rotation_quaternion',frame=f)
def skin(tone,red):
    s=N('skin'); P=s.n('TexCoord').outputs['Object']; a=s.ramp(s.noise(P,38.,6,.6),.35,.68).outputs[0]; v=s.ramp(s.noise(P,150.,5,.6),.42,.62).outputs[0]; k=s.mix(s.ma('MULTIPLY',a,.55),tone,red); k=s.mix(s.ma('MULTIPLY',v,.18),k,tuple(c*.72 for c in tone[:3])+(1,))
    vo=s.t.nodes.new('ShaderNodeTexVoronoi'); vo.feature='DISTANCE_TO_EDGE'; vo.inputs['Scale'].default_value=820; m=s.n('Mapping',Vector=P,Scale=(1.,1.,.62)); s.set(vo.inputs['Vector'],m); por=s.ramp(vo.outputs['Distance'],.0,.10).outputs[0]
    wv=s.noise(s.n('Mapping',Vector=P,Scale=(30,30,420)),1.,4,.6); h=s.ma('ADD',s.ma('MULTIPLY',por,.45),s.ma('ADD',s.ma('MULTIPLY',wv,.55),s.ma('MULTIPLY',s.noise(P,95.,5,.6),2.2)))
    b=s.n('Bump',Strength=.55,Distance=.00045,Height=h); s.bsdf(Base_Color=k,Roughness=s.ma('ADD',.40,s.ma('MULTIPLY',v,.16)),Normal=b,Subsurface_Weight=.22,Subsurface_Radius=(.0075,.0024,.0012),Subsurface_Scale=1.); return s.m
def nail(o,tone):
    n=N('nail'); n.bsdf(Base_Color=tone,Roughness=.22,Subsurface_Weight=.2,Subsurface_Radius=(.004,.002,.001),Subsurface_Scale=1.); o.data.materials.append(n.m); fs=o.data.attributes['.sculpt_face_set']
    for p in o.data.polygons: p.material_index=1 if fs.data[p.index].value==10 else 0
def cloth(n,c,sc,rough=.9,bump=.5):
    s=N(n); u=s.n('TexCoord').outputs['UV']; X=s.n('SeparateXYZ',Vector=u); w=lambda q,k: s.ma('ADD',.5,s.ma('MULTIPLY',.5,s.ma('SINE',s.ma('MULTIPLY',q,k)))); a=w(s.ma('ADD',X.outputs[0],s.ma('MULTIPLY',X.outputs[1],.5)),sc*6.283); b=w(X.outputs[1],sc*6.283); h=s.ma('ADD',a,b); P=s.n('TexCoord').outputs['Object']; k=s.mix(s.ma('MULTIPLY',s.noise(P,260.,5,.7),.7),c,tuple(x*1.9 for x in c[:3])+(1,)); s.bsdf(Base_Color=k,Roughness=rough,Sheen_Weight=.35,Sheen_Roughness=.4,Normal=s.n('Bump',Strength=bump,Distance=.0003,Height=h)); return s.m
def sleeve(A,z0,z1,r0,r1,m,seed,fold,th=.0016):
    """a tube round the forearm (rest frame), z0 = hem towards the hand; soft folds; follows the forearm bone"""
    bm=bmesh.new(); uv=bm.loops.layers.uv.new('uv'); n,k=96,70; rows=[]
    for i in range(k+1):
        u=i/k; z=z0+(z1-z0)*u; row=[]
        for j in range(n):
            a=2*PI*j/n; r=r0+(r1-r0)*u; q=V((math.cos(a)*1.1,math.sin(a)*1.1,z*16+seed)); r+=fold*(MN.noise(q)*1.+.55*MN.noise(q*2.3+V((0,0,z*30))))*min(1,u*5+.15)+.0006*math.exp(-u*60); row.append(bm.verts.new((.004+r*1.12*math.cos(a),.001+r*.93*math.sin(a),z)))
        rows.append(row)
    for i in range(k):
        for j in range(n):
            f=bm.faces.new((rows[i][j],rows[i][(j+1)%n],rows[i+1][(j+1)%n],rows[i+1][j]))
            for l,(x,y) in zip(f.loops,((j,i),(j+1,i),(j+1,i+1),(j,i+1))): l[uv].uv=(x/n*.30,y/k*(z1-z0))
    o=fin(bm,'sleeve',m,None); so=o.modifiers.new('s','SOLIDIFY'); so.thickness=th; so.offset=1; be=o.modifiers.new('b','BEVEL'); be.width=th*.45; be.segments=3; be.limit_method='ANGLE'; o.parent=A; o.parent_type='BONE'; o.parent_bone='fore'; bone=A.data.bones['fore']; o.matrix_parent_inverse=(Matrix.Translation((0,bone.length,0)).inverted()@bone.matrix_local.inverted()); return o
GRIP={'hand':[((0,1,0),15)],
 'index0':[((0,1,0),-2),((1,0,0),14)],'index1':[((1,0,0),50)],'index2':[((1,0,0),24)],
 'middle0':[((0,1,0),-1),((1,0,0),14)],'middle1':[((1,0,0),66)],'middle2':[((1,0,0),30)],
 'ring0':[((0,1,0),-3),((1,0,0),18)],'ring1':[((1,0,0),68)],'ring2':[((1,0,0),32)],
 'pinky0':[((0,1,0),-13),((1,0,0),26)],'pinky1':[((1,0,0),62)],'pinky2':[((1,0,0),30)],
 'thumb0':[((0,1,0),4),((1,0,0),2)],'thumb1':[((0,1,0),2),((1,0,0),10)],'thumb2':[((0,1,0),10),((1,0,0),12)],'thumb3':[((0,1,0),10),((1,0,0),14)]}
TILT=33.; GAP=.0065; WEB=(.036,.018,-.082)
def side(tag,tone,red,suit,flip,seed):
    o,A=rig(tag); o.data.materials.clear(); o.data.materials.append(skin(tone,red)); nail(o,tuple(min(1,c*1.15+.05) for c in tone[:3])+(1,)); pose(A,json.load(open(GJ))['grip'])
    sleeve(A,.028,.20,.0305,.034,cloth('shirt',(.62,.64,.67,1),900,.8,.35),seed,.0010); sleeve(A,.043,.42,.0370,.056,cloth('suit'+tag,suit,520),seed+9,.0060,.0028)
    # rest frame: fingers -z, thumb +x, palm +y  ->  fingers +X, thumb +Z, palm +Y
    M=Matrix(json.load(open(GJ))['M']); A.matrix_world=(Matrix.Rotation(PI,4,'Z') if flip else Matrix.Identity(4))@M; return o,A
OPEN={'hand':[((0,1,0),18)],'index0':[((1,0,0),6)],'index1':[((1,0,0),10)],'index2':[((1,0,0),7)],'middle0':[((1,0,0),8)],'middle1':[((1,0,0),12)],'middle2':[((1,0,0),8)],'ring0':[((1,0,0),10)],'ring1':[((1,0,0),14)],'ring2':[((1,0,0),9)],'pinky0':[((0,1,0),-4),((1,0,0),12)],'pinky1':[((1,0,0),15)],'pinky2':[((1,0,0),9)],'thumb0':[((0,1,0),-6),((1,0,0),-8)],'thumb1':[((0,1,0),-4)],'thumb2':[((0,1,0),2)],'thumb3':[((0,1,0),6)]}
FN=168; HIT=2.35; GJ=os.environ.get('GJ','grip2.json')
def buildS():
    """hands meet at HIT s, two shakes, hold; behind them the office with the evening window; the frosted glass is laid over it afterwards"""
    fr=open('frost.py').read(); G_=globals(); exec(compile(fr[:fr.index("def buildF")].replace("MODE=sys.argv[1]","MODE='x'"),'f','exec'),G_)
    a=side('A',(.50,.265,.165,1),(.56,.20,.125,1),(.013,.020,.040,1),False,2.); b=side('B',(.235,.115,.062,1),(.25,.085,.045,1),(.050,.052,.056,1),True,7.); g=json.load(open(GJ))['grip']; E=lambda x:max(0,min(1,x))**2*(3-2*max(0,min(1,x)))
    base=[(q[1],q[1].matrix_world.copy()) for q in(a,b)]; bpy.context.view_layer.update()
    for f in range(0,FN+2):
        t=f/24; close=E((t-HIT+.16)/.36); far=1-E((t-.2)/(HIT-.2)); far=far**.9; sh=0. if t<HIT+.2 else .021*math.sin((t-HIT-.2)*2*PI*1.75)*math.exp(-((t-HIT-.2)/.85)**2)*min(1,(t-HIT-.2)/.15)
        for i,(A,M) in enumerate(base):
            q=1 if i==0 else -1; pr=E((t-HIT+.55)/.5); off=V((-q*(.30*far+.0*(1-pr)),-q*.034*(1-close)*1.,-.05*far*far+sh+.0025*MN.noise(V((t*.7,i*0.,1.))))); T=Matrix.Translation(off)@Matrix.Rotation(math.radians(q*(5*far)+q*0),4,'Y')@Matrix.Rotation(math.radians(sh*60),4,'X'); N_=T@M; key(A,f,location=N_.to_translation(),rotation_euler=N_.to_euler('XYZ',A.rotation_euler) if f else N_.to_euler())
            mixr={}
            for n in g:
                go={tuple(k):v for k,v in OPEN.get(n,[])}; gg={tuple(k):v for k,v in g[n]}; mixr[n]=[(k,go.get(k,0)*(1-close)+gg.get(k,0)*close) for k in((0,1,0),(1,0,0))]
            pose(A,mixr,f)
    # background: the same evening window, far behind; warm lamps
    e=N('dusk'); x=e.n('SeparateXYZ',Vector=e.n('TexCoord').outputs['Object']); r=e.ramp(e.ma('ADD',e.ma('MULTIPLY',x.outputs[2],.36),.5),0.,1.); r.color_ramp.elements[0].color=(1.,.60,.36,1); r.color_ramp.elements[1].color=(.45,.62,.86,1); q=r.color_ramp.elements.new(.42); q.color=(.98,.84,.68,1); em=e.n('Emission',Strength=1.7); e.set(em.inputs[0],r); e.t.links.new(em.outputs[0],e.out.inputs[0]); G_['quad']('win',e.m,None,5.6,2.5,(0,4.6,.25),(0,0,0)); steel=mat_('steelb',(.05,.052,.055),.35); wall=mat_('wallb',(.42,.40,.38),.85); [bx(None,steel,x_,4.5,.25,.09,.05,2.7,r=.003) for x_ in(-1.9,0.05,1.9)]; bx(None,wall,0,4.7,-1.05,9,.1,.3); bx(None,wall,-3.4,2,.2,.1,6,3); bx(None,wall,3.4,2,.2,.1,6,3); bx(None,mat_('floorb',(.16,.13,.11),.4),0,2,-1.12,7,8,.05)
    w=bpy.data.worlds.new('w'); S.world=w; w.use_nodes=True; bg=next(q for q in w.node_tree.nodes if q.type=='BACKGROUND'); bg.inputs[0].default_value=(.75,.83,1,1); bg.inputs[1].default_value=.22
    def area(loc,sx,sy,e,c):
        l=bpy.data.lights.new('a','AREA'); l.shape='RECTANGLE'; l.size=sx; l.size_y=sy; l.energy=e; l.color=c; o=bpy.data.objects.new('a',l); o.location=loc; o.rotation_euler=(-V(loc)).to_track_quat('-Z','Y').to_euler(); link(o); o.visible_camera=False
    area((-.9,-.9,1.1),.7,.9,17,(1,.93,.84)); area((1.2,.7,.7),.5,1.,20,(1,.78,.55)); area((.3,-1.5,.1),1.2,.6,3.5,(.8,.9,1)); area((-.6,1.4,.7),1.2,1.,16,(1,.86,.70))
    c=bpy.data.cameras.new('cam'); cam=bpy.data.objects.new('cam',c); link(cam); S.camera=cam; c.lens=60; c.clip_start=.01; c.dof.use_dof=True; c.dof.aperture_fstop=2.8; cam.rotation_mode='QUATERNION'
    for f in range(0,FN+2,2):
        u=f/FN; p=V((.16,-1.02,.20)).lerp(V((.02,-.70,.13)),u*u*(3-2*u)*.6+u*.4); tg=V((0,0,-.01)); p+=V((.002*MN.noise(V((f*.03,1,0))),0,.002*MN.noise(V((f*.03,3,0))))); key(cam,f,location=p,rotation_quaternion=(tg-p).to_track_quat('-Z','Y')); c.dof.focus_distance=(tg-p).length-.02; c.dof.keyframe_insert('focus_distance',frame=f)
    S.frame_end=FN; bpy.ops.wm.save_as_mainfile(filepath=f'{HERE}/shake.blend'); print('saved')
def mat_(n,c,r): s=N(n); s.bsdf(Base_Color=(*c,1),Roughness=r); return s.m
def key(o,f,**k):
    for a,v in k.items(): setattr(o,a,v); o.keyframe_insert(a,frame=f)
if __name__=='__main__':
    if sys.argv[1]=='build': buildS()
    else:
        bpy.ops.wm.open_mainfile(filepath=f'{HERE}/shake.blend'); a,b,st,w,h,sp=map(int,sys.argv[2:8]); S=setup(w,h,sp); S.view_settings.look='AgX - Base Contrast'; S.view_settings.exposure=.15; os.makedirs(HERE+'/hr',exist_ok=True)
        for f in range(a,b+1,st):
            p=f'{HERE}/hr/{f:04d}.png'
            if os.path.exists(p): continue
            S.frame_set(f); S.render.filepath=p; bpy.ops.render.render(write_still=True)
