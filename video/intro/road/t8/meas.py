import cv2,numpy as np
g=[cv2.cvtColor(cv2.imread(f't8/f/{i:03d}.png'),6) for i in range(132)]
d=[np.abs(g[i+1].astype(int)-g[i]).mean() for i in range(131)]
print('frame change min/med/max',min(d),np.median(d),max(d),'at',int(np.argmax(d)))
j=[abs(d[i]-(d[i-1]+d[i+1])/2) for i in range(1,130)]; print('biggest jolt',max(j),1+int(np.argmax(j)))
def fl(i,x0,y0,x1,y1):
    f=cv2.calcOpticalFlowFarneback(g[i],g[i+1],None,.5,4,25,4,7,1.5,0)[y0:y1,x0:x1]; return np.round(np.median(f.reshape(-1,2),0),2)
for i in(5,30,60,90,110,130): print(i,'crane',fl(i,620,260,900,460),'stones',fl(i,900,750,1200,1000),'train',fl(i,1300,600,1560,700))
s=[cv2.resize(cv2.imread(f't8/f/{i:03d}.png'),(960,540)) for i in(8,48,58,70,98,131)]
cv2.imwrite('t8/sheet.png',np.vstack([np.hstack(s[k:k+2]) for k in(0,2,4)]))
