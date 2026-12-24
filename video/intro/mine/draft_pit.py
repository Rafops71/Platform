"""ROUGH DRAFT of the mine scene, 0-8 s: high over the pit, then gliding down to the excavator. draft_pit.py build | render A B STEP W H SPP"""
import sys,os; src=open('mine.py').read(); exec(src[:src.index("if __name__")])
import numpy as np
T=PI*2; R0,W,H,NB=58.,17.,13.,6
def spiral(x,y):
    r=math.hypot(x,y*1.15); th=(math.atan2(y,x)%T)/T; r+=26*MN.noise(V((x*.0065,y*.0065,1)))+9*MN.noise(V((x*.02,y*.02,2)))+3.2*MN.fractal(V((x*.05,y*.05,4)),1,2,4); return r,th
def pz(x,y):
    r,th=spiral(x,y); L=(r-R0)/W-th; p=V((x,y,0)); n=math.floor(L); f=L-n; w=.22 # last part of each step is the rock wall up to the next one
    z=H*(n+th)+H*ease(1-w,1,f)
    if n<0: z=0 if n<-1 else max(0,H*(n+th)+H*ease(1-w,1,f))
    z=max(0,min(z,H*NB)); return z+.35*MN.fractal(p*.06,1,2,5)+.12*MN.fractal(p*.5,1,2,3)
def onroad(n,th): # middle of the road on step n, th in turns
    r=R0+W*(n+th+.36); a=th*T; x,y=r*math.cos(a),r*math.sin(a)/1.15
    for _ in range(6):
        q,_t=spiral(x,y); k=r/q; x*=k; y*=k
    return V((x,y,pz(x,y)))
def flat(m,c,r=.8,me=0.):
    m.use_nodes=True; t=m.node_tree; t.nodes.clear(); o=t.nodes.new('ShaderNodeOutputMaterial'); b=t.nodes.new('ShaderNodeBsdfPrincipled'); b.inputs['Base Color'].default_value=c; b.inputs['Roughness'].default_value=r; b.inputs['Metallic'].default_value=me; t.links.new(b.outputs[0],o.inputs[0])
def joined(root,name):
    bpy.context.view_layer.update(); os_=[o for o in root.children_recursive if o.type in('MESH','CURVE')]; dg=bpy.context.evaluated_depsgraph_get(); bm=bmesh.new(); mats=[]; inv=root.matrix_world.inverted()
    for o in os_:
        me=bpy.data.meshes.new_from_object(o.evaluated_get(dg)); me.transform(inv@o.matrix_world); mt=o.data.materials[0]
        if mt not in mats: mats.append(mt)
        k=len(bm.faces); bm.from_mesh(me); bm.faces.ensure_lookup_table(); i=mats.index(mt)
        for f in bm.faces[k:]: f.material_index=i
    me=bpy.data.meshes.new(name); bm.to_mesh(me); bm.free(); [me.materials.append(m) for m in mats]
    for o in [root]+list(root.children_recursive): bpy.data.objects.remove(o)
    return me
def pit():
    N1=640; a=np.linspace(-1,1,N1); a=np.sign(a)*(.45*np.abs(a)+.55*np.abs(a)**3)*420; vs=[(x,y,pz(x,y)) for x in a for y in a]; fs=[(i*N1+j,(i+1)*N1+j,(i+1)*N1+j+1,i*N1+j+1) for i in range(N1-1) for j in range(N1-1)]
    me=bpy.data.meshes.new('pit'); me.from_pydata(vs,[],fs); me.polygons.foreach_set('use_smooth',[True]*len(fs)); s=N('pit'); g=s.n('NewGeometry'); P=g.outputs['Position']
    q=s.n('Mapping',Vector=P,Scale=(.045,)*3); b=s.n('Mapping',Vector=P,Scale=(.06,)*3); st=s.n('SeparateXYZ',Vector=g.outputs['Normal']).outputs[2]
    z=s.n('SeparateXYZ',Vector=P).outputs[2]; lay=s.n('CombineXYZ'); s.set(lay.inputs[2],z); band=s.ramp(s.noise(lay,.22,4),.35,.65,(.72,.55,.45,1),(1.25,1.1,.98,1)).outputs[0]
    wall=s.mix(1.,s.img('quarry_wall_Diffuse.jpg',q,box=True).outputs[0],band,'MULTIPLY'); top=s.mix(1.,s.img('dry_ground_rocks_Diffuse.jpg',b,box=True).outputs[0],(1.12,.92,.76,1),'MULTIPLY')
    s.bsdf(Base_Color=s.mix(s.ramp(st,.72,.93).outputs[0],wall,top),Roughness=.95,Normal=s.n('Bump',Strength=.9,Distance=.8,Height=s.noise(P,.35,10,.7))); me.materials.append(s.m); link(bpy.data.objects.new('pit',me)); bm=bmesh.new(); vv=[]
    for r in(400,6000): vv.append([bm.verts.new((r*math.cos(i/80*T),r*math.sin(i/80*T),H*NB-1.2)) for i in range(80)])
    for i in range(80): bm.faces.new((vv[0][i],vv[1][i],vv[1][(i+1)%80],vv[0][(i+1)%80]))
    fin(bm,'plain',s.m,None)
FR=192
def buildp():
    pit(); t=empty('t',None,(0,0,0),UP); truck(t); TM=joined(t,'truckm')
    d=empty('d',None,(0,0,0),UP); hs,Bm,St,Bu,rl=digger(d); Bm.rotation_euler=(0,0,.55); St.rotation_euler=(0,0,-1.75); Bu.rotation_euler=(0,0,.4); rams(rl); DM=joined(d,'digm')
    for m,c,r,me in((YE,(.55,.33,.04,1),.5,0),(YD,(.42,.25,.035,1),.55,0),(GR,(.07,.065,.06,1),.5,.4),(BK,(.03,.03,.03,1),.6,0),(WH,(.5,.49,.45,1),.5,0),(WORN,(.13,.105,.09,1),.45,.6),(RU,(.09,.075,.06,1),.95,0),(GL,(.02,.03,.035,1),.1,0)): flat(m,c,r,me)
    def ob(me,p,h): o=bpy.data.objects.new('mc',me); o.location=p; o.rotation_euler=(PI/2,0,h); return link(o)
    # loading place on the floor of the pit; the excavator stands on a heap
    ob(TM,(0,-8,pz(0,-8)),0); ob(DM,(-15,-8,pz(-15,-8)+3.3),0)
    bm=bmesh.new(); bmesh.ops.create_cone(bm,cap_ends=True,segments=60,radius1=13,radius2=8.2,depth=3.6)
    bmesh.ops.subdivide_edges(bm,edges=bm.edges,cuts=3)
    for v in bm.verts: v.co+=v.co.normalized()*.8*MN.noise(v.co*.35) if v.co.z<1.7 else V()
    fin(bm,'heap',bpy.data.materials['pit'],None,(-16.5,-8,1.6))
    for x,y,s in((-32,16,9),(-16,30,7),(26,24,8)): # heaps of ore
        bm=bmesh.new(); bmesh.ops.create_icosphere(bm,subdivisions=5,radius=1)
        for v in bm.verts: r=math.hypot(v.co.x,v.co.y); v.co=V((v.co.x*s*1.5,v.co.y*s*1.5,max(-.2,(1-r)*s*.95)+.5*MN.fractal(v.co*4,1,2,4)))
        fin(bm,'heap',bpy.data.materials['pit'],None,(x,y,0))
    # trucks on the winding road: step, start (turns), direction, metres per second
    for n,th,dr in((0,.45,1),(1,.12,-1),(1,.36,1),(2,.22,1),(2,.47,-1),(2,.02,1),(3,.31,-1),(3,.10,1),(4,.24,1),(4,.42,-1)):
        o=ob(TM,(0,0,0),0); h0=None
        for f in range(1,FR+2,6):
            L=T*(R0+W*(n+th)); u=th+dr*8.5*(f/24)/L; p=onroad(n,u); q=onroad(n,u+dr*.006); v=q-p; side=V((v.y,-v.x,0)).normalized()*3.6*1; h=math.atan2(v.y,v.x)
            if h0 is not None: h=h0+((h-h0+PI)%T-PI)
            h0=h; o.location=p+side; o.location.z=pz(o.location.x,o.location.y)+.1; o.rotation_euler=(PI/2-0,0,h); o.keyframe_insert('location',frame=f); o.keyframe_insert('rotation_euler',frame=f)
    k=src.index("    w=bpy.data.worlds.new('w')"); e=src.index("    c=bpy.data.cameras.new('cam')"); exec('if 1:\n'+src[k:e],globals())
    c=bpy.data.cameras.new('cam'); cam=bpy.data.objects.new('cam',c); link(cam); S.camera=cam; c.lens=30; c.clip_end=9000; cam.rotation_mode='QUATERNION'
    KP=[(0,(150,-250,205),(0,45,16)),(70,(112,-190,150),(0,30,12)),(130,(58,-98,58),(-3,4,8)),(FR,(22,-41,11),(-5,-7,6))]
    def cr(i,f):
        j=max(i for i in range(len(KP)) if KP[i][0]<=f or i==0); j=min(j,len(KP)-2); a,b=KP[j],KP[j+1]; t=(f-a[0])/(b[0]-a[0]); p0=KP[max(0,j-1)]; p3=KP[min(len(KP)-1,j+2)]
        m1=(V(b[i])-V(p0[i]))/(b[0]-p0[0])*(b[0]-a[0]); m2=(V(p3[i])-V(a[i]))/(p3[0]-a[0])*(b[0]-a[0]); return V(a[i])*(2*t**3-3*t*t+1)+m1*(t**3-2*t*t+t)+V(b[i])*(3*t*t-2*t**3)+m2*(t**3-t*t)
    for f in range(0,FR+1): p,g=cr(1,f),cr(2,f); cam.location=p; cam.rotation_quaternion=(g-p).to_track_quat('-Z','Y'); cam.keyframe_insert('location',frame=f); cam.keyframe_insert('rotation_quaternion',frame=f)
    bpy.ops.wm.save_as_mainfile(filepath=f'{HERE}/pit.blend'); print('saved')
if sys.argv[1]=='build': buildp()
else:
    bpy.ops.wm.open_mainfile(filepath=f'{HERE}/pit.blend'); a,b,st,w,h,sp=map(int,sys.argv[2:8]); S=setup(w,h,sp); S.cycles.max_bounces=2; S.cycles.diffuse_bounces=1
    for f in range(a,b+1,st): S.frame_set(f); S.render.filepath=f'{HERE}/dr/p{f:04d}.png'; bpy.ops.render.render(write_still=True)
