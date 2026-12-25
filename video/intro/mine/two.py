import sys; R_=float(sys.argv[1]); T_=sys.argv[2]; sys.argv=['x','no']; s=open('frost.py').read(); exec(s[:s.index("def buildF")])
room(R_ if R_>0 else .3)
if R_==0: [bpy.data.objects.remove(o) for o in list(S.objects) if o.type=='MESH' and o.data.materials and o.data.materials[0] and o.data.materials[0].name.startswith('frost')]
A=figure('P1',(.020,.026,.045,1)); B=figure('P2',(.045,.046,.050,1)); C=V((0,.75,1.02))
for q,(F,hd,el) in enumerate(((A,90,1),(B,-90,1))):
    F.rotation_euler=(0,0,math.radians(hd)); F.scale=(1,1,1) if q==0 else (.96,.96,.96)
    for s_,k in(('L',1),('R',-1)): rot(F,'th'+s_,1,x=-4 if k*(1-2*q)>0 else 5,y=6*k); rot(F,'sh'+s_,1,x=3)
    rot(F,'upL',1,x=2,y=27); rot(F,'loL',1,x=-10); rot(F,'upR',1,x=-24,y=-22,z=6); rot(F,'loR',1,x=-46,y=-4,z=4); rot(F,'haR',1,x=4,z=0); rot(F,'spine',1,x=5); rot(F,'head',1,x=5)
    F.location=(0,0,0); S.frame_set(1); bpy.context.view_layer.update(); pb=F.pose.bones['haR']; h=F.matrix_world@(pb.head.lerp(pb.tail,.75)); print(q,h); d=C-h; F.location=(d.x,d.y,0 if q==0 else 0)
c=bpy.data.cameras.new('cam'); cam=bpy.data.objects.new('cam',c); link(cam); S.camera=cam; c.lens=50; c.clip_start=.02; p=V((.25,-2.2,1.30)); cam.location=p; cam.rotation_euler=(V((0,.75,1.17))-p).to_track_quat('-Z','Y').to_euler()
S=setup(800,450,16); S.cycles.max_bounces=7; S.cycles.transmission_bounces=6; S.view_settings.look='AgX - Base Contrast'; S.render.filepath=f'{HERE}/two{T_}.png'; bpy.ops.render.render(write_still=True)
