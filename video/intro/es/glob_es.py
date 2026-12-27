"""Spanish title on the globe: same pictures, same fade, Spanish letters. glob_es.py share"""
import sys,os,numpy as np; from PIL import Image
k=int(sys.argv[1]); G='../globe/'; ld=lambda p:np.asarray(Image.open(p).convert('RGBA'),np.float32)/255
for d,R,O,T in(('op','../f11/out/gopen','copen','te1.png'),('cl','../f11/out/gclose','cclose','te2.png')):
    os.makedirs(O,exist_ok=True); tx=ld(T)
    for f in range(k,151,4):
        n='%04d'%f; g=ld(f'{R}/{n}.png'); rs=lambda p:np.asarray(Image.open(p).convert('RGBA').resize((1920,1080),Image.LANCZOS),np.float32)/255
        u=rs(f'{G}{d}/under_{n}.png')[...,:3]; x=u*(1-g[...,3:])+g[...,:3]*g[...,3:]; x=1-(1-x)*(1-np.clip(rs(f'{G}{d}/glow_{n}.png')[...,:3],0,1)); a=tx[...,3:]*rs(f'{G}{d}/text_{n}.png')[...,3].max(); x=x*(1-a)+tx[...,:3]*a
        Image.fromarray((np.clip(x,0,1)*255+.5).astype(np.uint8)).save(f'{O}/{n}.png')
