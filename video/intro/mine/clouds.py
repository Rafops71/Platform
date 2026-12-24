"""Scene 7: ship (lr/) -> up through the clouds -> globe (../g7/f/), 24 fps, 15 s, to lc/"""
import numpy as np,os,sys; from PIL import Image
from scipy.ndimage import zoom,gaussian_filter,map_coordinates
W,H=1280,720; rng=np.random.default_rng(5); os.makedirs('lc',exist_ok=True)
def tile(seed,n=1024):
    r=np.random.default_rng(seed); f=np.fft.fftfreq(n)*n; k=np.hypot(*np.meshgrid(f,f)); k[0,0]=1; a=np.fft.ifft2(np.fft.fft2(r.standard_normal((n,n)))*k**-1.75*(k>1.5)).real; a-=a.mean(); return a/a.std()
T=[tile(i) for i in range(5)]; ss=lambda a,b,x:(lambda u:u*u*(3-2*u))(np.clip((x-a)/(b-a),0,1)); Y,X=np.mgrid[0:H,0:W].astype(np.float32); X=(X-W/2)/H; Y=(Y-H/2)/H
def img(p): return np.asarray(Image.open(p).convert('RGB').resize((W,H),Image.LANCZOS),np.float32)/255
G0=223
for f in range(int(sys.argv[1]),int(sys.argv[2]),int(sys.argv[3])):
    t=f/24; g=ss(9.05,9.55,t); base=0
    if g<1: base=img(f'lr/{min(f,228):04d}.png')*(1-g)
    if g>0: base=base+img(f'../g7/f/{max(0,f-G0):04d}.jpg')*g
    d=ss(5.7,9.2,t)*(1-ss(9.5,11.6,t)); keep=1.
    if d>0:
        for i in range(5): # each layer flies towards the camera and is replaced by the next
            u=((t-5.4)/2.3+i/5)%1; sc=.55*np.exp(1.7*(1-u))/1.6; cyc=int((t-5.4)/2.3+i/5); q=T[(i+cyc)%5]; n=map_coordinates(q,[(Y*sc*430+300*i+97*cyc)%1024,(X*sc*430+200*i+41*cyc)%1024],order=1,mode='wrap'); th=1.9-2.6*d; a=ss(th-.55,th+1.05,n)*np.sin(np.pi*u)**.8*min(1,d*1.5); a=gaussian_filter(a,.6+5*u); shade=(.90+.09*ss(-1.2,1.6,gaussian_filter(n,6)))[...,None]*np.array([.975,.99,1.02],np.float32); base=base*(1-a[...,None])+np.clip(shade,0,1)*a[...,None]
        w=ss(.80,1.,d); base=base*(1-w*.93)+np.array([.955,.972,.99],np.float32)*w*.93
    Image.fromarray((np.clip(base,0,1)*255+.5).astype(np.uint8)).save(f'lc/{f:04d}.png')
