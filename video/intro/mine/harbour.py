"""Scene 3 for the final film: the port of port.py, weathered and detailed. harbour.py build (writes harbour.blend)"""
import sys,os; _a=sys.argv[:]; src0=open('port.py').read()
from PIL import Image,ImageDraw,ImageFont
F='/usr/share/fonts/truetype/liberation/LiberationSans-Bold.ttf'
def rep(a,b,n=1):
    global src0; assert src0.count(a)>=1,a[:60]; src0=src0.replace(a,b)
# ---------- big weathering on top of the painted steel: metres, not centimetres
W_='''
def weather(m,rust=.5,streak=.6,grime=.5,plates=None,water=None,vary=0.,rc=(.13,.045,.018,1)):
    """rain rust in long vertical runs, grime patches, plate seams, fouling at the waterline, a different age for every object"""
    s=N.__new__(N); s.m=m; s.t=m.node_tree; b=[x for x in s.t.nodes if x.type=='BSDF_PRINCIPLED'][0]; k=b.inputs['Base Color'].links[0].from_socket; r=b.inputs['Roughness'].links[0].from_socket
    g=s.n('NewGeometry'); P=g.outputs['Position']; oi=s.n('ObjectInfo').outputs['Random']; sh=s.n('CombineXYZ'); s.set(sh.inputs[0],s.ma('MULTIPLY',oi,190.)); s.set(sh.inputs[1],s.ma('MULTIPLY',oi,70.)); vv=s.n('VectorMath',operation='ADD'); s.set(vv.inputs[0],P); s.set(vv.inputs[1],sh); q=vv.outputs[0]
    if vary:
        h=s.n('HueSaturation',Hue=s.ma('ADD',.5-.03*vary,s.ma('MULTIPLY',oi,.06*vary)),Saturation=s.ma('ADD',1-.45*vary,s.ma('MULTIPLY',s.ma('FRACT',s.ma('MULTIPLY',oi,7.3)),.5*vary)),Value=s.ma('ADD',1-.42*vary,s.ma('MULTIPLY',s.ma('FRACT',s.ma('MULTIPLY',oi,13.7)),.62*vary)),Color=k); k=h.outputs[0]
    k=s.mix(s.ma('MULTIPLY',s.ramp(s.noise(q,.16,9,.68),.42,.72).outputs[0],grime*.55),k,(.075,.066,.056,1))
    if plates:
        xs=s.n('SeparateXYZ',Vector=P); a=s.ma('LESS_THAN',s.ma('PINGPONG',xs.outputs[0],plates[0]/2),.05); c=s.ma('LESS_THAN',s.ma('PINGPONG',xs.outputs[2],plates[1]/2),.045); k=s.mix(s.ma('MULTIPLY',s.ma('MAXIMUM',a,c),.30),k,(.03,.03,.03,1)); buck=s.ma('MULTIPLY',s.ma('SINE',s.ma('MULTIPLY',xs.outputs[0],2.6)),.5)
    mp=s.n('Mapping',Vector=q,Scale=(1.15,1.15,.045)); f1=s.ramp(s.noise(mp,1.,8,.7),.53,.74).outputs[0]; mk=s.ramp(s.noise(q,.11,6,.6),.38,.62).outputs[0]; st=s.ma('MULTIPLY',s.ma('MULTIPLY',f1,mk),streak); k=s.mix(st,k,rc)
    sp=s.ramp(s.noise(q,.75,12,.76),.60,.655).outputs[0]; k=s.mix(s.ma('MULTIPLY',sp,rust),k,s.mix(s.noise(q,5,6,.7),(.17,.060,.022,1),(.055,.026,.016,1)))
    if water is not None:
        z=s.n('SeparateXYZ',Vector=P).outputs[2]; wz=s.ma('ADD',z,s.ma('MULTIPLY',s.noise(q,.35,7,.7),1.6)); fo=s.n('MapRange',Value=wz); [setattr(fo.inputs[i],'default_value',v) for i,v in((1,water+1.5),(2,water+2.9),(3,.85),(4,0.))]; k=s.mix(fo.outputs[0],k,(.035,.045,.026,1))
        sa=s.n('MapRange',Value=wz); [setattr(sa.inputs[i],'default_value',v) for i,v in((1,water+2.6),(2,water+5.2),(3,.38),(4,0.))]; k=s.mix(s.ma('MULTIPLY',sa.outputs[0],s.noise(q,.9,8,.7)),k,(.42,.42,.40,1))
    s.set(b.inputs['Base Color'],k); s.set(b.inputs['Roughness'],s.ma('MINIMUM',s.ma('ADD',r,s.ma('MULTIPLY',s.ma('MAXIMUM',sp,st),.4)),1.))
    if plates:
        o=b.inputs['Normal'].links[0].from_socket; bp=s.n('Bump',Strength=.35,Distance=.05,Height=s.ma('ADD',buck,s.ma('MULTIPLY',s.noise(q,.5,4),1.2))); s.set(bp.inputs['Normal'],o); s.set(b.inputs['Normal'],bp)
    return m
weather(HB,.55,.75,.5,(9.,2.8),WZ); weather(HR,.6,.75,.6,(9.,2.8),WZ); weather(RED,.7,.6,.7,None,WZ); weather(SW,.30,.55,.40); weather(CR,.32,.55,.5); weather(CB,.32,.5,.55); weather(HC,.6,.5,.6); weather(DK,.7,.2,.7)
for m_ in CC: weather(m_,.42,.5,.55,None,None,1.)
def decal(n,txt,w,h,fs,col=(235,235,228),wear=.42):
    """white writing painted on steel, partly worn away; plain numbers, no company"""
    p=f'{HERE}/dec/{n}.png'; os.makedirs(HERE+'/dec',exist_ok=True); im=Image.new('RGBA',(w,h),(*col,0)); d=ImageDraw.Draw(im); y=8
    for t,z in zip(txt,fs): d.text((10,y),t,font=ImageFont.truetype(FONT,z),fill=(*col,255)); y+=int(z*1.12)
    im.save(p); s=N('dec_'+n); t=s.n('TexImage'); t.image=bpy.data.images.load(p,check_existing=True); a=s.ma('MULTIPLY',t.outputs['Alpha'],s.ramp(s.noise(s.n('NewGeometry').outputs['Position'],4.5,9,.75),wear-.08,wear+.05).outputs[0]); s.bsdf(Base_Color=s.mix(.25,t.outputs['Color'],(.30,.27,.23,1)),Roughness=.65,Alpha=a); return s.m
def sticker(p,m,c,ux,uz,w,h):
    bm=bmesh.new(); uv=bm.loops.layers.uv.new(); c,ux,uz=V(c),V(ux),V(uz); q=[(-.5,-.5),(.5,-.5),(.5,.5),(-.5,.5)]; f=bm.faces.new([bm.verts.new(c+ux*(a*w)+uz*(b*h)) for a,b in q])
    for l,(a,b) in zip(f.loops,q): l[uv].uv=(a+.5,b+.5)
    return fin(bm,'dec',m,p,smooth=False)
'''
k=src0.index("def contmesh(m,i):"); src0=src0[:k]+"FONT=%r\nfrom PIL import Image,ImageDraw,ImageFont\n"%F+W_+src0[k:]
# containers: numbers high on the right of both sides and on the doors, joined into the mesh; three numberings per colour
rep("CM=[contmesh(m,i) for i,m in enumerate(CC)]",'''CM=[]; rng_=random.Random(77)
def withnum(me,i,k):
    me=me.copy(); a='%06d'%rng_.randrange(100000,999999); mt=decal('n%d_%d'%(i,k),[a[:3]+' '+a[3:]+'  %d'%rng_.randrange(10),'45G1'],620,250,(104,84),(225,225,218) if i not in(2,7) else (30,34,40)); mt2=decal('d%d_%d'%(i,k),[a[:3]+' '+a[3:],'45G1','MAX GROSS  30 480 KG','TARE           3 900 KG','NET        26 580 KG','CU.CAP.    76.3 CU.M'],520,470,(92,74,40,40,40,40),(225,225,218) if i not in(2,7) else (30,34,40))
    bm=bmesh.new(); bm.from_mesh(me); uv=bm.loops.layers.uv.verify()
    def st(c,ux,uz,w,h,mi):
        c,ux,uz=V(c),V(ux),V(uz); q=[(-.5,-.5),(.5,-.5),(.5,.5),(-.5,.5)]; f=bm.faces.new([bm.verts.new(c+ux*(x*w)+uz*(y*h)) for x,y in q]); f.material_index=mi
        for l,(x,y) in zip(f.loops,q): l[uv].uv=(x+.5,y+.5)
    st((4.75,-1.222,2.05),(1,0,0),(0,0,1),1.75,.72,1); st((-4.75,1.222,2.05),(-1,0,0),(0,0,1),1.75,.72,1); st((6.125,.62,1.75),(0,1,0),(0,0,1),1.05,.95,2); st((-6.09,-.35,2.0),(0,-1,0),(0,0,1),1.3,.55,1)
    bm.to_mesh(me); bm.free(); me.materials.append(mt); me.materials.append(mt2); return me
for i,m in enumerate(CC):
    b0=contmesh(m,i); CM+=[withnum(b0,i,k) for k in range(3)]''')
rep("(random.randrange(len(CM)) if i is None else i)","(random.randrange(len(CM)) if i is None else i*3+random.randrange(3))") if "(random.randrange(len(CM)) if i is None else i)" in src0 else rep("CM[random.randrange(len(CM)) if i is None else i]","CM[random.randrange(len(CM)) if i is None else i*3+random.randrange(3)]")
# ships: rails, portholes, draught marks, anchor, lifeboat, radar, winches
rep("def dupe(root,loc):",'''OR=P_('lifeboat',(.62,.13,.015,1),.4,.25,.2); weather(OR,.1,.35,.4)
def hx_(L,B,D,sheer,t,h):
    z=-4+(D+4+sheer*max(0,(t-.78)/.22)**2)*h; hh=max(0,z)/D; bow=max(0,(t-(.74+.07*hh))/(1-(.74+.07*hh))); w=1-bow**(1.9+.9*hh); st=max(0,(.16-t)/.16); w*=1-(.62*(1-min(1,hh*2.4+.1))+.06)*st**1.6
    return t*L+bow*(hh*L*.035)-(st*hh*L*.012),B/2*max(.004,w),z
def shipdetail(g,L,B,D,sheer,tx,th,num):
    for s in(-1,1):
        pr=None
        for i in range(0,86): # rail along the deck edge
            x,y,z=hx_(L,B,D,sheer,i/85,1.); p=V((x,s*(y-.12),z)); rod(g,SW,p,p+V((0,0,1.05)),.028,5)
            if pr is not None: [rod(g,SW,pr+V((0,0,h)),p+V((0,0,h)),.022,5) for h in(.38,.72,1.05)]
            pr=p
        for i in range(9): x,y,z=hx_(L,B,D,sheer,.105+i*.012,.86); cy(g,GL,x,s*(y+.02),z,.24,.10,'y',18); cy(g,SW,x,s*y,z,.33,.10,'y',18)
        for t in(.10,.52,.875): # draught marks
            for j in range(7): x,y,z=hx_(L,B,D,sheer,t,.34+j*.055); bx(g,WHT,x,s*(y+.035),z,.34,.03,.17,r=.001)
        x,y,z=hx_(L,B,D,sheer,.905,.74); cy(g,BK,x,s*(y+.05),z,.75,.5,'y',20); rod(g,GR,(x,s*(y+.45),z+.2),(x-.1,s*(y+.40),z-1.9),.17,8); rod(g,GR,(x-1.0,s*(y+.45),z-1.5),(x+.9,s*(y+.35),z-1.5),.16,8)
        b=empty('boat',g,(tx-1.5,s*(B*.47),z*0+D-1.15+th*.42)); bm=bmesh.new(); bmesh.ops.create_uvsphere(bm,u_segments=24,v_segments=14,radius=1); bmesh.ops.scale(bm,vec=(3.9,1.35,1.35),verts=bm.verts); fin(bm,'lb',OR,b); bx(b,OR,-1.2,0,1.2,2.,1.4,.8,r=.3); [bx(b,GL,-1.2+q*.6,s*.71,1.25,.35,.04,.3,r=.02) for q in(-1,0,1)]
        [(rod(g,SW,(tx-1.5+q*3,s*B*.40,D-1.15+th*.42-1.8),(tx-1.5+q*3,s*B*.47,D-1.15+th*.42+2.9),.16,8),rod(g,SW,(tx-1.5+q*3,s*B*.47,D-1.15+th*.42+2.9),(tx-1.5+q*3,s*(B*.47+.4),D-1.15+th*.42+1.2),.05,5)) for q in(-1,1)]
    zt=D-1.15+th+3.1; [bx(g,WHT,tx+1,q*3,zt+4.6+q,.25,2.6,.22) for q in(-.6,.7)]; cy(g,WHT,tx-1.5,3.2,zt+1.2,.75,1.3,'z',20); cy(g,WHT,tx-1.5,-3.6,zt+1.,.55,1.0,'z',20); [rod(g,SW,(tx+q,q*2.6,zt),(tx+q,q*2.6,zt+5.5),.035,5) for q in(-2,-1,1,2)]
    for x in(L*.93,L*.90,4.5): z=hx_(L,B,D,sheer,x/L,1.)[2]-1.1; [(cy(g,GR,x,q*3.4,z+.9,.62,2.2,'y',20),cy(g,GR,x,q*3.4-1.1,z+.9,.95,.1,'y',20),cy(g,GR,x,q*3.4+1.1,z+.9,.95,.1,'y',20),bx(g,GR,x,q*3.4+1.7,z+.8,1.2,.9,1.3,r=.06)) for q in(-1,1)]
WHT=P_('mark',(.74,.74,.70,1),.5,.2,.3); weather(WHT,.1,.4,.4)
def dupe(root,loc):''')
rep("rod(g,SW,(157,0,z+3),(157,0,z+16),.3); return g","rod(g,SW,(157,0,z+3),(157,0,z+16),.3); shipdetail(g,L,B,D,5,24,21,1); return g")
rep("        if i<5: xc=x+9.5;","        if i==0: shipdetail(g,L,B,D,4.5,17,15,2)\n        if i<5: xc=x+9.5;")
# crane: walkways, lights, festoon cables, number board, ladders, winch house louvres, sway-free thicker ropes
rep("    t=empty('trolley',g); bx(t,GR",'''    for s in(-1,1):
        bx(g,GR,s*4.55,2,H+1.35,.95,94,.07); [rod(g,YE,(s*5.0,-45+i*2.5,H+1.4),(s*5.0,-45+i*2.5,H+2.5),.032,5) for i in range(38)]; [rod(g,YE,(s*5.0,-45,H+h),(s*5.0,49,H+h),.026,5) for h in(1.95,2.5)]
        [(bx(g,GR,s*3.9,-20+i*13,H+.75,.7,.55,.45,r=.03),bx(g,LT,s*3.9,-20+i*13,H+.51,.55,.42,.03)) for i in range(6)]
        for y in(a,b):
            [bx(g,CR,s*8.2,y,3+q*8,1.62,1.82,.16,r=.02) for q in range(5)]; bx(g,YE,s*8.2,y,2.3,1.75,1.95,.5,r=.02); bx(g,BK,s*8.2,y,2.05,1.77,1.97,.16,r=.02); bx(g,BK,s*8.2,y,2.5,1.77,1.97,.12,r=.02)
        rod(g,GR,(s*9.15,a-.5,2),(s*9.15,a-.5,H),.05,6); rod(g,GR,(s*9.15,a+.1,2),(s*9.15,a+.1,H),.05,6); [rod(g,GR,(s*9.15,a-.5,2+q*.6),(s*9.15,a+.1,2+q*.6),.02,4) for q in range(68)]
    pv=None
    for i in range(61): # festoon cable loops under the boom
        q=V((2.5,-16+i*.55,H+.9-.0-1.5*abs(math.sin(i*PI/6))))
        if pv is not None: rod(g,BK,pv,q,.05,5)
        pv=q
    sticker(g,decal('crane%d'%int(x0),['%02d'%(int(x0)//30+3)],256,256,(210,),(20,45,70),.30),(-9.0,a,14.6-2.1),(0,-1,0),(0,0,1),1.7,1.7)
    [bx(g,BK,0,-33+q*1.1,H+7.6,8.54,.75,1.6,r=.01) for q in range(-4,5,2)]; bx(g,GR,0,-33,H+10.3,9.,13.4,.18); [rod(g,YE,(s*4.4,-39.5,H+11.3),(s*4.4,-26.5,H+11.3),.035,5) for s in(-1,1)]
    t=empty('trolley',g); bx(t,GR''')
rep("(x,y,0),(x,y,1),.035,6)","(x,y,0),(x,y,1),.05,8)")
# the near crane puts a container on a waiting truck; the second brings the next one ashore
rep("crane(28,lambda t:-3+15*e(1.2,8.2,t),lambda t:27+3*e(0,3.5,t)-2.5*e(7.6,10.5,t),4)","crane(28,lambda t:-12.6+13.5*(1-e(-1.5,4.6,t)),lambda t:12.4-1.05*max(0,t-2.6),4)")
rep("drive(0,-71,-12.6,9.5);","waiting(28.6,-12.6); waiting(2.,-12.6,True); waiting(-19.,-12.6,True); drive(0,-120,-17.,8.);")
rep("def water():",'''def waiting(x,y,empty_=True):
    n0=len(COL.objects); g,wh=porttruck(0); [bpy.data.objects.remove(o) for o in list(g.children_recursive) if o.name.startswith('cont')]; g.location=(x,y,0); return g
def water():''')
# land behind the port: hills in the haze, tanks, sheds, more cranes far off
rep("    OFF=V((-85,118,0));",'''    GRN=N('hill'); pp=GRN.n('NewGeometry'); hP=pp.outputs['Position']; nz_=GRN.n('SeparateXYZ',Vector=pp.outputs['Normal']).outputs[2]; hc=GRN.mix(GRN.ramp(GRN.noise(hP,.006,10,.7),.38,.66).outputs[0],(.040,.058,.026,1),(.115,.098,.058,1)); hc=GRN.mix(GRN.ramp(nz_,.72,.90).outputs[0],(.14,.115,.085,1),hc); hc=GRN.mix(GRN.ma('MULTIPLY',GRN.ramp(GRN.noise(hP,.05,6,.7),.5,.6).outputs[0],.5),hc,(.022,.034,.016,1)); GRN.bsdf(Base_Color=hc,Roughness=.97)
    def hills(x0,x1,y0,dy,hh,sd):
        bm=bmesh.new(); nx,ny=260,46; R=[]
        for j in range(ny+1):
            v=j/ny; R.append([])
            for i in range(nx+1):
                X=x0+(x1-x0)*i/nx; Y=y0+dy*v+240*MN.noise(V((X*.0009,sd,2))); q=MN.fractal(V((X*.0011,Y*.0011,sd)),1,2.1,8); en=min(1,min(i,nx-i)/40); R[-1].append(bm.verts.new((X,Y,-5+hh*en*max(0,math.sin(min(1,v*1.15)*PI*.62))**1.2*(.62+.75*q))))
        for j in range(ny):
            for i in range(nx): bm.faces.new((R[j][i],R[j][i+1],R[j+1][i+1],R[j+1][i]))
        fin(bm,'hills',GRN.m,None)
    hills(-2500,9000,3300,2300,330,3.); hills(1500,11000,5600,2600,620,9.)
    TK=P_('tank',(.70,.70,.66,1),.5,.2,.2); weather(TK,.15,.6,.5); SH=P_('shed',(.36,.40,.42,1),.55,.2,.2); weather(SH,.35,.5,.5); R3=random.Random(9)
    for i in range(16): x,y,r,h_=430+R3.random()*620,-60-R3.random()*420,R3.uniform(11,24),R3.uniform(12,20); cy(None,TK,x,y,h_/2,r,h_,'z',64); cy(None,TK,x,y,h_+.9,r,1.8,'z',64,r2=r*.15); [cy(None,TK,x,y,h_*q,r+.12,.25,'z',64) for q in(.33,.66,.99)]
    for i in range(26): x,y=260+R3.random()*900,-190-R3.random()*650; bx(None,SH,x,y,6,R3.uniform(50,110),R3.uniform(26,44),12,r=.2)
    for i in range(120): # the town on the far shore
        x=R3.uniform(300,6500); y=3230+240*MN.noise(V((x*.0009,3.,2)))+R3.uniform(20,190); h_=R3.choice((8,10,12,16,22,34)); bx(None,R3.choice((TK,SH,SW)),x,y,h_/2-2,R3.uniform(16,46),R3.uniform(14,30),h_,r=.1)
    OFF=V((-85,118,0));''')
rep("filepath=f'{HERE}/port.blend'); print('saved'","filepath=f'{HERE}/harbour.blend'); print('saved'")
rep("t=f/24; q=ease(1.6,9.6,t); lo=V((-66+5*min(t,3)/3,-19.5,2.0)); p=lo.lerp(V((-88,-14,76)),q)+V((0,-9*math.sin(PI*q),0)); tg=V((30,-3,11)).lerp(V((95,38,15)),q)","t=f/24; q=ease(2.6,9.2,t); p=V((-21,-35.5,9.)).lerp(V((-31,-37.5,25.)),q); tg=V((30,-6.,13.5)).lerp(V((33,-3.,12.)),q)")
sys.argv=['port.py','build']; exec(compile(src0,'harbour_src','exec'))
