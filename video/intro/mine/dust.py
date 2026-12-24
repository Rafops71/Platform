"""Own dust simulation (stable fluids on a 0.2 m grid), stirred up by the falling rocks. Reads rocks.npz, writes smoke/d_0001.vdb ..."""
import numpy as np,sys,glob,os,scipy.fft as F
from scipy.ndimage import map_coordinates as MC,gaussian_filter as GF
sys.path.append(glob.glob(os.path.join(sys.prefix,'lib/python3*/site-packages/bpy/*/python/lib/python3*/site-packages'))[0]); import openvdb as vdb
R=np.load('rocks.npz'); X=R['x']; sz=R['s']; nf=X.shape[0]; h=.2; O=np.array((-14.,-9.5,1.)); D=(130,95,78); os.makedirs('smoke',exist_ok=True)
rng=np.random.default_rng(3); g=np.meshgrid(*[np.arange(n) for n in D],indexing='ij'); W=[O[i]+g[i]*h for i in range(3)]
sol=(W[0]>-6.7)&(W[0]<2.7)&(abs(W[1])<4.45)&(W[2]<np.where(abs(W[1])>3.7,7.1,5.6))|(W[0]<-9)&(W[2]<3.7)
k=np.meshgrid(*[2*np.cos(np.pi*np.arange(n)/n)-2 for n in D],indexing='ij'); L=k[0]+k[1]+k[2]; L[0,0,0]=1
u=np.zeros((3,)+D,np.float32); d=np.zeros(D,np.float32); dt=1/24
def noisev(seed):
    r=np.random.default_rng(seed); a=[GF(r.standard_normal(D).astype(np.float32),s) for s in(3,3,3)]; a=[q/q.std() for q in a]; gr=lambda q,i:np.gradient(q,axis=i); v=np.stack([gr(a[2],1)-gr(a[1],2),gr(a[0],2)-gr(a[2],0),gr(a[1],0)-gr(a[0],1)]); return v/v.std()
T=[noisev(i) for i in range(4)]
def adv(q,b): return MC(q,b,order=1,mode='nearest')
for f in range(1,nf):
    v=(X[f]-X[f-1])*24; v0=(X[f-1]-X[max(0,f-2)])*24; sp=np.linalg.norm(v,axis=1); s0=np.linalg.norm(v0,axis=1); hit=(s0-sp>1.2)&(f>40)
    src=np.zeros(D,np.float32); mom=np.zeros((3,)+D,np.float32); w=np.zeros(D,np.float32)
    for i in np.nonzero(((sp>1.5)|hit)&(f>40))[0]:
        c=((X[f,i]-O)/h).astype(int); r=3 if hit[i] else 2
        if (c<r).any() or (c>=np.array(D)-r-1).any(): continue
        q=tuple(slice(a-r,a+r+1) for a in c); a=sz[i]**1.3*(5. if hit[i] else .55)*rng.uniform(.4,1.6); n=2*r+1; e=np.linspace(-1,1,n); b=np.exp(-3*(e[:,None,None]**2+e[None,:,None]**2+e[None,None,:]**2)); src[q]+=a*b*.75
        vv=v[i]*.55 if not hit[i] else np.array((rng.normal(0,1.6)-.3,rng.normal(0,1.6)-.5,rng.uniform(1.8,5.0))); w[q]+=b*(.5 if hit[i] else .22); 
        for j in range(3): mom[j][q]+=b*vv[j]*(.5 if hit[i] else .22)
    d+=src; al=w/(1+w); u=u*(1-al)+mom/(1+w)
    tn=(T[(f//24)%4]*(1-(f%24)/24)+T[(f//24+1)%4]*((f%24)/24)); u+=tn*dt*2.6*np.minimum(1,d*2.5+.05); u[0]+=(-.9-u[0])*dt*.35; u[1]+=(.25-u[1])*dt*.3; u[2]+=dt*(.55*np.minimum(d,1.)-.25*u[2])
    # vorticity confinement keeps the billows curly
    gr=lambda q,i:np.gradient(q,axis=i); om=np.stack([gr(u[2],1)-gr(u[1],2),gr(u[0],2)-gr(u[2],0),gr(u[1],0)-gr(u[0],1)]); mg=np.sqrt((om**2).sum(0)); N=np.stack(np.gradient(mg)); N/=np.sqrt((N**2).sum(0))+1e-4; u+=.42*np.cross(N,om,axis=0).astype(np.float32)
    u[:,sol]=0
    dv=sum(np.gradient(u[i],axis=i) for i in range(3)); p=F.idctn(F.dctn(dv,type=2,workers=4)/L,type=2,workers=4)
    for i in range(3): u[i]-=np.gradient(p,axis=i)
    u[:,sol]=0; b=np.stack([g[i]-u[i]*dt/h for i in range(3)]); u=np.stack([adv(u[i],b) for i in range(3)]).astype(np.float32)*.995; d=adv(d,b)*.990; d[sol]=0
    o=np.where(d<.004,0,d).astype(np.float32); G=vdb.FloatGrid(); G.copyFromArray(o,tolerance=.002); G.name='density'; G.gridClass=vdb.GridClass.FOG_VOLUME; G.transform=vdb.createLinearTransform([[h,0,0,0],[0,h,0,0],[0,0,h,0],[*O,1]]); vdb.write(f'smoke/d_{f+1:04d}.vdb',grids=[G])
    if f%12==0: print(f+1,'dust',round(float(d.sum()*h**3),1),'max',round(float(d.max()),2),'speed',round(float(abs(u).max()),1),'hits',int(hit.sum()),flush=True)
