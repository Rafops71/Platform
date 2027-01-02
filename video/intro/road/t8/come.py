"""Train comes from 1 o'clock towards the camera and passes on the right. Still camera. Every part of the train slides along true perspective rays."""
import cv2,numpy as np,sys,os
rm=lambda im,x,y,i=cv2.INTER_LINEAR:cv2.remap(im,x.astype(np.float32),y.astype(np.float32),i,borderMode=cv2.BORDER_CONSTANT)
OW,OH=1920,1080; K=1.5; VX,VY=1100/1.5,491.5/1.5; F=1.
# ---------- landscape
B=cv2.resize(cv2.imread('t8/plate.png').astype(np.float32),(OW,OH),interpolation=cv2.INTER_AREA)
# ---------- pictures of the train
def tex(hi,f,box):
    if os.path.exists(hi): t=cv2.imread(hi)
    else: t=cv2.resize(cv2.imread(f)[box[1]:box[3],box[0]:box[2]],None,fx=2,fy=2,interpolation=cv2.INTER_CUBIC)
    return t.astype(np.float32),t.shape[1]/(box[2]-box[0]),t.shape[0]/(box[3]-box[1])
def clean(t,x0,y0,x1,y1):
    m=np.zeros(t.shape[:2],np.uint8); m[y0:y1,x0:x1]=255; return cv2.inpaint(np.clip(t,0,255).astype(np.uint8),m,4,cv2.INPAINT_TELEA).astype(np.float32)
def mips(t,n=5):
    o=[t]
    for _ in range(n-1): o.append(cv2.resize(o[-1],None,fx=.5,fy=.5,interpolation=cv2.INTER_AREA))
    return o
# wagon: flatten the side to a strip
PX,PY=365.,372.; WB=(530,185,746,483); wt,wsx,wsy=tex('t5/hi_pass1.png','t5/pass1.png',WB); Q0,Q1=1/(737.-PX),1/(545.5-PX)
NX,NW=1400,1000; W0,W1=-.530,.285; u=np.linspace(Q0,Q1,NX); w=np.linspace(W0,W1,NW)[:,None]; off=1/u[None]; sx=np.repeat(PX+off,NW,0); sy=PY+w*off
U=rm(wt,(sx-WB[0])*wsx,(sy-WB[1])*wsy,cv2.INTER_CUBIC); U=np.clip(U,0,255); U[95:330,150:184]=U[95:330,184:218]; lum=U@np.float32([.114,.587,.299]); W=np.repeat(w,NX,1)
sky=(lum>150)&(W<-.35)&(U[...,0]>U[...,2]-22); a=np.ones((NW,NX),np.float32); n=cv2.connectedComponentsWithStats(sky.astype(np.uint8))
for k in range(1,n[0]):
    if n[2][k,1]<3: a[n[1]==k]=0
a=cv2.erode(a,np.ones((3,3))); a*=np.clip((.266-W)/.004,0,1); a*=np.clip((sy-(197.5+.06*np.clip(725-sx,0,99)*0))*(sx>712.5)+(sx<=712.5)*9,0,1)*(sy>186)
if 'dbg' in sys.argv: cv2.imwrite('t7/unit.png',U*a[...,None]+(1-a[...,None])*np.float32([255,0,255]))
xe=(1/(713.5-PX)-Q0)/(Q1-Q0)*NX
a[:,:120]=np.where(np.arange(NW)[:,None]<400,1,a[:,:120]); U[:400,:96]=U[:400,:96]*0+np.float32([34,36,40])*(.7+.6*np.linspace(0,1,96)[None,:,None])
def unit(rgb=None,g=.80):
    c=U.copy()
    if rgb:
        m=((W<.052)&(np.arange(NX)[None]>xe)).astype(np.float32); m=cv2.GaussianBlur(m,(0,0),1.5)[...,None]; t=np.float32(rgb)*(lum/118.)[...,None]; hi=np.clip((lum-165)/70,0,1)[...,None]*.5; t=t*(1-hi)+np.float32([190,205,212])*hi; c=c*(1-m)+t*m
        e=((W<.052)&(np.arange(NX)[None]<=xe)).astype(np.float32)[...,None]; c=c*(1-e)+e*(c*.55+np.float32(rgb)*(lum/118.)[...,None]*.5)
    return np.dstack([np.clip(c*g,0,245)*a[...,None],a]).astype(np.float32)
PH={k:cv2.imread(f't7/{k}1.png').astype(np.float32)[5:381,3:1277] for k in('red','blue','green','grey','rust')}
for k in PH:
    lo=cv2.GaussianBlur(PH[k],(0,0),22,borderType=cv2.BORDER_REPLICATE); m=(PH[k].min(2)<225)[...,None]; PH[k]=np.where(m,np.clip(lo+(PH[k]-lo)*1.55,0,224),PH[k])
PH['red']=np.where(PH['red'].min(2,keepdims=True)>=225,PH['red'],PH['red']*np.float32([.74,.74,.90])); PH['rust']=np.where(PH['rust'].min(2,keepdims=True)>=225,PH['rust'],PH['rust']*np.float32([.82,.86,.92]))
RP=cv2.imread('t7/roof1.png').astype(np.float32); RP=RP[6:246,4:1276]; NR=260; rng=np.random.default_rng(4)
col=dict(red=(50,50,142),blue=(118,78,46),green=(84,112,58),grey=(158,150,146),rust=(72,92,176))
def low(h,w,sx,sy): z=cv2.GaussianBlur(rng.normal(0,1,(h,w)).astype(np.float32),(0,0),sigmaX=sx,sigmaY=sy); return z/z.std()
def wheels(c,al):
    # plain steel wheels, 0.84 m, two bogies of two axles; 100 px per metre along, 249 px per metre up; they stand on the rail (row 976)
    Y_,X_=np.mgrid[0:NW,0:NX].astype(np.float32)
    for b in(250,1150):
        fr=np.clip((115-np.abs(X_-b))/3,0,1)*np.clip((24-np.abs(Y_-868))/3,0,1)
        for cx in(b-90,b+90):
            r=np.hypot((X_-cx)/100,(Y_-(976-105))/249)/.42; d=np.clip((1-r)/.03,0,1)[...,None]
            sh=np.where(r>.93,128.,np.where(r>.80,66.,np.where(r>.35,84.,58.)))*(1.12-.35*(Y_-770)/206); k=sh[...,None]*np.float32([.84,.93,1.]); c=c*(1-d)+k*d; al=np.maximum(al,d[...,0])
        f=fr[...,None]; c=c*(1-f)+np.float32([50,56,62])*f; al=np.maximum(al,fr)
        for cx in(b-90,b+90):
            bx=(np.clip((15-np.abs(X_-cx))/2,0,1)*np.clip((40-np.abs(Y_-871))/3,0,1))[...,None]; c=c*(1-bx)+np.float32([74,84,94])*bx
    return c,al
def unit(k,flip,g):
    c=U.copy(); fr=(np.arange(NW)>735)[:,None,None]; gy=c.mean(2,keepdims=True); c=np.where(fr,(c*.45+gy*np.float32([.50,.55,.58])*.95)*.55,c)        # wagon: darker, dirtier steel
    c[:735,:92]=np.float32([30,32,35])*(.7+.6*np.linspace(0,1,92)[None,:,None]); c[:735,1388:]=np.float32([30,32,35])
    t=PH[k][:,::-1] if flip else PH[k]; t=cv2.resize(t,(1296,693),interpolation=cv2.INTER_CUBIC); wh=(t.min(2)>225)[...,None]; t=np.where(wh,np.float32([40,42,46]),t)
    d=1+.05*low(693,1296,60,40)[...,None]+.035*low(693,1296,2.5,70)[...,None]; t=t*d*np.linspace(1.03,.86,693)[:,None,None]
    c[44:737,92:1388]=t; al=a.copy(); al[:737]=1; c,al=wheels(c,al); c=c*g; return np.dstack([np.clip(c,0,235)*al[...,None],al]).astype(np.float32)
def roof(k,flip,g):
    t=RP[:,::-1] if flip else RP; t=cv2.resize(t,(1296,NR),interpolation=cv2.INTER_CUBIC); lu=t.mean(2,keepdims=True)/175.; rustm=np.clip((t[...,2:]-t[...,:1]-25)/50,0,1); w=.45 if k!='grey' else .2
    c=(np.float32(col[k])*w*1.15+np.float32([172,176,180])*(1-w))*lu; c=c*(1-rustm)+t*rustm*.9; c=c*(1+.07*low(NR,1296,40,20)[...,None]); o=np.tile(np.float32([30,32,35]),(NR,NX,1)); o[:,92:1388]=c*g*.95
    return np.dstack([np.clip(o,0,235),np.ones((NR,NX))]).astype(np.float32)
KEYS=[(k,f) for k in PH for f in(0,1)]; GA={('red',0):.80,('red',1):.66,('blue',0):.84,('blue',1):.70,('green',0):.80,('green',1):.66,('grey',0):.84,('grey',1):.74,('rust',0):.76,('rust',1):.62}
SEQ=[('grey',0),('red',0),('blue',0),('blue',1),('rust',1),('green',0),('grey',1),('red',1),('red',0),('blue',0),('grey',0),('rust',0),('green',1),('blue',1),('red',0),('grey',1),('grey',0),('blue',0),('rust',1),('red',1),('green',0),('blue',0),('red',0),('grey',0),('blue',1),('rust',0)]
atlas={q:mips(unit(*q,GA[q])) for q in KEYS}; roofs={q:mips(roof(*q,GA[q]+.14)) for q in KEYS}
# locomotive
LX,LY=460.,305.; LB=(660,300,1040,650); lt,lsx,lsy=tex('t6/hi_come3.png','t6/come3.png',LB); R=360.; TT=lambda p:np.float32(p)/3.2+np.float32([660,300])
OL=TT([(900,153),(780,153),(700,165),(620,200),(560,240),(518,268),(514,300),(525,460),(530,600),(515,730),(508,930),(514,1000)]); ow=(OL[:,1]-LY)/(OL[:,0]-LX); oo=OL[:,0]-LX; assert (np.diff(ow)>0).all(),ow; r0=lambda w:np.interp(w,ow,oo)
lt=clean(lt,446,576,506,618); lt=clean(lt,232,250,272,326); LH,LWd=lt.shape[:2]; ty,tx=np.mgrid[0:LH,0:LWd].astype(np.float32); px=tx/lsx+LB[0]; py=ty/lsy+LB[1]; pw=(py-LY)/(px-LX)
sil=TT([(66,440),(67,185),(72,160),(110,125),(170,105),(203,84),(240,74),(300,77),(330,91),(380,92),(440,99),(488,105),(494,95),(560,96),(566,117),(610,119),(660,122),(690,129),(708,134),(714,118),(750,118),(756,134),(785,137),(850,149),(940,154),(1010,179),(1070,214),(1103,252),(1112,275),(1118,330),(1128,420),(1125,500),(1125,724),(1158,722),(1158,735),(1145,765),(1145,810),(1158,900),(1161,960),(1150,990),(1085,1055),(1050,1075),(870,1087),(650,1085),(560,1030),(45,600),(45,440)])
la=np.zeros((LH,LWd),np.float32); cv2.fillPoly(la,[np.int32(np.round((sil-np.float32(LB[:2]))*np.float32([lsx,lsy])*16))],1.,cv2.LINE_AA,4)
la*=np.where(tx<530,np.clip((.812-pw)/.006,0,1),1); la=cv2.GaussianBlur(la,(0,0),1.).astype(np.float32); lt=np.clip(lt*1.06+3,0,255).astype(np.float32)
L=np.dstack([lt*la[...,None],la]).astype(np.float32); LM=mips(L)
if 'dbg' in sys.argv: cv2.imwrite('t7/lc.png',lt*la[...,None]+(1-la[...,None])*np.float32([255,0,255]))
P=2.3e-3; S=1.35; BACK=1/205.; LL=(1/222.-1/R)*S; RW=.158; RF=.101; BW=.868          # real sizes: rails 1.435 m apart, view 4.25 m above the rails, side of the train 4.43 m to the right
# ---------- drawing
gx0,gx1=341.,580.; G=lambda o:np.where(o<=360,o*gx0/360,gx0+(o-360)*(gx1-gx0)/(552.5-360)); GI=lambda o:np.where(o<=gx0,o*360/gx0,360+(o-gx0)*(552.5-360)/(gx1-gx0))
wg=np.linspace(-.2,2.,4000); rg=r0(np.clip(wg,ow[0],ow[-1])); wgo=np.maximum.accumulate(wg*rg/G(rg))
X0=int(700*K); YY,XX=np.mgrid[0:OH,X0:OW].astype(np.float32); x=(XX+.5)/K-.5; y=(YY+.5)/K-.5; of=np.maximum(x-VX,.4); wo=(y-VY)/of*F; ro=r0(np.clip(wo,ow[0],ow[-1])); q=1/of; row=np.interp(wo,[RW,.743,BW,1.2],[46,737,976,1400]); WT=W0+row/(NW-1)*(W1-W0); rf=wo<RW; wi=np.interp(wo,wgo,wg); roi=r0(np.clip(wi,ow[0],ow[-1])); gs=G(roi)/roi; qr=np.where(rf,RW/np.maximum(wo,RF*.5),1)*q; rrow=(RW/np.maximum(wo,RF*.5)-1)/(RW/RF-1)*(NR-1)
hz=np.float32([196,204,210]); 
def lod(ms,X,Y,l):
    o=0; l=np.clip(l,0,len(ms)-1)
    for i,t in enumerate(ms):
        k=np.clip(1-np.abs(l-i),0,1)
        if np.max(k)<=0: continue
        f=1/2**i; r=rm(t,(X+.5)*f-.5,(Y+.5)*f-.5); o=o+r*(k[...,None] if np.ndim(k) else k)
    return o
over=lambda t,b:t+b*(1-t[...,3:])
wl=np.clip(np.log2(np.maximum(NW/((W1-W0)*.845*of*K),1)),0,4); gx=np.abs(np.gradient(qr,axis=1))/P*NX; wl=np.maximum(wl,np.clip(np.log2(np.maximum(gx,1))*.5,0,4)).astype(np.float32)
def train(q0):
    # wagons
    t=(qr-q0-LL)/P; i=np.floor(t).astype(int); fr=t-np.floor(t); out=np.zeros(x.shape+(4,),np.float32); ok=(t>=0)&(wo>RF)&(WT<W1-.002)
    for n in np.unique(i[ok&(i<90)]):
        m=ok&(i==n); ys,xs=np.where(m); a0,a1,b0,b1=ys.min(),ys.max()+1,xs.min(),xs.max()+1; s=np.s_[a0:a1,b0:b1]
        kk=SEQ[n%len(SEQ)]; r=lod(atlas[kk],fr[s]*NX,row[s],wl[s])*(~rf[s])[...,None]+(lod(roofs[kk],fr[s]*NX,rrow[s],wl[s])*rf[s][...,None] if rf[s].any() else 0); out[s]+=r*m[s][...,None]
    # locomotive: long side and roof, then front
    m=1/max(q0,1e-4)/R; oi=of/gs; d=(roi/(R*oi)-q0)/S; qs=1/R+d; osr=roi/(R*np.maximum(qs,1e-4)); side=(oi<=m*roi)&(qs<BACK); lv=np.log2(max(1.,lsx/(m*K)))
    o2=np.where(side,osr,GI(of/m)); v2=np.where(side,wi*osr,(y-VY)/m); X=(LX+o2-LB[0])*lsx; Y=(LY+v2-LB[1])*lsy; r=lod(LM,X,Y,lv); r*=(side|(oi>m*roi))[...,None]; return over(r,out)
V=1.47e-4*1.02; SHUT=.38; NS=10; N=132; QS=1/92.; GY,GX=np.mgrid[0:OH,0:OW].astype(np.float32)
def glow(q0):
    m=1/q0/R; g=0
    for lx,ly,z in((867.8,513.4,1.),(991.2,511.5,1.)):
        cx,cy=VX+float(G(lx-LX))*m,VY+(ly-LY)*m/F; r=np.hypot(x-cx,y-cy); g=g+z*(.55*np.exp(-(r/(4+14*m))**2)+.16*np.exp(-r/(9+30*m)))
    return g[...,None]*np.float32([120,190,235])
crt=cv2.resize(PH['red'],(68,21),interpolation=cv2.INTER_AREA)*.72+np.float32([46,48,50])*.28
def crane(f,i):
    t=i/24; S4=4; x0,y0,x1,y1=1050,284,1190,480; r=np.zeros(((y1-y0)*S4,(x1-x0)*S4,4),np.float32); cx=(1117+1.2*np.sin(1.1*t)-x0); top=300-y0; yb=336+17*t-y0; P4=lambda p:tuple(int(round(v*S4)) for v in p); dk=(62,60,58,1.); ye=(62,150,196,1.)
    cv2.rectangle(r,P4((1117-x0-15,top-3)),P4((1117-x0+15,top+4)),dk,-1)
    for o in(-13,-9,9,13): cv2.line(r,P4((1117-x0+o,top)),P4((cx+o*1.4,yb)),(78,76,74,1.),3,cv2.LINE_AA)
    cv2.rectangle(r,P4((cx-32,yb)),P4((cx+32,yb+4)),ye,-1); X0_,Y0_=P4((cx-34,yb+6)); k=cv2.resize(crt,(68*S4,21*S4),interpolation=cv2.INTER_CUBIC); r[Y0_:Y0_+k.shape[0],X0_:X0_+k.shape[1],:3]=k; r[Y0_:Y0_+k.shape[0],X0_:X0_+k.shape[1],3]=1
    for o in(-31,31): cv2.line(r,P4((cx+o,yb+2)),P4((cx+o,yb+7)),dk,6)
    r[...,:3]*=r[...,3:]; r=cv2.resize(r,(x1-x0,y1-y0),interpolation=cv2.INTER_AREA); z=f[y0:y1,x0:x1]; z[:]=z*(1-r[...,3:])+r[...,:3]
def frame(i):
    t=i/24; f=B.copy(); crane(f,i); acc=0; gl=0
    for s in range(NS):
        q0=QS-V*(i+SHUT*((s+.5)/NS-.5)); acc=acc+train(q0); gl=gl+(glow(q0) if q0>1.2e-3 else 0)
    acc=acc/NS; q0=QS-V*i; z=f[:YY.shape[0],X0:]
    sh=np.clip((wo-.80)/.05,0,1)*np.interp(wo,[.86,.92,1.12],[.62,.45,0])*np.clip((q-q0*.9)/(q0*.08+1e-5),0,1)*(x>VX+6); z*=(1-sh[...,None])
    h=np.clip((q-6e-3)/60e-3,0,.45)[...,None]; c=acc[...,:3]*(1-h)+hz*h*acc[...,3:]; z[:]=z*(1-acc[...,3:])+c; z[:]=255-(255-z)*(1-np.clip(gl/NS/255,0,1))
    near=np.interp(i,[0,40,62,80,140],[0,.3,.9,.7,.6])
    jx=.06*near*np.sin(i*2.1); jy=.10*near*np.sin(i*2.7+1)
    zo=1/(1+.035*(i/131)); f=cv2.remap(f,((GX-1120)*zo+1120+jx).astype(np.float32),((GY-560)*zo+560+jy).astype(np.float32),cv2.INTER_CUBIC,borderMode=cv2.BORDER_REPLICATE); f+=np.random.default_rng(i).normal(0,1.3,(OH,OW,1)); return np.clip(f,0,255).astype(np.uint8)
if __name__=='__main__':
    if sys.argv[1]=='test': cv2.imwrite('t8/rt.png',np.vstack([cv2.resize(frame(int(k)),(1280,720),interpolation=cv2.INTER_AREA) for k in sys.argv[2].split(',')]))
    else:
        for i in range(int(sys.argv[2]),int(sys.argv[3])): cv2.imwrite(f't8/f/{i:03d}.png',frame(i),[cv2.IMWRITE_PNG_COMPRESSION,1])
