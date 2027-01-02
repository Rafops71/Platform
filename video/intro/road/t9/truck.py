import cv2,numpy as np,subprocess
v=cv2.VideoCapture('m3/truck-clip.mp4'); F=[]
while 1:
    o,x=v.read()
    if not o: break
    F.append(x)
N=len(F); g=[cv2.cvtColor(f,6) for f in F]; REF=40
W=dict(front=dict(rim=(1036,871,27,75),hub=(1024,868.5,23.5,54)),drive=dict(rim=(815.5,841.5,19.5,62.5),hub=(828,840,9.5,36)))
def track(box):
    x0,y0,x1,y1=box; m=np.zeros_like(g[0]); m[y0:y1,x0:x1]=255; p0=cv2.goodFeaturesToTrack(g[REF],150,.005,4,mask=m); T={REF:np.float64([[1,0,0],[0,1,0]])}
    for rng,st in((range(REF+1,N),1),(range(REF-1,-1,-1),-1)):
        M=T[REF]
        for i in rng:
            q0=cv2.transform(p0,M).astype(np.float32); q,s,e=cv2.calcOpticalFlowPyrLK(g[REF],g[i],p0,q0.copy(),winSize=(25,25),maxLevel=3,flags=cv2.OPTFLOW_USE_INITIAL_FLOW); ok=(s.ravel()==1)
            A,inl=cv2.estimateAffinePartial2D(p0[ok],q[ok],ransacReprojThreshold=1.5); M=A; T[i]=A
    P=np.array([T[i].ravel() for i in range(N)]); S=P.copy()
    n=np.arange(N); ok=np.ones(N,bool)
    for _ in range(4):
        c=[np.polyfit(n[ok],P[ok,j],6) for j in range(6)]; S=np.stack([np.polyval(k,n) for k in c],1); ce=lambda Q:np.stack([Q[:,0]*box[0]+Q[:,1]*box[1]+Q[:,2],Q[:,3]*box[2]+Q[:,4]*box[3]+Q[:,5]],1); e=np.abs(ce(P)-ce(S)).max(1); ok=e<max(2.5,3*np.median(e))
    print('tracking slips',n[~ok],'typical error',round(float(np.median(e)),2)); P[~ok]=S[~ok]
    return P.reshape(-1,2,3)
TR={'front':track((985,760,1075,980)),'drive':track((790,750,880,935))}
NA=720; th=np.arange(NA)*2*np.pi/NA; STEP=np.deg2rad(80); SH=np.deg2rad(28)
def ang(z,s): return cv2.GaussianBlur(np.concatenate([z]*3,1),(0,0),sigmaX=s,sigmaY=.01)[:,NA:2*NA]
def spin(f,E,i,hole=None):
    cx,cy,a,b=E; R=int(b*2); rho=(np.arange(R)+.5)/R; C,S_=np.cos(th),np.sin(th); mx=(cx+a*np.outer(rho,C)).astype(np.float32); my=(cy+b*np.outer(rho,S_)).astype(np.float32); t=cv2.remap(f,mx,my,cv2.INTER_CUBIC); w=np.ones(t.shape[:2],np.float32)
    if hole: w=(np.hypot((mx-hole[0])/(hole[2]+1.5),(my-hole[1])/(hole[3]+2))>1).astype(np.float32)
    w=w[...,None]; W3=np.repeat(w,3,2)*.999+.001; t=np.where(w>0,t,cv2.GaussianBlur(t,(0,0),3)); n=lambda s:ang(t*W3,s)/ang(W3,s)
    lo=n(44.); d=(t-lo)*w; k=int(SH/2/np.pi*NA); d=np.concatenate([d]*3,1); d=cv2.blur(d,(k|1,1))[:,NA:2*NA]; d=np.roll(d,int(round(STEP*i/2/np.pi*NA)),1); z=lo+d
    Y,X=np.mgrid[int(cy-b-3):int(cy+b+4),int(cx-a-3):int(cx+a+4)].astype(np.float32); u,v_=(X-cx)/a,(Y-cy)/b; r=np.hypot(u,v_); A=(np.arctan2(v_,u)%(2*np.pi))/2/np.pi*NA; zz=np.concatenate([z,z[:,:2]],1); o=cv2.remap(zz,A.astype(np.float32),(r*R-.5).astype(np.float32),cv2.INTER_LINEAR,borderMode=cv2.BORDER_REPLICATE)
    al=np.clip((1-r)*b/3,0,1)
    if hole: al*=np.clip((np.hypot((X-hole[0])/hole[2],(Y-hole[1])/hole[3])-1)*hole[3]/2,0,1)
    ys,xs=int(cy-b-3),int(cx-a-3); q=f[ys:ys+o.shape[0],xs:xs+o.shape[1]]; q[:]=q*(1-al[...,None])+o*al[...,None]
def tf(E,M): c=M@np.array([E[0],E[1],1]); s=np.hypot(M[0,0],M[1,0]); return (c[0],c[1],E[2]*s,E[3]*s)
# even pace: a picture in between where the source jumps ahead
def mid(a,b):
    ga,gb=cv2.cvtColor(a,6),cv2.cvtColor(b,6); f1=cv2.calcOpticalFlowFarneback(ga,gb,None,.5,5,31,5,7,1.5,0); f2=cv2.calcOpticalFlowFarneback(gb,ga,None,.5,5,31,5,7,1.5,0); Y,X=np.mgrid[0:a.shape[0],0:a.shape[1]].astype(np.float32); return cv2.addWeighted(cv2.remap(a,X-f1[...,0]/2,Y-f1[...,1]/2,1),.5,cv2.remap(b,X-f2[...,0]/2,Y-f2[...,1]/2,1),.5,0)
out=[]
for i in range(N-2):
    def put(f,M,k):
        f=f.astype(np.float32); raw=f.copy()
        for n in('front','drive'):
            r,h=tf(W[n]['rim'],M[n]),tf(W[n]['hub'],M[n]); spin(f,r,k,h); spin(f,h,k)
        return np.clip(f,0,255).astype(np.uint8)
    out.append(put(F[i],{n:TR[n][i] for n in TR},len(out)))
    if i in(54,58,62,66,73): out.append(put(mid(F[i],F[i+1]),{n:(TR[n][i]+TR[n][i+1])/2 for n in TR},len(out)))
p=subprocess.Popen('ffmpeg -v error -y -f rawvideo -pix_fmt bgr24 -s 1920x1080 -r 24 -i - -crf 14 -pix_fmt yuv420p -movflags +faststart t9/truck-2.mp4'.split(),stdin=subprocess.PIPE); p.communicate(np.stack(out).tobytes())
d=[cv2.absdiff(out[i+1],out[i]).mean() for i in range(len(out)-1)]; print(len(out),'change',round(min(d),2),round(float(np.median(d)),2),round(max(d),2),int(np.argmax(d)))
for n in TR: print(n,[np.round(tf(W[n]['rim'],TR[n][i]),1).tolist() for i in(0,20,60,75)])
rows=[]
for s in(4,38,70):
    for n,bw in(('front',60),('drive',50)):
        r=[]
        for k in range(6):
            i=min(s+k,N-1); E=tf(W[n]['rim'],TR[n][i]); i=min(i,N-3); kk=i+sum(i>j for j in(54,58,62,66,73)); x,y=int(E[0]),int(E[1]); r.append(cv2.resize(np.clip(out[kk][y-100:y+100,x-60:x+60].astype(float)*1.5+8,0,255).astype(np.uint8),(240,400)))
        rows.append(np.hstack(r))
cv2.imwrite('t9/tw.png',np.vstack([np.hstack(rows[k:k+2]) for k in(0,2,4)]))
