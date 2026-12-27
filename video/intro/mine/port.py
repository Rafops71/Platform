"""Scene 3, the port (10 s, one shot). port.py build | render A B STEP W H SPP"""
import sys,os; src=open('mine.py').read(); exec(src[:src.index("if __name__")]); T2=2*PI; FN=240; WZ=-3.6
random.seed(4)
def key(o,f,**k):
    for a,v in k.items(): setattr(o,a,v); o.keyframe_insert(a,frame=f)
def linear(o):
    for l in o.animation_data.action.layers:
        for st in l.strips:
            for cb in st.channelbags:
                for fc in cb.fcurves:
                    for kp in fc.keyframe_points: kp.interpolation='LINEAR'
def P_(n,c,r=.5,d=.35,ch=.35): return paint(n,c,r,d,ch)
CR=P_('crane',(.62,.63,.62,1)); CB=P_('craneblue',(.05,.17,.27,1)); HB=P_('hullA',(.018,.045,.085,1),.45,.12,.15); HR=P_('hullB',(.16,.032,.022,1),.5,.15,.2); RED=P_('boot',(.22,.035,.025,1),.6,.1,.3); SW=P_('superw',(.72,.72,.69,1),.45,.18,.15); DK=P_('deck',(.17,.075,.05,1),.7,.3,.5); DG=P_('deckg',(.10,.16,.13,1),.7,.3,.4); HC=P_('hatch',(.38,.40,.39,1),.6,.25,.4)
CC=[P_('c%d'%i,c,.5,.18,.5) for i,c in enumerate([(.30,.045,.030,1),(.035,.10,.22,1),(.40,.42,.42,1),(.05,.19,.14,1),(.48,.20,.045,1),(.12,.13,.14,1),(.24,.09,.05,1),(.55,.53,.47,1)])]
def contmesh(m,i):
    bm=bmesh.new(); L,Wd,Hh=12.19,2.44,2.59; n=44
    def wall(p0,ux,uz,nrm,ln,ht,k):
        a=[]
        for j in range(k*4+1):
            q=j/4; fr=q%1; s=(j//4+[0,.36,.5,.86][j%4])/k if j<k*4 else 1; dpt=[0,0,1,1][j%4] if 0<j<k*4 else 0
            a.append([bm.verts.new(p0+ux*(ln*s)+uz*(ht*z)-nrm*(.036*dpt)) for z in(0,1)])
        for u,v in zip(a,a[1:]): bm.faces.new((u[0],v[0],v[1],u[1]))
    X,Y,Z=V((1,0,0)),V((0,1,0)),V((0,0,1)); o=V((-L/2+.1,-Wd/2+.02,.12)); wall(o,X,Z,-Y,L-.2,Hh-.24,n); wall(V((-L/2+.1,Wd/2-.02,.12)),X,Z,Y,L-.2,Hh-.24,n); wall(V((-L/2+.02,-Wd/2+.1,.12)),Y,Z,-X,Wd-.2,Hh-.24,9); wall(V((L/2-.02,-Wd/2+.1,.12)),Y,Z,X,Wd-.2,Hh-.24,3); wall(V((-L/2+.1,-Wd/2+.1,Hh-.03)),X,Y,Z,L-.2,Wd-.2,n)
    def b(x,y,z,a_,b_,c_): vs=bmesh.ops.create_cube(bm,size=1)['verts']; bmesh.ops.transform(bm,matrix=Matrix.Translation((x,y,z))@Matrix.Diagonal((a_,b_,c_,1)),verts=vs)
    for sx in(-1,1):
        for sy in(-1,1): b(sx*(L/2-.08),sy*(Wd/2-.08),Hh/2,.16,.16,Hh)
        for z in(.07,Hh-.07): b(sx*(L/2-.05),0,z,.10,Wd,.14)
    for sy in(-1,1):
        for z in(.08,Hh-.05): b(0,sy*(Wd/2-.05),z,L,.10,.16 if z<1 else .10)
    [b(L/2+.01,y,Hh/2,.05,.05,Hh-.3) for y in(-.75,-.3,.3,.75)]
    me=bpy.data.meshes.new('cont%d'%i); bmesh.ops.recalc_face_normals(bm,faces=bm.faces); bm.to_mesh(me); bm.free(); me.materials.append(m); return me
CM=[contmesh(m,i) for i,m in enumerate(CC)]
def cont(p,x,y,z,rz=0,i=None): o=bpy.data.objects.new('cont',CM[random.randrange(len(CM)) if i is None else i]); o.location=(x,y,z); o.rotation_euler=(0,0,rz); return link(o,p)
def hull(p,L,B,D,sheer,mat):
    """x = 0 stern .. L bow, y centred, z=0 waterline"""
    bm=bmesh.new(); ns,nz=90,16; rows=[]
    for side in(-1,1):
        g=[]
        for i in range(ns+1):
            t=i/ns; col=[]
            for j in range(nz+1):
                h=j/nz; z=-4+(D+4+sheer*max(0,(t-.78)/.22)**2)*h; hh=max(0,z)/D
                bow=max(0,(t-(.74+.07*hh))/(1-(.74+.07*hh))); w=1-bow**(1.9+.9*hh); st=max(0,(.16-t)/.16); w*=1-(.62*(1-min(1,hh*2.4+.1))+.06)*st**1.6
                x=t*L+bow*(hh*L*.035)-(st*hh*L*.012); col.append(bm.verts.new((x,side*B/2*max(0.004,w),z)))
            g.append(col)
        rows.append(g)
        for i in range(ns):
            for j in range(nz): f=bm.faces.new((g[i][j],g[i+1][j],g[i+1][j+1],g[i][j+1])); f.material_index=1 if (g[i][j].co.z+g[i][j+1].co.z)/2<1.0 else 0
    for j in range(nz): f=bm.faces.new((rows[0][0][j],rows[0][0][j+1],rows[1][0][j+1],rows[1][0][j]))
    dk=[]
    for g in rows: dk.append([bm.verts.new(c[-1].co-V((0,0,1.15))) for c in g])
    for i in range(ns): f=bm.faces.new((dk[0][i],dk[0][i+1],dk[1][i+1],dk[1][i])); f.material_index=2
    for k in(0,1):
        for i in range(ns): bm.faces.new((dk[k][i],dk[k][i+1],rows[k][i+1][-1],rows[k][i][-1]))
    bmesh.ops.recalc_face_normals(bm,faces=bm.faces); o=fin(bm,'hull',mat,p); o.data.materials.append(RED); o.data.materials.append(DK); return o
def tower(p,x,B,z,h,fl):
    bx(p,SW,x,0,z+h/2,11,B*.82,h,r=.15)
    for i in range(1,fl):
        zz=z+h*i/fl; bx(p,SW,x,0,zz,13.4,B*.9,.18); [rod(p,SW,(x+s*6.6,-B*.44,zz+1.05),(x+s*6.6,B*.44,zz+1.05),.04,6) for s in(-1,1)]; [rod(p,SW,(x+s*6.6,-B*.44+B*.88*k/14,zz),(x+s*6.6,-B*.44+B*.88*k/14,zz+1.05),.03,5) for s in(-1,1) for k in range(15)]
        [bx(p,GL,x+s*5.52,-B*.36+B*.72*k/9,zz+1.6,.06,.75,.8,r=.05) for s in(-1,1) for k in range(10)]; [bx(p,GL,x-4+k*2,s*B*.411,zz+1.6,.75,.06,.8,r=.05) for s in(-1,1) for k in range(5)]
    bx(p,SW,x+1,0,z+h+1.5,8,B*1.02,3.0,r=.1); bx(p,GL,x+5.03,0,z+h+1.9,.05,B*.98,1.2); [bx(p,GL,x+1.2,s*B*.512,z+h+1.9,6.5,.05,1.2) for s in(-1,1)]; bx(p,SW,x+1,0,z+h+3.1,9,B*1.04,.25)
    rod(p,SW,(x,0,z+h+3),(x,0,z+h+11),.28); [rod(p,SW,(x,-2.4+s,z+h+k),(x,2.4-s,z+h+k),.09) for s,k in((0,7),(.8,9.5))]; bx(p,SW,x+.6,0,z+h+8,.3,3.4,.35)
    bx(p,CB,x-10.5,0,z+h*.55,5,6,h*1.1,r=.5); [cy(p,BK,x-10.5,s*1.2,z+h*1.1+.8,.5,2.2,'z',18) for s in(-1,1)]
def shipA(loc,rows=True):
    g=empty('shipA',None,loc); L,B,D=166,28,13.; hull(g,L,B,D,5,HB); z=D-1.15; tower(g,24,B,z,21,7)
    for b,x in enumerate([9]+[43+i*13.4 for i in range(8)]):
        n=11 if x<130 else 7; bx(g,HC,x,0,z+.9,12.6,n*2.5,1.6)
        top=[4,5,5,4,6,5,5,4,3][b]
        for r in range(n):
            t=max(1,min(6,top+random.choice((0,0,0,0,-1,-1,1))))
            for k in range(t): cont(g,x,(r-(n-1)/2)*2.5,z+1.75+k*2.6)
        [rod(g,GR,(x+6.8,s*(n*1.25+.3),z),(x+6.8,s*(n*1.25+.3),z+8.5),.16,8) for s in(-1,1)]; [rod(g,GR,(x+6.8,-n*1.25-.3,z+q),(x+6.8,n*1.25+.3,z+q),.09,6) for q in(3.2,5.8,8.4)]
    rod(g,SW,(157,0,z+3),(157,0,z+16),.3); return g
def shipB(loc):
    g=empty('shipB',None,loc); L,B,D=170,28,10.; hull(g,L,B,D,4.5,HR); z=D-1.15; tower(g,17,B,z,15,5)
    for i in range(6):
        x=41+i*19; [bx(g,HC,x,s*7.2,z+1.2,14.5,.35,2.4) for s in(-1,1)]; [bx(g,HC,x+s*7.2,0,z+1.2,.35,14.4,2.4) for s in(-1,1)]; op=i in(1,); [bx(g,HC,x,s*(11.0 if op else 3.7),z+2.6,14.9,7.3,.5,r=.1) for s in(-1,1)]
        for q in range(-3,4): op or bx(g,HC,x+q*2.2,0,z+2.9,.18,14.4,.25)
        if op: bx(g,BK,x,0,z+.1,14,14,.1)
        if i<5: xc=x+9.5; cy(g,CR,xc,0,z+5,1.0,10,'z',24); bx(g,CR,xc,0,z+11.2,3,3,3.2,r=.2); rod(g,CR,(xc+1,0,z+11),(xc+15,0,z+15),.45,10); rod(g,BK,(xc,0,z+13),(xc+15,0,z+15.3),.05,5)
    return g
def dupe(root,loc):
    n=empty('dupe',None,loc); mp={root:n}; al=list(root.children_recursive)
    for o in al: c=o.copy(); COL.objects.link(c); mp[o]=c
    for o in al: mp[o].parent=mp[o.parent]
    return n
def crane(x0,ty,hoist,ci,moves=None):
    g=empty('crane',None,(x0,0,0)); H=43.; a,b=-3.2,-27.
    for y in(a,b):
        for s in(-1,1): bx(g,CR,s*8.2,y,H/2+1,1.5,1.7,H-1,r=.15); [cy(g,GR,s*8.2+k,y,.55,.5,.6,'y',18) for k in(-2.4,-1.2,0,1.2,2.4)]; bx(g,CB,s*8.2,y,1.5,6.6,1.3,1.1,r=.1)
        bx(g,CR,0,y,12.5,17,1.4,2.0,r=.15); bx(g,CR,0,y,H,17.5,1.6,2.2,r=.15)
    for s in(-1,1): bx(g,CR,s*8.2,(a+b)/2,12.5,1.2,abs(b-a),1.8,r=.1); rod(g,CR,(s*8.2,a,13),(s*8.2,b,H-1),.5,14); bx(g,CR,s*8.2,(a+b)/2,H,1.2,abs(b-a),1.6,r=.1)
    for s in(-1,1): bx(g,CB,s*3.2,2,H+2.4,1.1,96,2.4,r=.1); [rod(g,CB,(s*3.9,-45+i*4,H+3.7),(s*3.9,-45+i*4,H+4.8),.05,5) for i in range(24)]; rod(g,CB,(s*3.9,-45,H+4.8),(s*3.9,49,H+4.8),.05,6)
    [bx(g,CB,0,-45+i*9.3,H+2.4,6.4,.5,1.2) for i in range(11)]
    for s in(-1,1): rod(g,CR,(s*8,a,H),(s*2.2,a-3,H+24),.55,14); rod(g,CR,(s*8,b,H),(s*2.2,a-3,H+24),.35,12); rod(g,CB,(s*2.2,a-3,H+24),(s*3.2,30,H+3.6),.16,8); rod(g,CB,(s*2.2,a-3,H+24),(s*3.2,47,H+3.6),.16,8); rod(g,CB,(s*2.2,a-3,H+24),(s*3.2,-43,H+3.6),.16,8)
    bx(g,CR,0,a-3,H+24,5.4,1.4,1.4); bx(g,SW,0,-33,H+7.2,8.5,13,5.8,r=.2)
    # stairs up one leg
    for i in range(12): z=1+i*3.4; q=1 if i%2 else -1; rod(g,GR,(9.6,b-1.8*q,z),(9.6,b+1.8*q,z+3.4),.09,6); rod(g,GR,(10.4,b-1.8*q,z),(10.4,b+1.8*q,z+3.4),.09,6); bx(g,GR,10,b+1.8*q,z+3.4,1.4,1.2,.08)
    t=empty('trolley',g); bx(t,GR,0,0,H+1.0,7,5.5,1.0,r=.1); bx(t,SW,2.4,3.6,H-1.6,2.2,2.4,2.6,r=.1); bx(t,GL,2.4,4.85,H-1.8,2,.06,1.7)
    sp=empty('spreader',t); bx(sp,YE,0,0,0,12.0,.8,.5,r=.05); [bx(sp,YE,s*5.95,0,-.1,.35,2.4,.4,r=.04) for s in(-1,1)]; bx(sp,YD,0,0,.75,3.2,2.0,.9,r=.08); c=cont(sp,0,0,-2.95,0,ci)
    rp=[rod(t,BK,(x,y,0),(x,y,1),.035,6) for x in(-1.4,1.4) for y in(-.9,.9)]
    for f in range(0,FN+2,2):
        y,z=ty(f/24),hoist(f/24); key(t,f,location=(0,y,0)); key(sp,f,location=(.05*math.sin(f*.05),.22*math.sin(f*.045),z),rotation_euler=(.006*math.sin(f*.045),0,.012*math.sin(f*.03)))
        for r in rp: r.location.z=(H+.6+z+1.1)/2; r.rotation_mode='XYZ'; key(r,f,scale=(1,1,H+.6-z-1.1),location=(r.location.x,r.location.y,(H+.6+z+1.1)/2))
    return g
def porttruck(ci):
    """yard tractor with a loaded trailer, front = +x"""
    g=empty('ptruck'); wh=[]
    def w(x,y,s): 
        q=empty('w',g,(x,y,.52),(PI/2,0,0)); q.scale=(.27,.27,.27); wheel(q,0,0,0,1.93,1.1,s); wh.append(q)
    [w(x,s*1.02,-s) for x in(7.6,4.2) for s in(-1,1)]; [w(x,s*1.02,-s) for x in(-6.0,-4.7,-3.4) for s in(-1,1)]
    [bx(g,GR,5.6,s*.45,.95,6.2,.16,.35) for s in(-1,1)]; bx(g,SW,7.7,0,1.35,2.5,2.4,.5,r=.12); bx(g,SW,7.45,.0,2.35,1.9,2.35,1.7,r=.2); bx(g,GL,8.42,0,2.5,.05,2.05,1.0); [bx(g,GL,7.5,s*1.185,2.5,1.4,.04,.95) for s in(-1,1)]; bx(g,BK,8.98,0,.85,.12,2.45,.5,r=.06); [cy(g,LT,9.0,s*.95,1.25,.13,.06,'x',16) for s in(-1,1)]; cy(g,LT,7.4,0,3.3,.09,.18,'z',10); rod(g,GR,(6.2,1.0,1.1),(6.2,1.0,3.5),.08); [ (rod(g,BK,(8.5,s*1.2,2.9),(8.75,s*1.5,2.9),.025),bx(g,BK,8.75,s*1.55,2.6,.1,.22,.6)) for s in(-1,1)]
    [bx(g,CB,-.4,s*.5,1.18,13.2,.18,.4) for s in(-1,1)]; [bx(g,CB,x,0,1.28,.2,2.44,.2) for x in(-6.7,-3,0,3,5.6)]; cont(g,-.6,0,1.42,0,ci); bx(g,BK,-7.05,0,.8,.08,2.3,.18); return g,wh
def drive(ci,x0,y,v):
    g,wh=porttruck(ci); d=1 if v>0 else -1
    for f in(0,FN+2): key(g,f,location=(x0+v*f/24,y,0),rotation_euler=(0,0,0 if d>0 else PI)); [key(q,f,rotation_euler=(PI/2,abs(v)*f/24/.52,0)) for q in wh]
    linear(g); [linear(q) for q in wh]
def water():
    s=N('water'); P=s.n('NewGeometry').outputs['Position']; h=None; vals=[]
    for sc,amp,sp in((.045,1.1,.25),(.16,.42,.55),(.55,.15,1.0),(1.9,.045,1.8)):
        m=s.n('Mapping',Vector=P,Scale=(sc*.6,sc,sc),Rotation=(0,0,.5+sc)); x=s.t.nodes.new('ShaderNodeTexNoise'); x.noise_dimensions='4D'; x.inputs['Scale'].default_value=1; x.inputs['Detail'].default_value=3; s.set(x.inputs['Vector'],m)
        w=x.inputs['W']; w.default_value=0; w.keyframe_insert('default_value',frame=0); w.default_value=sp*FN/24; w.keyframe_insert('default_value',frame=FN); q=s.ma('MULTIPLY',x,amp); h=q if h is None else s.ma('ADD',h,q)
    for l in s.t.animation_data.action.layers:
        for st in l.strips:
            for cb in st.channelbags:
                for fc in cb.fcurves:
                    for kp in fc.keyframe_points: kp.interpolation='LINEAR'
    big=s.ramp(s.noise(P,.004,4),.35,.7).outputs[0]; s.bsdf(Base_Color=s.mix(big,(.010,.048,.055,1),(.020,.075,.080,1)),Roughness=.09,IOR=1.333,Normal=s.n('Bump',Strength=.75,Distance=1.0,Height=h)); bm=bmesh.new(); vs=[bm.verts.new(c) for c in((-9000,.6,WZ),(12000,.6,WZ),(12000,15000,WZ),(-9000,15000,WZ))]; bm.faces.new(vs); fin(bm,'water',s.m,None)
def concrete():
    s=N('conc'); P=s.n('NewGeometry').outputs['Position']; a=s.ramp(s.noise(P,.07,8,.65),.3,.7,(.20,.195,.185,1),(.33,.32,.30,1)).outputs[0]; st=s.ramp(s.noise(P,.35,10,.72),.52,.66).outputs[0]; k=s.mix(s.ma('MULTIPLY',st,.5),a,(.085,.08,.075,1)); mp=s.n('Mapping',Vector=P,Scale=(.06,1.6,1)); ty=s.ramp(s.noise(mp,.6,6),.56,.72).outputs[0]; k=s.mix(s.ma('MULTIPLY',ty,.45),k,(.05,.048,.045,1))
    xs=s.n('SeparateXYZ',Vector=P); 
    def joint(o,per): return s.ma('LESS_THAN',s.ma('PINGPONG',o,per/2),.035)
    k=s.mix(s.ma('MULTIPLY',s.ma('MAXIMUM',joint(xs.outputs[0],7.),joint(xs.outputs[1],7.)),.75),k,(.05,.048,.045,1)); s.bsdf(Base_Color=k,Roughness=s.ma('SUBTRACT',.88,s.ma('MULTIPLY',st,.35)),Normal=s.n('Bump',Strength=.3,Distance=.02,Height=s.noise(P,9,8,.7))); return s.m
def gull(i):
    m=SW; g=empty('gull'); bm=bmesh.new(); bmesh.ops.create_uvsphere(bm,u_segments=14,v_segments=10,radius=1); bmesh.ops.scale(bm,vec=(.30,.085,.08),verts=bm.verts); fin(bm,'body',m,g); W_=[]
    bx(g,YD,.33,0,-.01,.09,.03,.03); bx(g,m,-.30,0,.0,.2,.12,.015)
    for s in(-1,1):
        w=empty('wing',g,(.03,s*.05,.03)); tip=empty('tip',w,(0,s*.38,0))
        for p,L,a,b,mt in((w,.38,.21,.17,m),(tip,.42,.17,.03,HC)):
            bm=bmesh.new(); v=[bm.verts.new(c) for c in((a/2,0,0),(-a/2,0,0),(-a/2-.05*(p is tip)*2,s*L,0),(b-a/2-.05*(p is tip)*2,s*L,0))]; bm.faces.new(v); fin(bm,'wg',mt,p,smooth=False)
        W_.append((w,tip,s))
    ph=random.uniform(0,6); r=random.uniform(10,24); c=V((random.uniform(-45,5),random.uniform(-26,14),random.uniform(12,42))); w0=random.choice((-1,1))*random.uniform(.30,.5); a0=random.uniform(0,6)
    for f in range(0,FN+2,2):
        t=f/24; a=a0+w0*t; key(g,f,location=c+V((r*math.cos(a)+3*t,r*.7*math.sin(a),1.6*math.sin(t*.7+ph))),rotation_euler=(-.35*(1 if w0>0 else -1),0,a+(PI/2 if w0>0 else -PI/2))); am=.5*(.35+.65*(math.sin(t*.9+ph)>-.2)); u=t*13+ph
        for w,tp,s in W_: key(w,f,rotation_euler=(s*(.12+am*math.sin(u)),0,0)); key(tp,f,rotation_euler=(s*(-.15+am*.8*math.sin(u-.9)),0,0))
def wake(p):
    s=N('wake'); g=s.n('TexCoord').outputs['Object']; n=s.ramp(s.noise(g,.16,8,.75),.46,.62).outputs[0]; a=s.n('BsdfPrincipled',Base_Color=(.75,.80,.80,1),Roughness=.7); t=s.n('BsdfTransparent'); x=s.n('MixShader'); s.set(x.inputs[0],s.ma('MULTIPLY',n,.7)); s.set(x.inputs[1],t); s.set(x.inputs[2],a); s.t.links.new(x.outputs[0],s.out.inputs[0])
    bm=bmesh.new(); pts=[(168,0),(150,-15),(0,-17),(-230,-9),(-230,9),(0,17),(150,15)]; bm.faces.new([bm.verts.new((x,y,.12)) for x,y in pts]); fin(bm,'wake',s.m,p,smooth=False)
def build3():
    water(); cm=concrete(); bm=bmesh.new(); vs=[bm.verts.new(c) for c in((-3000,-12000,0),(12000,-12000,0),(12000,.6,0),(-3000,.6,0))]; bm.faces.new(vs); fin(bm,'quay',cm,None); bx(None,cm,4000,.3,-.1,12000,.6,.7,r=.1); bx(None,cm,4000,.35,-6,12000,.5,12,r=.01)
    for i in range(46): x=-120+i*10; cy(None,BK,x,.95,-1.6,.75,2.6,'z',18); cy(None,WORN,x+5,-.75,.32,.26,.65,'z',18); cy(None,WORN,x+5,-.75,.62,.42,.16,'z',18)
    for y in(-3.2,-27.): bx(None,WORN,150,y,.01,1000,.12,.05,r=.005); bx(None,BK,150,y,-.003,1000,.6,.02,r=.005)
    ln=P_('line',(.62,.42,.04,1),.6,.5,1.5); wl=P_('linew',(.62,.62,.60,1),.6,.5,1.5); [bx(None,ln,150,y,.002,1000,.18,.012,r=.001) for y in(-1.6,-5.2,-25.)]; [bx(None,wl,-150+i*9,y,.002,3.6,.15,.012,r=.001) for i in range(60) for y in(-10.2,-14.8)]
    A=shipA((-40,15.8,WZ)); B=shipB((148,15.8,WZ))
    for S_,(x0,x1_) in((A,(-40,122)),):
        zz=9.0 if S_ is A else 6
        for x,dx in((x0+3,-20),(x0+5,14),(x1_-6,22),(x1_-10,-16)): y0=5.; b=V((round((x+dx-125)/10)*10+125,-.75,.55)); a=V((x,7. if x>x0+50 else 4.6,zz)); hose(None,WH,[tuple(a),tuple(a.lerp(b,.5)-V((0,0,1.3))),tuple(b)],.06)
    for dx in(0,):
        D=dupe(A,(0,0,0)); wake(D)
        for f in(0,FN+2): key(D,f,location=(493+4.5*f/24,175,WZ))
        linear(D)
    e=lambda a,b,x:ease(a,b,x)
    crane(28,lambda t:-3+15*e(1.2,8.2,t),lambda t:27+3*e(0,3.5,t)-2.5*e(7.6,10.5,t),4); crane(68,lambda t:14-15*e(.5,8,t),lambda t:28.5+3.5*e(0,4,t),1); crane(104,lambda t:8+14*e(2,9,t),lambda t:33-4.5*e(5,10,t),3)
    drive(0,-71,-12.6,9.5); drive(2,150,-17.,-7.); drive(1,-145,-12.4,8.5); drive(3,60,-12.4,7.); drive(5,235,-17.,-7.5)
    # yard
    for bk,(x0,nx) in enumerate(((-150,5),(-75,5),(0,5),(75,5),(150,4))):
        for yb in(-52,-84,-116,-148):
            for i in range(nx):
                for r in range(6):
                    for k in range(random.choice((1,2,3,3,4,4))): cont(None,x0+i*13,yb-r*2.75,k*2.6)
    for x in(-85,-10,65,140): # light masts
        rod(None,CR,(x,-40,0),(x,-40,32),.3,12); bx(None,GR,x,-40,32,3.4,.8,.5); [bx(None,LT,x-1.3+k*.65,-39.55,31.9,.45,.05,.35) for k in range(5)]
    # ship loader: belt from a stock heap to the open hatch of the bulk carrier
    hx=148+60; g=empty('loader'); bl=P_('ly',(.50,.29,.03,1),.5,.4,.6); a,b=V((hx+120,-7,4)),V((hx,-7,23)); c=V((hx,16,22.5))
    for p,q in((a,b),(b,c)):
        d=(q-p); n=14; sd=V((d.y,-d.x,0)).normalized()
        for s in(-1.5,1.5):
            for u in(0,2.6): rod(g,bl,p+sd*s+V((0,0,u)),q+sd*s+V((0,0,u)),.17,8)
            for i in range(n): rod(g,bl,p+d*(i/n)+sd*s,p+d*((i+1)/n)+sd*s+V((0,0,2.6)),.09,6)
        rod(g,RU,p+V((0,0,.6)),q+V((0,0,.6)),.7,8)
    for y in(-2.5,-12):
        for s in(-1,1): rod(g,bl,(hx+s*7,y,0),(hx+s*2.5,-7,22),.5,12)
    [rod(g,bl,(hx+30*i,-7+s*3,0),(hx+30*i,-7+s*1.2,4+19*(1-i/4)),.3,10) for i in(1,2,3) for s in(-1,1)]
    rod(g,bl,(hx,-7,22),(hx,-7,40),.5,12); [rod(g,bl,(hx,-7,40),(hx+s*1.5,14,25),.12,6) for s in(-1,1)]; bx(g,SW,hx+3.6,-6,21.5,3,3.6,3,r=.1); cy(g,bl,hx,16.4,20.4,1.1,4.6,'z',20,r2=1.4)
    k=P_('bulk',(.09,.075,.065,1),.95,.6,.3); bs=[]
    for i in range(3):
        bm=bmesh.new(); bmesh.ops.create_icosphere(bm,subdivisions=2,radius=1); [setattr(v,'co',v.co*(1+.35*MN.noise(v.co*1.7+V((i*5,0,0))))) for v in bm.verts]; o=fin(bm,'lump',k,None,(0,0,-90)); bs.append(o.data)
    for i in range(520):
        o=bpy.data.objects.new('grain',random.choice(bs)); link(o); s=random.uniform(.10,.34); o.scale=(s,)*3; T=1.55; ph=random.random()*T; dx,dy=random.gauss(0,.42),random.gauss(0,.42); f=0
        for f in range(0,FN+2,3):
            t=(f/24+ph)%T; z=18.2-1.2*t-4.9*t*t; o.location=(hx+dx*(1+t*.4),16.4+dy*(1+t*.4),max(z,5.2))
            o.keyframe_insert('location',frame=f)
            if (f/24+ph)%T<.126 and f: o.hide_render=False
        fcs=[fc for l in o.animation_data.action.layers for st in l.strips for cb in st.channelbags for fc in cb.fcurves]
        for fc in fcs:
            kp=fc.keyframe_points
            for j in range(len(kp)): kp[j].interpolation='CONSTANT' if j+1<len(kp) and fc.array_index==2 and kp[j+1].co[1]>kp[j].co[1] else 'LINEAR'
    def cone(x,y,r,h_,m):
        bm=bmesh.new(); n=70; bmesh.ops.create_grid(bm,x_segments=n,y_segments=n,size=r)
        for v in bm.verts: q=min(1,math.hypot(v.co.x,v.co.y)/r); v.co.z=h_*(1-q)+.35*MN.fractal(v.co*.5,1,2,4)*(q<1)-.3*(q>=1)
        fin(bm,'cone',m,None,(x,y,-.05))
    cone(hx,-84,20,12.5,k); cone(hx+46,-88,19,12,P_('bulk2',(.30,.27,.22,1),.95,.5,.3)); cone(hx+90,-84,20,12.5,P_('bulk3',(.20,.085,.05,1),.95,.5,.3)); cone(208,15.8,6.9,2.2,k)
    [setattr(o,'location',(208,15.8,WZ+9.4)) for o in COL.objects if o.name.startswith('cone') and abs(o.location.y-15.8)<.1]
    OFF=V((-85,118,0)); mv=empty('berth',None,OFF)
    for o in [o for o in COL.objects if o.parent is None and (o.name.startswith(('shipB','loader','grain')) or (o.name.startswith('cone') and abs(o.location.y-15.8)<.1))]: o.parent=mv
    bx(mv,cm,235,-7.2,-.8,190,14.5,1.6,r=.1); bx(mv,cm,322,-62,-.8,9,125,1.6,r=.1); [cy(mv,cm,146+i*12,y,-4,.6,7,'z',14) for i in range(16) for y in(-1.5,-13)]; [cy(mv,cm,322+q*3,-20-i*12,-4,.6,7,'z',14) for i in range(8) for q in(-1,1)]; [cy(mv,BK,148+i*12,.4,-1.7,.6,2.2,'z',14) for i in range(15)]
    for i in range(16): gull(i)
    hz=N('seahaze'); vv=hz.n('VolumeScatter',Color=(.86,.93,1,1),Density=.00006,Anisotropy=.3); hz.t.links.new(vv.outputs[0],hz.out.inputs[1]); bm=bmesh.new(); bmesh.ops.create_cube(bm,size=1); bmesh.ops.scale(bm,vec=(16000,16000,260),verts=bm.verts); fin(bm,'haze',hz.m,None,(3000,2000,120),smooth=False)
    k_=src.index("    w=bpy.data.worlds.new('w')"); e_=src.index("    c=bpy.data.cameras.new('cam')"); exec('if 1:\n'+src[k_:e_].replace('V((-.55,.42,-.52))','V((.42,.60,-.56))').replace('l.energy=6.0','l.energy=5.2'),globals())
    c=bpy.data.cameras.new('cam'); cam=bpy.data.objects.new('cam',c); link(cam); S.camera=cam; c.lens=26; c.clip_end=14000; c.clip_start=.2; cam.rotation_mode='QUATERNION'
    for f in range(0,FN+2):
        t=f/24; q=ease(1.6,9.6,t); lo=V((-66+5*min(t,3)/3,-19.5,2.0)); p=lo.lerp(V((-88,-14,76)),q)+V((0,-9*math.sin(PI*q),0)); tg=V((30,-3,11)).lerp(V((95,38,15)),q)
        nz=lambda s,a: a*(MN.noise(V((f*.03,s,0)))+.35*MN.noise(V((f*.12,s+5,0)))); p+=V((nz(1,.08),nz(2,.08),nz(3,.06))); tg+=V((nz(7,.3),nz(8,.3),nz(9,.25))); key(cam,f,location=p,rotation_quaternion=(tg-p).to_track_quat('-Z','Y'))
    S.frame_end=FN; print('objects',len(COL.objects),flush=True); bpy.ops.wm.save_as_mainfile(filepath=f'{HERE}/port.blend'); print('saved',flush=True)
if sys.argv[1]=='build': build3()
else:
    bpy.ops.wm.open_mainfile(filepath=f'{HERE}/port.blend'); a,b,st,w,h,sp=map(int,sys.argv[2:8]); S=setup(w,h,sp); S.cycles.max_bounces=3; S.cycles.diffuse_bounces=2; S.view_settings.exposure=.05
    for f in range(a,b+1,st):
        if os.path.exists(f'{HERE}/pr/{f:04d}.png'): continue
        S.frame_set(f); S.render.filepath=f'{HERE}/pr/{f:04d}.png'; bpy.ops.render.render(write_still=True)
