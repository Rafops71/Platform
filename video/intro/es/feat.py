"""The three app scenes to choose from. feat.py N [test]  - real app pictures laid into the desk stills, slow camera moves, cursor and taps."""
import cv2,json,sys,numpy as np,subprocess,glob,os
from functools import lru_cache
from PIL import Image,ImageDraw,ImageFont
W,H,FPS,SS=1920,1080,24,2; N=int(sys.argv[1]); P=json.load(open('pts.json')); TX=len(glob.glob('s/L_type*.png'))-1; RX=len(glob.glob('s/S_type*.png'))-1
F=ImageFont.truetype('../g3/400-normal.ttf',93)
@lru_cache(12)
def ui(n): return cv2.imread(f'app/scrP8/{n[2:]}.jpg' if n[:2]=='@@' else f's/{n}.png').astype(np.float32)/255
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
# timed to the voice: V = (clip, source from, to, film time). Everything on screen follows those sentences.
R=lambda t:[(-9,t)]
HL=json.load(open('hl.json')); hl=[]
TM=json.load(open('tm.json')) if os.path.exists('tm.json') else None
if N==1:
    # 4 sentences: board, choose, open (with the price), contact.  D3 = extra seconds the longer third sentence needs
    q=TM['app1']; V=[(9,*q['cut'][0],.8),(9,*q['cut'][1],7.9),(9,*q['cut'][2],13.6),(9,*q['cut'][3],q['t4'])]; t4=q['t4']; o=13.6-q['cut'][2][0]; d=t4-23.7; w={k:v+o for k,v in q['w'].items()}
    S=dict(plate='L',T=q['T'],scr={'screen':(1280,[(0,'L_board'),(9.9,'L_chosen'),(11.3,'L_found'),(13.0,'L_hover'),(14.2,'L_detail'),(t4+2.7,'L_type000')],[(0,(900,560)),(8.3,(900,560)),(9.5,b('L_commodity')),(10.2,b('L_commodity')),(11.1,b('L_apply')),(12.0,b('L_apply')),(13.2,off(b('L_row'),-230,0)),(14.4,off(b('L_row'),-230,0)),(15.6,(800,560)),(t4+.3,(800,560)),(t4+1.9,b('L_contact')),(60,b('L_contact'))],[])},
      cap=[(.8,2.85,"Este es el Tablón de operaciones:"),(2.95,7.3,"todas las ofertas y todas las solicitudes, en una sola lista."),(7.9,12.6,"Elija una materia prima y verá solo las publicaciones correspondientes."),(13.6,w['the1']-.05,"Abra una y lea los detalles:"),(w['the1'],w['and']-.08,"la cantidad, el precio, el Incoterm, el origen"),(w['and'],w['end']+.5,"y los documentos que el vendedor ha declarado."),(t4,t4+q['cut'][3][1]-q['cut'][3][0]+.3,"Si el precio y las condiciones le convienen, contacte al vendedor con un solo clic.")])
    hl=[(k,w[k]) for k in('qty','pri','inc','ori','doc')]; HE=w['end']+.6
if N==4:
    q=TM['post']; V4,T4=q['v4'],q['T']; V=[(8,*q['cut'][0],q['a']),(8,*q['cut'][1],q['b']),(4,0,q['l4'],V4),(5,0,q['l5'],q['v5'])]
    S=dict(plate='L',T=T4,scr={'screen':(1280,[(0,lambda t:'@@%04d'%min(int(T4*FPS),max(1,int(t*FPS)+1)))],None,[])},
      cap=[(q['a'],q['b']-.03,"Los miembros publican oportunidades de compra y de venta"),(q['b'],q['b']+q['cut'][1][1]-q['cut'][1][0]+.45,"con los datos clave: materia prima, cantidad, precio, origen e Incoterm."),(V4,V4+q['l4']+.3,"Cada miembro indica su función y declara la documentación disponible."),(q['v5'],q['v5']+q['l5']+.4,"Los demás miembros ven la oportunidad, no la identidad del miembro.")])
    hl=[(k,q['w'][k]) for k in('com','qua','prc','org','itm')]; HE=q['w']['end']+.5; HL=json.load(open('hl4.json'))
if N==2:
    V=[(1,0,1.98,.8),(1,2.42,9.0,5.9),(1,9.65,13.25,14.0),(1,13.85,16.9,19.3)]
    S=dict(plate='D',T=25.3,scr={'screen':(1280,[(0,lambda t:typed('L_type',TX,.9,17,t)),(5.2,'L_sent'),(20.3,'L_mail'),(21.6,'L_answer')],[(0,(760,430)),(3.9,(760,430)),(4.9,b('L_send')),(20.3,b('L_send')),(21.3,off(b('L_mailrow'),20,0)),(22.2,off(b('L_mailrow'),20,0)),(23.2,(900,560))],[]),
      'pscreen':(390,[(0,'S_list0'),(12.9,'S_list'),(14.9,'S_open'),(16.5,lambda t:typed('S_type',RX,16.7,30,t)),(18.9,'S_sent')],None,[(14.6,b('S_row')),(16.2,b('S_reply')),(18.6,b('S_send'))])},
      cap=[(0.8,3.5,"Escriba su pregunta y envíela."),(5.9,8.95,"El Operador examina todas las comunicaciones."),(9.12,13.3,"Ambas partes permanecen en el anonimato hasta la presentación."),(14.0,17.4,"El vendedor recibe su pregunta y escribe una respuesta."),(19.3,22.7,"Y la respuesta llega a su buzón por la misma vía.")])
if N==3:
    V=[(2,0,3.45,.8),(2,4.15,7.3,5.4),(2,7.98,10.1,10.8),(2,11.1,14.1,15.0)]
    S=dict(plate='P',T=19.8,scr={'pscreen':(390,[(0,'B_board'),(5.4,lambda t:'B_scroll%02d'%max(1,round(12*ez(5.3,7.6,t)))),(8.5,'B_detail'),(10.8,lambda t:typed('B_type',TX,11.0,24,t)),(14.0,'B_sent'),(15.6,'B_mail'),(17.0,'B_answer')],None,[(8.2,b('B_row')),(10.5,b('B_contact')),(13.7,b('B_send')),(16.7,b('B_mailrow'))])},
      cap=[(0.8,2.05,"¿Fuera de la oficina?"),(2.15,4.5,"Todo funciona también en su teléfono."),(5.4,8.6,"Recorra las ofertas y abra la que le interese."),(10.8,13.4,"Haga su pregunta, esté donde esté."),(15.0,18.8,"Y cuando llega la respuesta, la lee en el mismo lugar.")])
if N==5:
    V=[]; S=dict(plate='L',T=8.8,scr={'screen':(1280,[(0,'A_home'),(2.2,'A_alerts'),(4.35,'A_chosen'),(6.75,'A_added')],[(0,(700,520)),(.9,(700,520)),(1.9,b('A_bell')),(2.5,b('A_bell')),(3.7,b('A_com')),(4.6,b('A_com')),(5.3,b('A_qual')),(5.75,b('A_qual')),(6.5,b('A_add')),(7.3,b('A_add')),(8.6,(760,560))],[(1.95,b('A_bell')),(4.1,b('A_com')),(6.55,b('A_add'))])},
      cap=[(0.8,2.7,"También puede crear una alerta."),(3.2,7.9,"Elija la materia prima, la calidad si lo desea, y añada la alerta.")])
if N==6:
    V=[]; S=dict(plate='P',T=7.8,scr={'pscreen':(390,[(0,'N_home'),(1.7,lambda t:'N_scroll%02d'%round(12*ez(2.1,3.3,t))),(4.85,'N_mail')],None,[(1.45,b('N_bell'))])},
      cap=[(0.4,3.55,"Cada vez que se publica una oferta o solicitud coincidente,"),(3.7,6.3,"recibe un aviso y un correo electrónico.")])
if N==7:
    V=[]; S=dict(plate='L',T=3.6,scr={'screen':(1280,[(0,'A_list'),(1.5,'A_off')],[(0,(620,560)),(.3,(620,560)),(1.2,b('A_tick')),(2.2,b('A_tick')),(3.4,(520,540))],[(1.3,b('A_tick'))])},
      cap=[(0.4,3.0,"Los correos se pueden desactivar en cualquier momento.")])
pl=plate(S['plate']); PH,PW=pl.shape[:2]; Q=json.load(open(S['plate']+'.json'))
def onplate(q,px,py,uw,uh):
    c=Q[q]; M=cv2.getPerspectiveTransform(np.float32([[0,0],[uw,0],[uw,uh],[0,uh]]),np.float32([[c[k][0]*PW,c[k][1]*PH] for k in('01','11','10','00')])); v=M@np.array([px,py,1.]); return v[0]/v[2]/PW,v[1]/v[2]/PH
def fr(q,px,py,uw,uh,width): x,y=onplate(q,px,py,uw,uh); return (x,y,width)
if N==4:
    f=lambda x,y,w:fr('screen',x,y,1280,800,w); S['cam']=[(0,(.5,.5,1.)),(.5,(.5,.5,1.)),(2.0,f(560,440,.50)),(3.2,f(560,440,.50)),(4.9,f(640,392,.64)),(6.7,f(640,395,.635)),(7.4,f(640,560,.635)),(V4-.9,f(640,560,.625)),(V4+.9,f(560,330,.46)),(V4+1.6,f(560,340,.46)),(V4+2.7,f(560,300,.48)),(V4+4.2,f(560,440,.52)),(V4+5.0,f(640,400,.66)),(V4+6.6,f(640,320,.60)),(T4,f(640,330,.55))]
if N==1:
    f=lambda x,y,w:fr('screen',x,y,1280,800,w); S['cam']=[(0,(.5,.5,1.)),(1.2,(.5,.5,1.)),(4.6,f(640,330,.60)),(8.0,f(640,330,.59)),(13.9,f(640,330,.58)),(15.9,f(640,225,.36)),(t4+2.6,f(640,225,.345)),(t4+4.1,f(640,215,.36)),(60.,f(640,215,.355))]
if N==2:
    f=lambda x,y,w:fr('screen',x,y,1280,800,w); g=lambda x,y,w:fr('pscreen',x,y,390,844,w); D={'La':f(640,190,.33),'Pa':g(195,330,.34),'Pb':g(195,250,.31),'Lb':f(760,300,.40)}
    W0=(.5,.5,1.); S['cam']=[(0,f(640,230,.36)),(4.2,D['La']),(7.2,f(640,190,.34)),(9.4,W0),(11.6,W0),(13.5,D['Pa']),(18.9,D['Pb']),(19.5,D['Pb']),(21.3,D['Lb']),(24.2,f(760,290,.39)),(26.2,W0)]
if N==5:
    f=lambda x,y,w:fr('screen',x,y,1280,800,w); S['cam']=[(0,f(640,330,.62)),(1.2,f(640,330,.62)),(3.4,f(640,290,.50)),(5.6,f(640,290,.49)),(6.9,f(640,268,.60)),(8.8,f(640,272,.58))]
if N==6:
    g=lambda x,y,w:fr('pscreen',x,y,390,844,w); S['cam']=[(0,g(195,260,.60)),(1.6,g(195,260,.58)),(3.3,g(195,265,.55)),(7.8,g(195,250,.49))]
if N==7:
    f=lambda x,y,w:fr('screen',x,y,1280,800,w); S['cam']=[(0,f(560,420,.44)),(3.6,f(520,430,.40))]
if N==3:
    g=lambda x,y,w:fr('pscreen',x,y,390,844,w); S['cam']=[(0,(.5,.5,1.)),(1.5,(.5,.5,1.)),(4.8,g(195,400,.64)),(7.6,g(195,400,.62)),(9.2,g(195,250,.52)),(14.2,g(195,210,.48)),(15.8,g(195,280,.52)),(21.,g(195,270,.46))]
def frame(f):
    t=f/FPS; cx,cy,w=path(S['cam'],t); h=w*(PW*H/W)/PH; cx=min(1-w/2,max(w/2,cx)); cy=min(1-h/2,max(h/2,cy)); s=W*SS/(w*PW); A=np.array([[s,0,-(cx-w/2)*PW*s],[0,s,-(cy-h/2)*PH*s],[0,0,1.]])
    out=cv2.warpPerspective(pl,A,(W*SS,H*SS),flags=cv2.INTER_CUBIC if s>1 else cv2.INTER_AREA)
    for q,(uw,st,cur,taps) in S['scr'].items():
        im=ui(pick(st,t)); k=im.shape[1]/uw
        if cur or taps: im=im.copy()
        if q=='screen':
            for n_,(z,t1) in enumerate(hl):      # a soft marker on the words being spoken
                t2=hl[n_+1][1]+.1 if n_+1<len(hl) else HE; al=min(1,(t-t1)/.25,(t2-t)/.25)
                if al>0: x,y,ww,hh=[int(v*k) for v in HL[z]]; im=im.copy() if not (cur or taps) else im; pd=int(4*k); m=np.zeros(im.shape[:2],np.float32); cv2.rectangle(m,(x-pd,y-pd//2),(x+ww+pd,y+hh+pd//2),1,-1); m=cv2.GaussianBlur(m,(0,0),1.2*k)[...,None]*al; im=im*(1-m*(1-np.array([.45,.88,1.],np.float32)))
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
    im=Image.new('RGBA',(W*2,H*2)); w=F.getlength(t); y=1925; m=Image.new('L',im.size); ImageDraw.Draw(m).rounded_rectangle((W-w/2-75,y-82,W+w/2+75,y+82),82,fill=235); im.paste((246,250,254,255),(0,0),m); ImageDraw.Draw(im).text((W,y),t,font=F,fill=(16,32,68,255),anchor='mm'); a=np.asarray(im.resize((W,H),Image.LANCZOS)).astype(np.float32)/255; return a[...,[2,1,0,3]]
if __name__=='__main__':
    n=int(S['T']*FPS)
    if len(sys.argv)>2: X=[frame(int(i)) for i in np.linspace(4,n-6,12)]; cv2.imwrite(f'x{N}.png',np.vstack([np.hstack([cv2.resize(X[r*3+c],(640,360),interpolation=cv2.INTER_AREA) for c in range(3)]) for r in range(4)])); sys.exit()
    p=subprocess.Popen(f'ffmpeg -v error -y -f rawvideo -pix_fmt bgr24 -s {W}x{H} -r {FPS} -i - -c:v libx264 -preset medium -crf 12 -pix_fmt yuv420p pic{N}.mp4'.split(),stdin=subprocess.PIPE)
    for f in range(n): p.stdin.write(frame(f).tobytes())
    p.stdin.close(); p.wait(); print(N,'done')
    import re
    lufs=lambda fn:float(re.findall(r'I:\s+(-?[\d.]+)',subprocess.run(['ffmpeg','-i',fn,'-af','ebur128','-f','null','-'],capture_output=True,text=True).stderr)[-1])
    T=S['T']; sys.exit()
    for i,(_,a,e,t) in enumerate(V): g+=f'[1]atrim={a}:{e},asetpts=PTS-STARTPTS,aresample=48000,aformat=channel_layouts=stereo,afade=t=in:d=0.03,afade=t=out:st={e-a-.06:.2f}:d=0.06,volume={gn:.1f}dB,adelay={int(t*1000)}:all=1[a{i}];'
    g+=''.join(f'[a{i}]' for i in range(len(V)))+f"amix={len(V)}:normalize=0,apad,asplit[v1][k1];[2]atrim=57:{57+T},asetpts=PTS-STARTPTS,loudnorm=I=-24:TP=-3:LRA=14,aresample=48000[m];[m][k1]sidechaincompress=threshold=0.02:ratio=3:attack=120:release=700[mm];[v1][mm]amix=2:normalize=0,afade=t=in:d=0.5,afade=t=out:st={T-1.5}:d=1.5,alimiter=limit=0.89:level=0,aresample=48000[a]"
    subprocess.run(['ffmpeg','-v','error','-y','-i',f'pic{N}.mp4','-i',vf,'-i',glob.glob('/root/.claude/uploads/*/8779d5d7*.mp3')[0],'-filter_complex',g,'-map','0:v','-map','[a]','-t',str(T),'-c:v','copy','-c:a','aac','-b:a','192k','-movflags','+faststart',f'app-voice-{N}.mp4'],check=True); print('sound',N)
