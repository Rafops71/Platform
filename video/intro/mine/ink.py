"""The signature as one pen path: ink/####.png (red = ink, green = still wet) for frames 109-216, and pen.json (tip position per frame, mm on the paper)"""
import sys,glob,json,math,random; import numpy as np; sys.path.insert(0,glob.glob('hfx/**/HersheyFonts',recursive=True)[0].rsplit('/',1)[0])
from HersheyFonts import HersheyFonts; from PIL import Image,ImageDraw,ImageFilter
H=HersheyFonts(); H.load_default_font('scripts'); H.normalize_rendering(15.5); random.seed(3)
raw=[np.array(s,float) for s in H.strokes_for_text('Alex Morgan') if len(s)>1]; mx=max(s[:,0].max() for s in raw); 
def sm(p,n=10):
    q=np.vstack([2*p[0]-p[1],p,2*p[-1]-p[-2]]); o=[]
    for i in range(1,len(q)-2):
        for k in range(n): t=k/n; o.append(.5*(2*q[i]+(q[i+1]-q[i-1])*t+(2*q[i-1]-5*q[i]+4*q[i+1]-q[i+2])*t*t+(3*q[i]-q[i-1]-3*q[i+1]+q[i+2])*t**3))
    o=np.array(o+[p[-1]]); K=np.hanning(9); K/=K.sum(); pd=np.pad(o,((4,4),(0,0)),'edge'); r=np.stack([np.convolve(pd[:,j],K,'valid') for j in(0,1)],1); r[0]=o[0]; r[-1]=o[-1]; return r
wx=max(np.array(s)[:,0].max() for s in H.strokes_for_text('Alex'))+.5; st=[]
for s in raw:
    s=s.copy(); w2=s[:,0].min()>wx-1.5; s[:,0]-=w2*2.6; st.append(sm(s))
lo=min(s[:,0].min() for s in st); hi=max(s[:,0].max() for s in st); sc=50/(hi-lo); base=0
for s in st: s[:,0]=(s[:,0]-lo)*sc; s[:,1]*=sc; s[:,0]+=.17*s[:,1]; s[:,1]+=.028*s[:,0]+.35*np.sin(s[:,0]*.21)

print('strokes',len(st)); P=[]; t=4.95
for i,s in enumerate(st):
    L=np.r_[0,np.cumsum(np.linalg.norm(np.diff(s,axis=0),axis=1))]; v=70
    if P: a=np.array(P[-1][1:3]); g=np.linalg.norm(s[0]-a); 
    if P and g>.35:
        d=.07+g/160
        for k in range(1,6): u=k/6; q=a+(s[0]-a)*u; P.append((t+d*u,q[0],q[1],2.2*math.sin(math.pi*u),0))
        t+=d
    cv=np.r_[0,np.abs(np.diff(np.unwrap(np.arctan2(*np.diff(s,axis=0).T[::-1])))),0]; dl=np.r_[0,np.diff(L)]
    for k in range(len(s)): t+=dl[k]/v*(1+min(1.4,2.2*cv[k])); P.append((t,s[k][0],s[k][1],0,1))
print('ends at',t); P=np.array(P); json.dump([[float(np.interp(f/24,P[:,0],P[:,j])) for j in(1,2,3)]+[bool(f/24<P[0,0]),bool(f/24>P[-1,0])] for f in range(105,240)],open('pen.json','w')); json.dump([float(P[0,0]),float(P[-1,0])],open('pen_t.json','w'))
W,Hh,S=64,30,36; ox,oy=6,11
for f in range(109,231):
    T=f/24; im=Image.new('RGB',(W*S,Hh*S),0); d=ImageDraw.Draw(im)
    for a,b in zip(P,P[1:]):
        if b[0]>T: break
        if not(a[4] and b[4]): continue
        sp=math.hypot(b[1]-a[1],b[2]-a[2])/max(1e-4,b[0]-a[0]); ang=math.atan2(b[2]-a[2],b[1]-a[1]); w=(.36+.30*abs(math.sin(ang-.5))**1.5)*(1.12-.16*min(1,sp/110)); wet=int(255*max(0,min(1,1.5-(T-b[0])/1.3))); p=[((a[1]+ox)*S,(Hh-oy-a[2])*S),((b[1]+ox)*S,(Hh-oy-b[2])*S)]; r=w*S/2; d.line(p,fill=(255,wet,0),width=int(w*S)); d.ellipse([p[1][0]-r,p[1][1]-r,p[1][0]+r,p[1][1]+r],fill=(255,wet,0))
    im.filter(ImageFilter.GaussianBlur(1.6)).save('ink/%04d.png'%f)
