"""The three app scenes to choose from. feat.py N [test]  - real app pictures laid into the desk stills, slow camera moves, cursor and taps."""
import cv2,json,sys,numpy as np,subprocess,glob,os
from functools import lru_cache
from PIL import Image,ImageDraw,ImageFont
W,H,FPS,SS=1280,720,24,2; N=int(sys.argv[1]); P=json.load(open('pts.json')); TX=len(glob.glob('s/L_type*.png'))-1; RX=len(glob.glob('s/S_type*.png'))-1
F=ImageFont.truetype('../g3/400-normal.ttf',62)
@lru_cache(12)
def ui(n): return cv2.imread(f's/{n}.png').astype(np.float32)/255
@lru_cache(4)
def plate(n): return cv2.imread(f'{n}.png').astype(np.float32)/255
def ez(a,b,t): x=min(1,max(0,(t-a)/(b-a))); return x*x*x*(x*(6*x-15)+10)
def typed(pre,n,t0,cps,t): return f'{pre}{int(min(n,max(0,(t-t0)*cps))):03d}'
def pick(L,t):
    r=L[0][1]
    for a,s in L:
        if t>=a: r=s
    return r(t) if callable(r) else r
def path(K,t):
    for (a,p),(b,q) in zip(K,K[1:]):
        if t<b: u=ez(a,b,t); return [p[i]+(q[i]-p[i])*u for i in range(len(p))]
    return K[-1][1]
def arrow(im,x,y,k):
    p=np.array([[2,1],[2,23],[7.5,18],[11,27],[15,25.3],[11.4,16.6],[19,16.2]])*k+[x*k,y*k]; q=(p*16).astype(np.int32); cv2.fillPoly(im,[q],(.07,.07,.07),cv2.LINE_AA,4); cv2.polylines(im,[q],True,(1,1,1),int(1.6*k),cv2.LINE_AA,4)
def tap(im,x,y,k,u):
    if not 0<u<1: return
    o=im.copy(); cv2.circle(o,(int(x*k),int(y*k)),int((14+16*u)*k),(.75,.55,.35),-1,cv2.LINE_AA); a=.38*(1-u); im[:]=im*(1-a)+o*a
b=lambda n:P[n]
off=lambda p,x=0,y=0:[p[0]+x,p[1]+y]
# each scene: plate, length, screens {quad:(ui px width, states, cursor path, taps)}, camera keys (t,(cx,cy,width) in plate fractions), captions
if N==1:
    S=dict(plate='L',T=10.5,scr={'screen':(1280,[(0,'L_board'),(2.3,'L_chosen'),(3.3,'L_found'),(4.6,'L_hover'),(5.2,'L_detail')],[(0,(900,560)),(1.2,(900,560)),(2.1,b('L_commodity')),(2.5,b('L_commodity')),(3.1,b('L_apply')),(3.7,b('L_apply')),(4.7,off(b('L_row'),-230,0)),(5.6,off(b('L_row'),-230,0)),(8.2,(700,520)),(9.6,b('L_contact'))],[])},
      cam=[(0,(.5,.5,1.)),(.6,(.5,.5,1.)),(2.4,(.47,.36,.62)),(4.4,(.46,.37,.56)),(6.6,(.505,.205,.38)),(10.5,(.505,.205,.35))],cap=[(.3,4.4,"Choose a commodity and read the offers."),(5.,10.2,"Open the one that fits and see the details.")])
if N==2:
    S=dict(plate='D',T=14.5,scr={'screen':(1280,[(0,lambda t:typed('L_type',TX,.5,19,t)),(4.1,'L_sent'),(10.4,'L_mail'),(11.6,'L_answer')],[(0,(760,430)),(3.0,(760,430)),(3.8,b('L_send')),(10.4,b('L_send')),(11.4,off(b('L_mailrow'),20,0)),(12.2,off(b('L_mailrow'),20,0)),(13.4,(900,560))],[]),
      'pscreen':(390,[(0,'S_list0'),(4.9,'S_list'),(5.9,'S_open'),(7.0,lambda t:typed('S_type',RX,7.3,26,t)),(9.9,'S_sent')],None,[(5.6,b('S_row')),(6.75,b('S_reply')),(9.65,b('S_send'))])},
      cam=[(0,'La'),(3.9,'La'),(5.2,'Pa'),(9.9,'Pb'),(11.2,'Lb'),(13.4,'Lb'),(14.5,'Lb')],cap=[(.3,4.6,"Ask the seller a question."),(5.0,9.9,"The Operator passes it on, and the seller replies."),(10.5,14.2,"The answer comes back the same way.")])
if N==3:
    n=12; S=dict(plate='P',T=12.5,scr={'pscreen':(390,[(0,'B_board'),(.7,lambda t:'B_scroll%02d'%max(1,round(12*ez(.6,2.2,t)))),(3.4,'B_detail'),(6.0,lambda t:typed('B_type',TX,6.3,30,t)),(8.9,'B_sent'),(10.0,'B_mail'),(11.0,'B_answer')],None,[(3.1,b('B_row')),(5.7,b('B_contact')),(8.6,b('B_send')),(10.75,b('B_mailrow'))])},
      cam=None,cap=[(.3,3.3,"Read the offers."),(3.6,5.9,"Open the one you like."),(6.1,9.6,"Ask your question."),(9.9,12.3,"And read the answer.")])
pl=plate(S['plate']); PH,PW=pl.shape[:2]; Q=json.load(open(S['plate']+'.json'))
def onplate(q,px,py,uw,uh):
    c=Q[q]; M=cv2.getPerspectiveTransform(np.float32([[0,0],[uw,0],[uw,uh],[0,uh]]),np.float32([[c[k][0]*PW,c[k][1]*PH] for k in('01','11','10','00')])); v=M@np.array([px,py,1.]); return v[0]/v[2]/PW,v[1]/v[2]/PH
def fr(q,px,py,uw,uh,width): x,y=onplate(q,px,py,uw,uh); return (x,y,width)
if N==1:
    f=lambda x,y,w:fr('screen',x,y,1280,800,w); S['cam']=[(0,(.5,.5,1.)),(.6,(.5,.5,1.)),(2.4,f(560,330,.60)),(4.4,f(560,350,.56)),(6.6,f(640,215,.36)),(10.5,f(640,215,.335))]
if N==2:
    f=lambda x,y,w:fr('screen',x,y,1280,800,w); g=lambda x,y,w:fr('pscreen',x,y,390,844,w); D={'La':f(640,190,.33),'Pa':g(195,330,.34),'Pb':g(195,250,.31),'Lb':f(760,300,.40)}
    S['cam']=[(0,f(640,250,.40)),(2.6,D['La']),(3.9,D['La']),(5.2,D['Pa']),(9.9,D['Pb']),(11.2,D['Lb']),(14.5,(.5,.5,1.))]; S['cam'][-1:]=[(12.9,f(760,290,.38)),(14.5,(.5,.5,1.))]
if N==3:
    g=lambda x,y,w:fr('pscreen',x,y,390,844,w); S['cam']=[(0,(.5,.5,1.)),(2.4,g(195,400,.62)),(3.6,g(195,250,.52)),(9.2,g(195,210,.48)),(10.4,g(195,280,.52)),(12.5,g(195,280,.47))]
def frame(f):
    t=f/FPS; cx,cy,w=path(S['cam'],t); h=w*(PW*H/W)/PH; cx=min(1-w/2,max(w/2,cx)); cy=min(1-h/2,max(h/2,cy)); s=W*SS/(w*PW); A=np.array([[s,0,-(cx-w/2)*PW*s],[0,s,-(cy-h/2)*PH*s],[0,0,1.]])
    out=cv2.warpPerspective(pl,A,(W*SS,H*SS),flags=cv2.INTER_CUBIC if s>1 else cv2.INTER_AREA)
    for q,(uw,st,cur,taps) in S['scr'].items():
        im=ui(pick(st,t)); k=im.shape[1]/uw
        if cur or taps: im=im.copy()
        if cur: arrow(im,*path(cur,t),k)
        for a,p in taps: tap(im,*p,k,(t-a)/.29)
        uh,uww=im.shape[:2]; c=Q[q]; M=A@cv2.getPerspectiveTransform(np.float32([[0,0],[uww,0],[uww,uh],[0,uh]]),np.float32([[c[z][0]*PW,c[z][1]*PH] for z in('01','11','10','00')]))
        zz=np.linalg.norm(cv2.perspectiveTransform(np.float32([[[0,0],[uww,0]]]),M)[0][1]-cv2.perspectiveTransform(np.float32([[[0,0],[uww,0]]]),M)[0][0])/uww
        if zz<.75: im=cv2.GaussianBlur(im,(0,0),.42/zz)
        g=cv2.warpPerspective(im,M,(W*SS,H*SS),flags=cv2.INTER_CUBIC,borderMode=cv2.BORDER_CONSTANT,borderValue=(1,1,1)); out=out*np.clip(g,0,1)**.95
    o=cv2.resize(out,(W,H),interpolation=cv2.INTER_AREA); o=np.clip(o,0,1)
    for a,b_,tx in S['cap']:
        al=min(1,(t-a)/.2,(b_-t)/.2)
        if al>0: c=cap(tx); o=o*(1-c[...,3:]*al)+c[...,:3]*c[...,3:]*al
    return (o*255+.5).astype(np.uint8)
@lru_cache(8)
def cap(t):
    im=Image.new('RGBA',(W*2,H*2)); w=F.getlength(t); y=1283; m=Image.new('L',im.size); ImageDraw.Draw(m).rounded_rectangle((W-w/2-50,y-55,W+w/2+50,y+55),55,fill=235); im.paste((246,250,254,255),(0,0),m); ImageDraw.Draw(im).text((W,y),t,font=F,fill=(16,32,68,255),anchor='mm'); a=np.asarray(im.resize((W,H),Image.LANCZOS)).astype(np.float32)/255; return a[...,[2,1,0,3]]
if __name__=='__main__':
    n=int(S['T']*FPS)
    if len(sys.argv)>2: X=[frame(int(i)) for i in np.linspace(4,n-6,12)]; cv2.imwrite(f'x{N}.png',np.vstack([np.hstack([cv2.resize(X[r*3+c],(640,360),interpolation=cv2.INTER_AREA) for c in range(3)]) for r in range(4)])); sys.exit()
    p=subprocess.Popen(f'ffmpeg -v error -y -f rawvideo -pix_fmt bgr24 -s {W}x{H} -r {FPS} -i - -c:v libx264 -crf 15 -pix_fmt yuv420p -movflags +faststart app-scene-{N}.mp4'.split(),stdin=subprocess.PIPE)
    for f in range(n): p.stdin.write(frame(f).tobytes())
    p.stdin.close(); p.wait(); print(N,'done')
