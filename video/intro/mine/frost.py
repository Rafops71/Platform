"""Scene F: frosted glass, someone behind it, only an outline (9 s, 216 frames). frost.py build | render A B STEP W H SPP"""
import sys,os; MODE=sys.argv[1]; src=open('mine.py').read(); exec(src[:src.index("if __name__")]); o_=open('office.py').read(); exec(o_[o_.index("def key("):o_.index("def build4")]); import numpy as np; FN=216; T2=2*PI
BB=os.path.abspath('../hand/bl/human-base-meshes-bundle-v1.4.1/human_base_meshes_bundle.blend')
def figure(name,suit):
    """a clothed person (CC0 body, smoothed into a suit) with a simple skeleton; only ever seen through frosted glass"""
    with bpy.data.libraries.load(BB) as (a,b): b.objects=['GEO-body_male_realistic']
    o=b.objects[0]; o.name=name; link(o); [o.modifiers.remove(m) for m in list(o.modifiers)]; o.parent=None; o.animation_data_clear(); o.location=(0,0,0); o.rotation_euler=(0,0,0); o.vertex_groups.clear(); me=o.data; P=np.array([v.co for v in me.vertices]); ax=np.abs(P[:,0]); hand=(P[:,2]<.875)&(ax>.33); head=(P[:,2]>1.425)&(ax<.13); cl=~(hand|head)
    E=np.array([e.vertices for e in me.edges]); deg=np.bincount(E.ravel(),minlength=len(P)); Q=P.copy()
    for _ in range(40):
        A=np.zeros_like(Q); np.add.at(A,E[:,0],Q[E[:,1]]); np.add.at(A,E[:,1],Q[E[:,0]]); A/=deg[:,None]; Q[cl]=.5*Q[cl]+.5*A[cl]
    for v,q in zip(me.vertices,Q): v.co=q
    me.update(); nr=np.array([v.normal for v in me.vertices]); th=np.where(P[:,2]>.9,.020,np.where(P[:,2]>.55,.036,.048))
    for i,v in enumerate(me.vertices):
        if cl[i]: v.co=V(Q[i])+V(nr[i])*float(th[i])
    def mm(n,c,r): s=N(n); s.bsdf(Base_Color=c,Roughness=r); return s.m
    me.materials.clear(); [me.materials.append(m) for m in(mm(name+'suit',suit,.9),mm(name+'skin',(.42,.24,.16,1),.5),mm(name+'hair',(.02,.014,.01,1),.6),mm(name+'shirt',(.75,.77,.8,1),.8),mm(name+'shoe',(.01,.008,.007,1),.3))]
    for p in me.polygons:
        c=P[list(p.vertices)].mean(0); p.use_smooth=True; h=c[2]>1.425 and abs(c[0])<.13; p.material_index=(2 if c[2]>1.625 or (c[1]>-.02 and c[2]>1.50) else 1) if h else 1 if c[2]<.875 and abs(c[0])>.33 else 4 if c[2]<.09 else 3 if c[1]<-.03 and c[2]>1.22 and abs(c[0])<.012+(c[2]-1.22)*.28 else 0
    arm=bpy.data.armatures.new(name+'arm'); A=bpy.data.objects.new(name+'arm',arm); link(A); bpy.context.view_layer.objects.active=A; bpy.ops.object.mode_set(mode='EDIT'); eb=arm.edit_bones
    def B(n,h,t,p=None): b=eb.new(n); b.head=h; b.tail=t; b.parent=eb[p] if p else None
    B('hips',(0,0,.90),(0,0,1.02)); B('spine',(0,0,1.02),(0,0,1.40),'hips'); B('head',(0,-.02,1.40),(0,-.05,1.66),'spine')
    for s_,k in(('L',1),('R',-1)): B('up'+s_,(.165*k,-.0,1.35),(.30*k,.03,1.10),'spine'); B('lo'+s_,(.30*k,.03,1.10),(.40*k,-.06,.87),'up'+s_); B('ha'+s_,(.40*k,-.06,.87),(.43*k,-.12,.74),'lo'+s_); B('th'+s_,(.095*k,0,.88),(.15*k,.01,.48),'hips'); B('sh'+s_,(.15*k,.01,.48),(.20*k,.05,.08),'th'+s_); B('fo'+s_,(.20*k,.05,.08),(.24*k,-.10,.02),'sh'+s_)
    bpy.ops.object.mode_set(mode='OBJECT'); bpy.ops.object.select_all(action='DESELECT'); o.select_set(True); A.select_set(True); bpy.context.view_layer.objects.active=A; bpy.ops.object.parent_set(type='ARMATURE_AUTO'); print(name,'unweighted',sum(1 for v in me.vertices if not v.groups))
    # jacket skirt
    bm=bmesh.new(); g=[[bm.verts.new((r*1.13*math.cos(a),.0-.015+r*.86*math.sin(a),z)) for a in [T2*i/40 for i in range(40)]] for r,z in((.138,1.12),(.146,1.02),(.156,.92),(.163,.82),(.164,.765))]
    for i in range(4):
        for j in range(40): bm.faces.new((g[i][j],g[i+1][j],g[i+1][(j+1)%40],g[i][(j+1)%40]))
    q=fin(bm,name+'skirt',me.materials[0],None); q.parent=A; q.parent_type='BONE'; q.parent_bone='hips'; b=arm.bones['hips']; q.matrix_parent_inverse=(Matrix.Translation((0,b.length,0)).inverted()@b.matrix_local.inverted()); return A
def rot(A,n,f,x=0,y=0,z=0):
    from mathutils import Euler; pb=A.pose.bones[n]; B=pb.bone.matrix_local.to_3x3(); pb.rotation_mode='QUATERNION'; pb.rotation_quaternion=(B.inverted()@Euler((math.radians(x),math.radians(y),math.radians(z))).to_matrix()@B).to_quaternion(); pb.keyframe_insert('rotation_quaternion',frame=f)
def walk(A,x0,x1,y,t0,t1,face,fps=24,step=.66):
    """walks along x from x0 to x1, then turns towards the glass (face = final heading in degrees, 0 = at the camera)"""
    d=1 if x1>x0 else -1; L=abs(x1-x0)
    for f in range(1,FN+2,2):
        t=f/fps; u=min(1,max(0,(t-t0)/(t1-t0))); v=u-.12*math.sin(2*PI*u)/(2*PI)*0; sd=L*(u if u<.75 else .75+.25*(1-(1-(u-.75)/.25)**2)*.5+.25*.0+(.125*((u-.75)/.25))); sd=min(L,sd); ph=PI*sd/step; am=min(1,max(0,(1-u)/.16)); tr=min(1,max(0,(t-t1+.45)/1.1)); tr=tr*tr*(3-2*tr); hd=d*90*(1-tr)+face*tr; idle=math.sin(t*1.3); sn=math.sin(ph)*am
        key(A,f,location=(x0+d*sd,y,.012*abs(math.cos(ph))*am-.004),rotation_euler=(0,0,math.radians(hd+1.6*idle*tr)))
        for s_,k in(('L',1),('R',-1)):
            q=sn*k; rot(A,'th'+s_,f,x=-(26*q)*1.,y=(7.0)*k); kn=(18+32*max(0,math.cos(ph)*k*1.))*am*(1 if True else 0); rot(A,'sh'+s_,f,x=kn*.9*(1 if q<.9 else .3)); rot(A,'up'+s_,f,x=(13*q)-2,y=27*k-1.5*k*idle*tr); rot(A,'lo'+s_,f,x=-(9+6*max(0,-q))-10*tr*(1 if k>0 else .2)*0-6,y=0)
        rot(A,'spine',f,x=1.5+.6*idle,y=.8*idle*tr); rot(A,'head',f,x=2,z=6*math.sin(t*.9)*tr)
def room(glass_rough=.35):
    steel=mat('steel',(.05,.052,.055),.35,1.,.03,300); wall=mat('wall',(.55,.54,.52),.85,0,.2,60,.04); fl=mat('floor',(.16,.13,.11),.35,0,.05,30); tab=wood(); lea=mat('leather',(.03,.028,.026),.5,0,.8,380,.3)
    g=N('frost'); P=g.n('TexCoord').outputs['Object']; g.bsdf(Base_Color=(.93,.97,.98,1),Roughness=glass_rough,IOR=1.45,Transmission_Weight=1.,Normal=g.n('Bump',Strength=.05,Distance=.001,Height=g.noise(P,900,3)))
    xs=(-3.3,-1.35,1.35,3.3)
    for a,b in zip(xs,xs[1:]): bx(None,g.m,(a+b)/2,0,1.32,b-a-.05,.010,2.58,r=.001)
    [bx(None,steel,x,0,1.32,.045,.06,2.64,r=.003) for x in xs]; bx(None,steel,0,0,.02,6.7,.07,.04,r=.003); bx(None,steel,0,0,2.63,6.7,.07,.05,r=.003); cy(None,steel,1.16,-.055,1.12,.011,.62,'z',24,bev=.002); [cy(None,steel,1.16,-.028,z,.007,.05,'y',16) for z in(.90,1.34)]
    bx(None,fl,0,1,-.03,12,12,.06,r=.001); bx(None,wall,0,1,2.75,12,12,.1,r=.001); bx(None,wall,-3.42,0,1.35,.16,12,2.8,r=.001); bx(None,wall,3.42,0,1.35,.16,12,2.8,r=.001)
    # the room behind the glass: a wide window with the last daylight
    e=N('dusk'); x=e.n('SeparateXYZ',Vector=e.n('TexCoord').outputs['Object']); r=e.ramp(e.ma('ADD',e.ma('MULTIPLY',x.outputs[2],.36),.5),0.,1.); r.color_ramp.elements[0].color=(1.,.60,.36,1); r.color_ramp.elements[1].color=(.45,.62,.86,1); q=r.color_ramp.elements.new(.42); q.color=(.98,.84,.68,1); em=e.n('Emission',Strength=3.4); e.set(em.inputs[0],r); e.t.links.new(em.outputs[0],e.out.inputs[0]); quad('win',e.m,None,5.6,2.5,(0,4.6,1.35),(0,0,0)); [bx(None,steel,x,4.55,1.35,.07,.05,2.7,r=.003) for x in(-1.9,-.0,1.9)]; bx(None,wall,0,4.7,.05,7,.1,.2)
    w=bpy.data.worlds.new('w'); S.world=w; w.use_nodes=True; bg=next(x for x in w.node_tree.nodes if x.type=='BACKGROUND'); bg.inputs[0].default_value=(.4,.5,.65,1); bg.inputs[1].default_value=.05
    def area(loc,to,sx,sy,en,c): l=bpy.data.lights.new('a','AREA'); l.shape='RECTANGLE'; l.size=sx; l.size_y=sy; l.energy=en; l.color=c; o=bpy.data.objects.new('a',l); o.location=loc; o.rotation_euler=(V(to)-V(loc)).to_track_quat('-Z','Y').to_euler(); link(o); o.visible_camera=False; o.visible_glossy=False
    area((-2.2,-3.2,2.5),(0,-1.2,.6),1.4,1.4,26,(1,.82,.62)); return steel,wall,tab,lea,area
def buildF():
    steel,wall,tab,lea,area=room(); A=figure('P1',(.020,.026,.045,1)); walk(A,-2.75,.12,.36,.0,3.3,0)
    # our side: the end of a table, an open laptop, a chair
    bx(None,tab,-.15,-1.75,.735,2.6,1.1,.04,r=.006); [bx(None,steel,x,-1.75,.36,.06,.8,.70,r=.004) for x in(-1.2,.9)]
    with bpy.data.libraries.load(f'{HERE}/postP.blend') as (a,b): b.objects=list(a.objects)
    ob=[o for o in b.objects if o]; root=lambda o: o if o.parent is None else root(o.parent); L=[o for o in ob if root(o).name.startswith('laptop')]; [link(o) for o in L]; r=next(o for o in L if o.parent is None); r.location=(-.72,-1.62,.756); r.rotation_euler=(0,0,math.radians(-24)); scr=next(o for o in L if o.name.startswith('screen')); im=next(n.image for n in scr.data.materials[0].node_tree.nodes if n.type=='TEX_IMAGE'); im.source='FILE'; im.filepath=os.path.abspath('../app4/scrD/0366.png')
    area((-.72,-1.35,1.1),(-.75,-2.,.8),.3,.2,.5,(.8,.9,1))
    c=bpy.data.cameras.new('cam'); cam=bpy.data.objects.new('cam',c); link(cam); S.camera=cam; c.lens=36; c.clip_start=.02; c.dof.use_dof=True; c.dof.aperture_fstop=2.8; cam.rotation_mode='QUATERNION'
    for f in range(0,FN+2,2):
        u=f/FN; e_=u*u*(3-2*u); p=V((-.95,-3.55,1.42)).lerp(V((-.25,-2.35,1.46)),.35*u+.65*e_); tg=V((-.25,0,1.20)).lerp(V((.10,0,1.36)),e_); p+=V((.004*MN.noise(V((f*.03,1,0))),0,.004*MN.noise(V((f*.03,3,0))))); key(cam,f,location=p,rotation_quaternion=(tg-p).to_track_quat('-Z','Y')); c.dof.focus_distance=(tg-p).length; c.dof.keyframe_insert('focus_distance',frame=f)
    S.frame_end=FN; bpy.ops.wm.save_as_mainfile(filepath=f'{HERE}/frost.blend'); print('saved',flush=True)
if __name__=='__main__':
    if MODE=='build': buildF()
    elif MODE=='render':
        bpy.ops.wm.open_mainfile(filepath=f'{HERE}/frost.blend'); a,b,st,w,h,sp=map(int,sys.argv[2:8]); S=setup(w,h,sp); S.cycles.max_bounces=7; S.cycles.transmission_bounces=6; S.view_settings.look='AgX - Base Contrast'; os.makedirs(HERE+'/fr',exist_ok=True)
        for f in range(a,b+1,st):
            p=f'{HERE}/fr/{f:04d}.png'
            if os.path.exists(p): continue
            S.frame_set(f); S.render.filepath=p; bpy.ops.render.render(write_still=True)
