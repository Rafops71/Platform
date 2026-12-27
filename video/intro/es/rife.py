"""in-between pictures: rife.py indir first last outdir N share of"""
import cv2,numpy as np,sys,os,onnxruntime as o
from functools import lru_cache
d,a,b,O,N,k,m=sys.argv[1],int(sys.argv[2]),int(sys.argv[3]),sys.argv[4],int(sys.argv[5]),int(sys.argv[6]),int(sys.argv[7]); os.makedirs(O,exist_ok=True)
so=o.SessionOptions(); so.intra_op_num_threads=1; S=o.InferenceSession('../f11/rife/r49.onnx',so,providers=['CPUExecutionProvider']); I=S.get_inputs()
@lru_cache(3)
def im(i): return cv2.imread(f'{d}/{i:04d}.png').astype(np.float32)/255
def t(x): return np.pad(x[...,::-1].transpose(2,0,1)[None],((0,0),(0,0),(0,8),(0,0)),mode='edge').astype(np.float32)
for n in range(k,N,m):
    p=f'{O}/{n:04d}.png'
    if os.path.exists(p): continue
    x=a+n*(b-a)/(N-1); i=min(int(x),b); u=x-i
    r=im(i) if u<.02 or i>=b else im(i+1) if u>.98 else S.run(None,{I[0].name:t(im(i)),I[1].name:t(im(i+1)),I[2].name:np.array([u],np.float32)})[0][0].transpose(1,2,0)[:1080,:,::-1]
    cv2.imwrite(p,(np.clip(r,0,1)*255+.5).astype(np.uint8))
