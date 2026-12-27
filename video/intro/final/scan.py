import cv2,sys,numpy as np
c=cv2.VideoCapture(sys.argv[1]);p=None;d=[];m=[]
while 1:
    ok,i=c.read()
    if not ok:break
    i=cv2.resize(i,(320,180),interpolation=cv2.INTER_AREA).astype(np.float32);m.append(i.mean())
    if p is not None:d.append(np.abs(i-p).mean())
    p=i
d=np.array([0]+d);m=np.array(m);print('frames',len(m))
# flash: frame differs from both neighbours, neighbours similar
print('spikes',[(round(n/24,2),round(float(d[n]),1),round(float(m[n]),0)) for n in range(2,len(d)-2) if d[n]>4 and d[n]>3*max(np.median(d[max(0,n-6):n+7]),.3)])
print('white',[round(n/24,2) for n in range(len(m)) if m[n]>251][:40])
r=[];s=None
for n in range(1,len(d)):
    if d[n]<.004: s=n if s is None else s
    else:
        if s is not None and n-s>=36:r.append((round(s/24,1),round(n/24,1)))
        s=None
print('still >1.5s',r)
