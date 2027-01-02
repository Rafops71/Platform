import sys,cv2,numpy as np; sys.path.insert(0,'t8'); import come
a=[come.frame(i) for i in(2,95)]
cv2.imwrite('t8/far.png',np.vstack([cv2.resize(z[430:650,1000:1440],None,fx=3,fy=3,interpolation=3) for z in a])); cv2.imwrite('t8/near.png',a[1][440:,1000:])
