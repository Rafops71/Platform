"""Scenes P (post an offer, laptop, 1-438) and T (the alert on the other member's phone, 1-120). post.py buildP|buildT|renderP/T A B STEP W H SPP"""
import sys,os; MODE=sys.argv[1]
if MODE=='buildP':
    o_=open('office.py').read(); o_=o_[:o_.index("if sys.argv[1]=='build'")].replace("../app4/scr'","../app4/scrD'").replace("/office.blend","/postP.blend").replace("FN=240","FN=438").replace("/winseq'","/winseq2'")
    i=o_.index("    A0=("); j=o_.index("    def at(t,i):"); o_=o_[:i]+"""    P1=[(0.,V((-.30,-.62,.40)),sc(560,420)),(1.6,sc(560,330)+nr*.350+V((-.06,0,.02)),sc(540,330)),(4.2,sc(480,430)+nr*.245+V((-.020,0,.004)),sc(470,430)),(5.9,sc(600,560)+nr*.250,sc(600,550)),(7.6,sc(600,690)+nr*.225+V((.01,0,.004)),sc(590,690)),(8.7,sc(600,650)+nr*.225,sc(590,640)),(10.0,sc(520,340)+nr*.215+V((.012,0,0)),sc(510,340)),(11.5,sc(430,330)+nr*.210,sc(420,320)),(12.6,sc(440,420)+nr*.215,sc(430,420)),(14.2,sc(440,560)+nr*.235,sc(430,560))]
    P2=[(14.0,sc(640,330)+nr*.36+V((.10,0,.05)),sc(620,330)),(15.6,sc(560,310)+nr*.255+V((.030,0,.012)),sc(550,310)),(18.4,sc(500,300)+nr*.185+V((.006,0,0)),sc(500,300))]
"""+o_[j:]
    o_=o_.replace("    def at(t,i):\n","    def at(t,i):\n        pts=P1 if t<14.03 else P2\n"); exec(o_); build4(); sys.exit()
c=open('contact.py').read(); c=c[c.index("exec(o_[:o_.index("):c.index("if MODE=='buildB'")]
if MODE=='buildT':
    o_=open('office.py').read(); c=c.replace("scrB'","scrT'").replace("/0097.png","/0001.png").replace("((1,0.),(108,0.),(113,1.75),(240,1.75))","((1,0.),(17,0.),(21,1.75),(130,1.75))").replace("contactB.blend","postT.blend").replace("range(96,FN+2)","range(0,124)")
    i=c.index("    pts=[(4.,"); j=c.index("    def at(t,i):"); c=c[:i]+"""    pts=[(0.,V((-.20,-.40,.235)),V((.02,.02,.095))),(1.3,V((-.135,-.30,.190)),sc(210,360)),(2.7,sc(195,270)+nr*.150+V((-.016,0,.004)),sc(195,270)),(5.2,sc(195,262)+nr*.118+V((-.002,0,.001)),sc(195,262))]
"""+c[j:]; exec(c); FN=120; buildB(); sys.exit()
src=open('mine.py').read(); exec(src[:src.index("if __name__")]); k=MODE[-1]; bpy.ops.wm.open_mainfile(filepath=f'{HERE}/post{k}.blend'); a,b,st,w,h,sp=map(int,sys.argv[2:8]); S=setup(w,h,sp); S.cycles.max_bounces=4 if k=='P' else 7; S.cycles.transmission_bounces=6; S.view_settings.look='AgX - Base Contrast'; S.view_settings.exposure=.2; D='po' if k=='P' else 'pt'
for f in range(a,b+1,st):
    p=f'{HERE}/{D}/{f:04d}.png'
    if os.path.exists(p): continue
    S.frame_set(f); S.render.filepath=p; bpy.ops.render.render(write_still=True)
