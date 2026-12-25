"""Scene H2: behind the glass two people meet and shake hands; the glass clears a little (7 s, 168 frames). meet.py build | render A B STEP W H SPP"""
import sys,os,json; MODE=sys.argv[1]; HERE_=os.getcwd()
if MODE=='build':
    os.environ['GJ']='gripW.json'; a_=sys.argv; sys.argv=['x','no']; s=open('shake.py').read(); s=s[:s.index("if __name__=='__main__'")]; exec(s); fr=open('frost.py').read(); fr=fr[:fr.index("def buildF")]
    # jacket without a step at the waist
    fr=fr.replace("(.138,1.12),(.146,1.02),(.156,.92),(.163,.82),(.164,.765)","(.104,1.15),(.128,1.08),(.144,1.0),(.155,.92),(.162,.82),(.163,.765)").replace("range(4):\n        for j in range(40)","range(5):\n        for j in range(40)").replace(".0-.015+r*.86",".0-.022+r*.88")
    fr=fr.replace("    arm=bpy.data.armatures.new(name+'arm')","    HD.append([i for i in range(len(P)) if hand[i] and P[i,0]<0 and P[i,2]<.85])\n    arm=bpy.data.armatures.new(name+'arm')",1); HD=[]
    exec(fr); FN=168; HIT=2.45; E=lambda x:max(0,min(1,x))**2*(3-2*max(0,min(1,x))); room(.35)
    C=V((0,.62,1.035)); sg=open('shake.py').read()
    skins=[(.50,.265,.165,1),(.235,.115,.062,1)]; suits=[(.020,.026,.045,1),(.045,.046,.050,1)]; g=json.load(open('gripW.json'))['grip']; people=[]
    for i in(0,1):
        F=figure('P%d'%i,suits[i]); body=bpy.data.objects['P%d'%i]; body.data.materials['P%dskin'%i].node_tree.nodes['Principled BSDF'].inputs[0].default_value=skins[i]
        bm=bmesh.new(); bm.from_mesh(body.data); bm.verts.ensure_lookup_table(); bmesh.ops.delete(bm,geom=[bm.verts[k] for k in HD[i]],context='VERTS'); bm.to_mesh(body.data); bm.free()
        o,H=side('AB'[i],skins[i],tuple(c*.8 for c in skins[i]),suits[i],bool(i),2.+5*i); [o.modifiers.remove(m) for m in list(o.modifiers) if m.type=='MULTIRES']; bm=bmesh.new(); bm.from_mesh(o.data); bmesh.ops.delete(bm,geom=[v for v in bm.verts if v.co.z>.030],context='VERTS'); bm.to_mesh(o.data); bm.free(); tgt=empty('wrist%d'%i,None); tgt.parent=H; tgt.parent_type='BONE'; tgt.parent_bone='fore'; el=empty('pole%d'%i,F,(-.36,.30,.55))
        c=F.pose.bones['loR'].constraints.new('IK'); c.target=tgt; c.chain_count=2; c.pole_target=el; c.pole_angle=math.radians(90); people.append((F,H,H.matrix_world.copy()))
    for o in list(S.objects): # only the shirt cuff stays; the jacket sleeve is the body's own
        if o.name.startswith('sleeve'):
            if True: bpy.data.objects.remove(o)
            else:
                for v in o.data.vertices: v.co.z=min(v.co.z,.085)
    for f in range(0,FN+2,2):
        t=f/24; ap=E((t-.1)/1.95); up=E((t-1.0)/(HIT-1.05)); close=E((t-HIT+.16)/.36); sh=0. if t<HIT+.2 else .024*math.sin((t-HIT-.2)*2*PI*1.7)*math.exp(-((t-HIT-.2)/.95)**2)*min(1,(t-HIT-.2)/.15); nod=E((t-3.6)/.5)*(1-E((t-4.3)/.7))
        for i,(F,H,M) in enumerate(people):
            q=1 if i==0 else -1; x=-q*(.405+.70*(1-ap)); y=C.y+q*.16; ph=ap*2*PI*.75; am=math.sin(PI*ap)
            key(F,f,location=(x,y,.010*abs(math.sin(ph))*am),rotation_euler=(0,0,math.radians(90*q)))
            for s_,k in(('L',1),('R',-1)):
                w_=math.sin(ph)*k*am; rot(F,'th'+s_,f,x=-20*w_-(4*k*q),y=6*k); rot(F,'sh'+s_,f,x=22*max(0,math.cos(ph)*k)*am+2)
            rot(F,'upL',f,x=8*math.sin(ph)*am+1,y=27); rot(F,'loL',f,x=-9); rot(F,'upR',f,x=-10-14*up,y=-24); rot(F,'loR',f,x=-40*up-8,y=0); rot(F,'spine',f,x=1.5+4.5*up+1.2*nod+.5*math.sin(t*1.4+i),z=0); rot(F,'head',f,x=3+7*nod*(1 if i else .7)+.8*math.sin(t*1.1+2*i))
            far=1-up; T=Matrix.Translation(C+V((-q*(.30+.62*(1-ap))*far*1.,q*.10*far-q*.03*(1-close),-.17*far+sh)))@Matrix.Rotation(q*math.radians(52*far),4,'Y'); N_=T@M; key(H,f,location=N_.to_translation(),rotation_euler=N_.to_euler('XYZ',H.rotation_euler) if f else N_.to_euler()); mx_={}
            for n in g: go={tuple(k):v for k,v in OPEN.get(n,[])}; gg={tuple(k):v for k,v in g[n]}; mx_[n]=[(k,go.get(k,0)*(1-close)+gg.get(k,0)*close) for k in((0,1,0),(1,0,0))]
            pose(H,mx_,f)
    fg=next(m for m in bpy.data.materials if m.name.startswith('frost')); r=fg.node_tree.nodes['Principled BSDF'].inputs['Roughness']
    for f,v in((1,.36),(34,.36),(72,.13),(168,.105)): r.default_value=v; r.keyframe_insert('default_value',frame=f)
    c=bpy.data.cameras.new('cam'); cam=bpy.data.objects.new('cam',c); link(cam); S.camera=cam; c.lens=46; c.clip_start=.02; cam.rotation_mode='QUATERNION'
    for f in range(0,FN+2,2):
        u=f/FN; e_=u*u*(3-2*u); p=V((-.30,-2.75,1.34)).lerp(V((.10,-1.55,1.16)),.3*u+.7*e_); tg=V((0,.62,1.16)).lerp(V((0,.62,1.10)),e_); key(cam,f,location=p,rotation_quaternion=(tg-p).to_track_quat('-Z','Y'))
    S.frame_end=FN; bpy.ops.wm.save_as_mainfile(filepath=HERE_+'/meet.blend'); print('saved')
else:
    src=open('mine.py').read(); exec(src[:src.index("if __name__")]); bpy.ops.wm.open_mainfile(filepath=f'{HERE}/meet.blend'); a,b,st,w,h,sp=map(int,sys.argv[2:8]); S=setup(w,h,sp); S.cycles.max_bounces=7; S.cycles.transmission_bounces=6; S.view_settings.look='AgX - Base Contrast'; os.makedirs(HERE+'/mr',exist_ok=True)
    if os.environ.get('CLEAR'): [bpy.data.objects.remove(o) for o in list(S.objects) if o.type=='MESH' and o.data.materials and o.data.materials[0] and o.data.materials[0].name.startswith('frost')]
    for f in range(a,b+1,st):
        p=f'{HERE}/mr/{"c" if os.environ.get("CLEAR") else ""}{f:04d}.png'
        if os.path.exists(p): continue
        S.frame_set(f); S.render.filepath=p; bpy.ops.render.render(write_still=True)
