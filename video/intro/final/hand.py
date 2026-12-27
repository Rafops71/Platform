"""Handshake, sharper: every frame of m_g1.mp4 through Real-ESRGAN x4plus (BSD-3). hand.py SHARE OF"""
import torch,sys,os,subprocess,numpy as np,cv2; from torch import nn; from torch.nn import functional as F
n,of=int(sys.argv[1]),int(sys.argv[2]); os.makedirs('hand',exist_ok=True)
class RDB(nn.Module):
    def __init__(s,f=64,g=32):
        super().__init__(); s.conv1,s.conv2,s.conv3,s.conv4,s.conv5=[nn.Conv2d(f+i*g,g if i<4 else f,3,1,1) for i in range(5)]
    def forward(s,x):
        L=[x]
        for c in(s.conv1,s.conv2,s.conv3,s.conv4): L.append(F.leaky_relu(c(torch.cat(L,1)),.2))
        return s.conv5(torch.cat(L,1))*.2+x
class RRDB(nn.Module):
    def __init__(s): super().__init__(); s.rdb1,s.rdb2,s.rdb3=RDB(),RDB(),RDB()
    def forward(s,x): return s.rdb3(s.rdb2(s.rdb1(x)))*.2+x
class Net(nn.Module):
    def __init__(s):
        super().__init__(); c=lambda a,b:nn.Conv2d(a,b,3,1,1); s.conv_first=c(3,64); s.body=nn.Sequential(*[RRDB() for _ in range(23)]); s.conv_body,s.conv_up1,s.conv_up2,s.conv_hr=c(64,64),c(64,64),c(64,64),c(64,64); s.conv_last=c(64,3)
    def forward(s,x):
        f=s.conv_first(x); f=f+s.conv_body(s.body(f)); up=lambda c,y:F.leaky_relu(c(F.interpolate(y,scale_factor=2,mode='nearest')),.2); f=up(s.conv_up2,up(s.conv_up1,f)); return s.conv_last(F.leaky_relu(s.conv_hr(f),.2))
m=Net(); m.load_state_dict(torch.load('x4plus.pth',map_location='cpu',weights_only=True)['params_ema']); m.eval(); v=cv2.VideoCapture('m_g1.mp4'); i=0
with torch.inference_mode():
    while True:
        ok,im=v.read()
        if not ok: break
        if i%of==n:
            x=torch.from_numpy(im[...,::-1].copy()).permute(2,0,1)[None].float()/255; y=m(x)[0].clamp(0,1).permute(1,2,0).numpy()[...,::-1]; soft=cv2.resize(im.astype(np.float32)/255,(y.shape[1],y.shape[0]),interpolation=cv2.INTER_CUBIC)
            o=y*.8+soft*.2; cv2.imwrite(f'hand/{i:04d}.png',(cv2.resize(o,(1920,1108),interpolation=cv2.INTER_AREA)*255+.5).clip(0,255).astype(np.uint8)); print('hand',i,flush=True)
        i+=1
