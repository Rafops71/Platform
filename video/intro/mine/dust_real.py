"""Dust for the belt scene: puffs thrown up by the wheels and by the falling rock, drifting, growing and torn by noise. Writes bsm2/d_####.vdb"""
import numpy as np,sys,glob,os
from scipy.ndimage import map_coordinates as MC,gaussian_filter as GF
sys.path.append(glob.glob(os.path.join(sys.prefix,'lib/python3*/site-packages/bpy/*/python/lib/python3*/site-packages'))[0]); import openvdb as vdb
from motion import *
R=np.random.default_rng(3); h=.2; O=np.array([-36.,-16.,0.]); SH=(345,165,80); G=np.stack(np.meshgrid(*[np.arange(n) for n in SH],indexing='ij'),-1)*h+O
def tile(s,o=4):
    a=np.zeros((64,)*3)
    for k in range(o): a+=GF(R.standard_normal((64,)*3),2.6/1.8**k,mode='wrap')*(2.6/1.8**k)**1.5*.62**k
    a-=a.mean(); return a/a.std()
N1=tile(1); N2=tile(2); N3=tile(3)
P=[] # born, x,y,z, vx,vy,vz, size, strength
for f in range(-60,FN):
    for X,on in((x1,1.),(x2,.5)):
        v=(X(f+1)-X(f))*24
        if v>.15:
            for _ in range(int(min(14,2.5+v*1.9))):
                w=R.choice([3.7,-2.9,-2.9,-4.5]); s=R.choice([-1,1]); P.append((f,X(f)+w-1.5+R.normal(0,.5),s*3.3+R.normal(0,.6),.4,.38*v+R.normal(0,.5),s*R.uniform(.2,1.9)+R.normal(0,.3)+.5,R.uniform(.5,1.5),R.uniform(.55,1.25),on*.55*min(1.,.25+v*.13)))
    if f<104 and f%2==0: P.append((f,-2.2+R.normal(0,.7),.3+R.normal(0,.7),8.6,R.normal(0,.5),R.normal(-.3,.5),R.uniform(.3,1.),R.uniform(.5,.8),.22))
P=np.array(P); print('puffs',len(P))
for f in range(int(sys.argv[1]),int(sys.argv[2])+1):
    D=np.zeros(SH); a=(f-P[:,0])/24; L=P[(a>=0)&(a<7)]; a=a[(a>=0)&(a<7)]
    for p,t in zip(L,a):
        k=(1-np.exp(-1.1*t))/1.1; c=np.array([p[1]+p[4]*k-.35*t,p[2]+p[5]*k+.75*t,p[3]+p[6]*k+.12*t]); s=p[7]*(.55+1.05*t**.62); q=p[8]*min(1,t*5)*np.exp(-t/2.1)/(1+.55*s*s)
        i0=np.maximum(0,((c-2.3*s-O)/h).astype(int)); i1=np.minimum(SH,((c+2.3*s-O)/h).astype(int)+2)
        if (i1<=i0).any(): continue
        sl=tuple(slice(x,y) for x,y in zip(i0,i1)); d2=((G[sl]-c)**2).sum(-1)/s/s; D[sl]+=q*np.exp(-1.6*d2)
    t=f/24; n=MC(N1,[(G[...,0]*3.+t*1.2)%64,(G[...,1]*3.+t*.8)%64,(G[...,2]*3.-t*1.8)%64],order=1,mode='wrap')*.6+MC(N2,[(G[...,0]*8.+t*3)%64,(G[...,1]*8.)%64,(G[...,2]*8.-t*4)%64],order=1,mode='wrap')*.4+MC(N3,[(G[...,0]*17.+t*5)%64,(G[...,1]*17.+t*2)%64,(G[...,2]*17.-t*7)%64],order=1,mode='wrap')*.28
    D=np.maximum(0,D*(1+1.05*n)-.07*(1+n)); D=np.minimum(D,2.2); o=np.where(D<.006,0,D).astype(np.float32); g=vdb.FloatGrid(); g.copyFromArray(o,tolerance=.002); g.name='density'; g.gridClass=vdb.GridClass.FOG_VOLUME; g.transform=vdb.createLinearTransform([[h,0,0,0],[0,h,0,0],[0,0,h,0],[*O,1]]); vdb.write(f'bsm2/d_{f:04d}.vdb',grids=[g])
