"""under (sky + air) + Cycles globe + glow of the routes + text"""
import sys,os,numpy as np; from PIL import Image
D,R,O,a,b,st=sys.argv[1],sys.argv[2],sys.argv[3],*map(int,sys.argv[4:7]); os.makedirs(O,exist_ok=True)
for f in range(a,b+1,st):
    n='%04d'%f; g=Image.open(f'{R}/{n}.png').convert('RGBA'); s=g.size; ld=lambda m:np.asarray(Image.open(f'{D}/{m}_{n}.png').convert('RGBA').resize(s,Image.LANCZOS),np.float32)/255
    G=np.asarray(g,np.float32)/255; u=ld('under')[...,:3]; x=u*(1-G[...,3:])+G[...,:3]*G[...,3:]; gl=ld('glow')[...,:3]; x=1-(1-x)*(1-np.clip(gl,0,1)); t=ld('text'); x=x*(1-t[...,3:])+t[...,:3]*t[...,3:]
    Image.fromarray((np.clip(x,0,1)*255+.5).astype(np.uint8)).save(f'{O}/{n}.png')
