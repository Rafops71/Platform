import cv2,numpy as np
R=lambda i:cv2.imread(f't8/f/{i:03d}.png')
poly=np.int32([(1200,515),(1900,590),(1900,1060),(1200,565)])
for i in range(76,131,6):
    a,b=(cv2.cvtColor(R(k),6) for k in(i,i+1)); m=np.zeros_like(a); cv2.fillPoly(m,[poly],255)
    p=cv2.goodFeaturesToTrack(a,80,.02,12,mask=m); q,st,_=cv2.calcOpticalFlowPyrLK(a,b,p,None,winSize=(41,41),maxLevel=3); v=(q-p)[st==1]; print(i,len(v),'px/frame',np.round(np.median(v,0),1),'moving',round(float((np.hypot(*v.T)>1.5).mean()),2))
cv2.imwrite('t8/j.png',np.vstack([np.hstack([R(i)[420:1080,1100:1920] for i in p]) for p in((72,73),(74,75))]))
