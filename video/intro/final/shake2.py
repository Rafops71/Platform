"""Slow the handshake 1.86x with RIFE 4.9 (in-between pictures)."""
import cv2,numpy as np,subprocess,sys,onnxruntime as o
from functools import lru_cache
S=o.InferenceSession('rife/r49.onnx',providers=['CPUExecutionProvider']); I=S.get_inputs()
if len(sys.argv)<2: print([(i.name,i.shape,i.type) for i in I])
@lru_cache(3)
def im(i): return cv2.imread(f'hand/{i:04d}.png').astype(np.float32)/255
def t(a): return np.pad(a[...,::-1].transpose(2,0,1)[None],((0,0),(0,0),(0,44),(0,0)),mode='edge').astype(np.float32)
def at(p):
    i=int(p); u=p-i
    if i>=96: return im(96)
    if u<.02: return im(i)
    r=S.run(None,{I[0].name:t(im(i)),I[1].name:t(im(i+1)),I[2].name:np.array([u],np.float32)})[0]; return r[0].transpose(1,2,0)[:1108,:,::-1]
if len(sys.argv)<2:
    import time; q=time.time(); T=[at(6+k/1.86) for k in range(18,24)]; print(time.time()-q); L=[cv2.resize(x,(960,554),interpolation=cv2.INTER_AREA) for x in T]; cv2.imwrite('sh.png',np.vstack([np.hstack(L[j:j+2]) for j in(0,2,4)])*255); sys.exit()
p=subprocess.Popen(['ffmpeg','-v','error','-y','-f','rawvideo','-pix_fmt','bgr24','-s','1920x1108','-r','24','-i','-','-vf',"crop=1920:1080,curves=all='0/0.035 0.5/0.52 1/0.97',eq=saturation=0.88,unsharp=5:5:0.35,format=yuv420p",'-c:v','libx264','-crf','10','shake11.mp4'],stdin=subprocess.PIPE)
for k in range(168): p.stdin.write((np.clip(at(min(96,6+k/1.86)),0,1)*255+.5).astype(np.uint8).tobytes())
p.stdin.close(); p.wait(); print('done')
