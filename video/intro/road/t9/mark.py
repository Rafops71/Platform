import cv2,numpy as np
v=cv2.VideoCapture('m3/truck-clip.mp4'); F=[]
while 1:
    o,x=v.read()
    if not o: break
    F.append(x)
f=F[40]; E=eval(open('t9/ell.txt').read())
o=[]
for (cx,cy,a,b,t) in E:
    x0,y0=int(cx-80),int(cy-110); c=cv2.resize(f[y0:y0+220,x0:x0+160],None,fx=3,fy=3,interpolation=3); c=np.clip(c.astype(float)*1.7+15,0,255).astype(np.uint8)
    d=c.copy(); cv2.ellipse(d,(int((cx-x0)*3),int((cy-y0)*3)),(int(a*3),int(b*3)),t,0,360,(0,255,0),1,cv2.LINE_AA); cv2.circle(d,(int((cx-x0)*3),int((cy-y0)*3)),3,(0,0,255),-1); o.append(d)
cv2.imwrite('t9/mk.png',np.hstack(o))
