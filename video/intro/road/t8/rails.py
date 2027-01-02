import cv2,numpy as np
p=cv2.resize(cv2.imread('t7/plate_f.png'),(1920,1080),interpolation=cv2.INTER_AREA); VX,VY=1100.,491.5; SL,SR=.862,.661
yy,xx=np.mgrid[0:1080,0:1920].astype(np.float32)
L=np.float32([(1100,496),(1113,513),(1130,533),(1162,565),(1208,607),(1310,697),(1430,787),(1570,895),(1775,1075)]); R=np.float32([(1103,495),(1126,513),(1153,533),(1185,555),(1220,578),(1250,600),(1400,695),(1550,790),(1700,880),(1920,1034)])
Y=np.arange(1080.); f=lambda P,d:np.polyval(np.polyfit(P[:,1]-491,P[:,0],d),Y-491)
xl=np.interp(Y,L[:,1],L[:,0]); xr=np.interp(Y,R[:,1],R[:,0]); sm=lambda v:cv2.GaussianBlur(v.astype(np.float32)[:,None],(1,0) if 0 else (1,15),3,borderType=cv2.BORDER_REPLICATE)[:,0]
xl=xl-np.interp(Y,[496,505,530,600,700,1000,1079],[0,1.5,3,5,7,5,2]); il=VX+(Y-VY)/SL; ir=VX+(Y-VY)/SR; dl=xl-il; dr=xr-ir; dl[:497]=dl[497]*np.clip((Y[:497]-488)/9,0,1); dr[:497]=dr[497]*np.clip((Y[:497]-488)/9,0,1); dl,dr=sm(dl),sm(dr); print('shift left rail',dl[500:1080:80].round(1),'right',dr[500:1034:80].round(1))
g=np.maximum(Y-VY,1); t=np.clip((xx-il[:,None])/(ir-il)[:,None].clip(3),0,1); d=dl[:,None]*(1-t)+dr[:,None]*t
side=np.where(xx<il[:,None],(il[:,None]-xx),np.maximum(xx-ir[:,None],0))/(40+.5*g[:,None]); d*=np.clip(1-side,0,1)**1.0*np.clip((yy-488)/8,0,1)
o=cv2.remap(p,(xx+d).astype(np.float32),yy,cv2.INTER_CUBIC,borderMode=cv2.BORDER_REPLICATE); cv2.imwrite('t8/plate.png',o)
q=o.copy()
for s in(SL,SR): cv2.line(q,(1100,492),(int(VX+(1079-VY)/s),1079),(0,255,255),1,cv2.LINE_AA)
cv2.imwrite('t8/chk.png',np.vstack([cv2.resize(z[480:1080,1060:1920],None,fx=1.5,fy=1.5) for z in(q,)]))
cv2.imwrite('t8/chk2.png',np.hstack([cv2.resize(z[480:640,1070:1290],None,fx=4,fy=4,interpolation=3) for z in(o,q)]))
