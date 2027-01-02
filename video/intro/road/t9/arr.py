"""The arrival: the crane lowers the container onto the trailer. Layers cut from one still; real speed, about 0.7 m/s slowing down."""
import cv2,numpy as np,sys,subprocess,math
A=cv2.imread('m3/arr.png').astype(np.float32); H,W=A.shape[:2]; SH=80; SS=4
def poly(ps,ox,oy,k,base=None):
    m=np.zeros((H*SS,W*SS),np.uint8) if base is None else base
    cv2.fillPoly(m,[np.array([[(ox+x/k)*SS,(oy+y/k)*SS] for x,y in ps],np.int32)],255); return m
def line(m,a,b,w): cv2.line(m,*[tuple(int(v) for v in((430+x/3)*SS,(y/3)*SS)) for x,y in(a,b)],255,int(w*SS))
dn=lambda m:cv2.resize(m,(W,H),interpolation=cv2.INTER_AREA).astype(np.float32)/255
# --- crane, spreader, container
m=poly([(444,364),(846,345),(847,342.5),(856.5,342.5),(857.5,346),(913,354),(914,356),(916.8,519),(857,520),(845,519.5),(443,512.5)],0,0,1)
for p in ([(65,940),(130,900),(128,870),(150,862),(165,900),(580,865),(585,800),(600,775),(640,770),(645,730),(680,705),(715,725),(718,765),(750,765),(765,800),(850,830),(1215,812),(1210,750),(1250,745),(1258,810),(1310,825),(1308,785),(1355,783),(1362,820),(1400,840),(1430,880),(1442,945),(1425,968),(1280,955),(1040,965),(340,1010),(325,1042),(180,1012),(72,1010)],
 [(690,550),(740,540),(800,560),(830,570),(850,590),(800,640),(790,740),(765,790),(745,780),(740,700),(690,690)],[(790,745),(855,760),(855,830),(765,800)],
 [(515,490),(530,455),(543,455),(548,485),(630,468),(630,430),(690,395),(720,392),(740,410),(760,402),(790,402),(800,450),(850,455),(850,490),(905,520),(910,565),(895,578),(760,530),(740,540),(620,570),(570,570),(515,550)]): poly(p,430,0,3,m)
for a,b,w in (((563,565),(640,765),2.6),((575,570),(590,660),1.6),((628,460),(685,705),3),((850,565),(760,760),2.4),((760,760),(750,850),2),((73,1005),(73,1100),1.8),((320,1040),(320,1090),1.6),((1268,905),(1268,1032),2),((1430,965),(1438,1070),3),((569,-9),(563,490),2),((618,-9),(613,450),2),((661,-9),(661,430),2),((805,-9),(799,410),2),((829,-9),(820,455),2),((883,-9),(876,495),2)): line(m,a,b,w)
m0=m.copy(); [line(m0,a,b,w) for a,b,w in(((592,655),(245,895),3),((588,670),(692,692),3),((845,632),(1200,790),3))]; mAll=dn(m0); mA=dn(m); mAh=cv2.GaussianBlur(mA,(0,0),.5)
# --- truck with its shadow on the ground
c=[(900+x/4,340+y/4) for x,y in((255,58),(300,62),(590,108),(830,188),(960,238),(955,232),(958,212),(1020,212),(1022,255),(1010,265),(1012,298),(1038,315),(1040,350),(1027,365),(1052,560),(1062,600),(1065,700),(1078,730),(1080,800),(1060,820),(1070,850),(1080,1000),(1065,1035))]
t=c+[(1180,606),(1200,640),(1185,660),(280,660),(290,612),(326,580),(326,533.5),(690,536.5),(782,537),(815,537),(850,541),(905,541),(918,539),(926,546),(952,547),(951,538),(950.5,418),(955,414),(957,387),(972,385),(963,374)]
T=poly([(x,y) for x,y in t],0,0,1); mT=dn(T)
soft=np.ones((H,W),np.float32); yy,xx=np.mgrid[0:H,0:W].astype(np.float32)
g=np.clip((660-yy)/30,0,1)*np.clip((xx-285)/35,0,1)*np.clip((1198-xx)/22,0,1); mT=np.where(yy>606,np.minimum(mT,g),mT); mT=np.where((xx<327)|(xx>1170),np.minimum(mT,g),mT); mTh=cv2.GaussianBlur(mT,(0,0),.5)
# --- truck picture: plate and badge cleaned
TR=A.copy(); q=np.zeros((H,W),np.uint8); cv2.rectangle(q,(1139,592),(1155,598),255,-1); cv2.rectangle(q,(1120,491),(1163,502),255,-1); TR=cv2.inpaint(TR.astype(np.uint8),q,3,cv2.INPAINT_TELEA).astype(np.float32); cv2.rectangle(TR,(1139,592),(1154,597),(70,160,190),-1)
# --- background without crane and truck
B=A.copy()
def fill(mask,src):  B[:]=B*(1-mask[...,None])+src*mask[...,None]
grow=cv2.dilate((mAll>.01).astype(np.uint8),np.ones((9,9),np.uint8)); S=B.copy(); Y,X=np.mgrid[0:H,0:W].astype(np.float32)
sl=np.interp(Y[:,0],[70,125,180,235,290],[.37,.29,.24,.17,.05])[:,None]
# left stack continues to its edge (x 668), sky above its slope
xs=np.minimum(X,600-((X-600)%40)); xs=np.where(X>600,xs,X); L=cv2.remap(A,xs.astype(np.float32),(Y-(X-xs)*sl).astype(np.float32),cv2.INTER_LINEAR); stackL=(X>528)&(X<=668)&(Y>70+(X-557)*.37)&(Y<310)
sky=cv2.inpaint(A.astype(np.uint8),cv2.dilate(((mAll>.01)&(Y<190)).astype(np.uint8),np.ones((9,9),np.uint8)),4,cv2.INPAINT_TELEA).astype(np.float32)
gap=(X>668)&(X<712)&(Y>150); kk=np.ones((7,7),np.uint8); Cn=cv2.inpaint(A.astype(np.uint8),cv2.dilate((mAll>.02).astype(np.uint8),kk),3,cv2.INPAINT_TELEA).astype(np.float32)
R=cv2.remap(Cn,np.where(X<712,712+(X-712)%32,X).astype(np.float32),np.where(Y>268,Y-50*np.ceil((Y-268)/50),Y).astype(np.float32),cv2.INTER_LINEAR); right=(X>=668)&(Y>np.where(X<745,150,143+(X-745)*.37))&(X<826); right2=(X>=826)&(Y>262)
hl=298+(X-430)*.18; D=cv2.remap(A,(432+(X-432)%78).astype(np.float32),np.clip(Y-hl+297,262,297).astype(np.float32),cv2.INTER_LINEAR)
# below the stacks: ship's side and deck
col=A[:,425:440].mean(1); hull=np.repeat(col[:,None],W,1); w=np.clip((X-445)/480,0,1)[...,None]; colr=A[:,919:938].mean(1); hull=hull*(1-w)+np.repeat(colr[:,None],W,1)*w
n=np.random.default_rng(1).normal(0,1,(H,W)).astype(np.float32); n=cv2.GaussianBlur(n,(0,0),.8)*3.2; hull+=n[...,None]
F=sky.copy(); F[stackL]=L[stackL]; F[right]=R[right]; F[right2]=Cn[right2]; dk=(Y>hl-20)&(X<1000)&((X<668)|(Y>hl-16)); F[dk]=D[dk]; low=Y>hl; F[low]=hull[low]
B[grow>0]=F[grow>0]
# hull behind the cab and behind the old rear end of the trailer
b0=B.copy(); xc=np.where((X>948)&(X<1060),2*948-X+0,X); xc=np.where(xc<920,920+(920-xc)%28,xc); cabfill=cv2.remap(b0,xc.astype(np.float32),Y,cv2.INTER_LINEAR); z=(X>=946)&(X<1060)&(Y>340)&(Y<548)&(cv2.dilate((mT>.02).astype(np.uint8),np.ones((5,5),np.uint8))>0); B[z]=cabfill[z]; z&=Y>392; B[z]=hull[z]
low2=(cv2.dilate((mT>.02).astype(np.uint8),np.ones((5,5),np.uint8))>0)&(Y>=524)&(X<1060); xl=270-((X-270)%44); xl=np.where(((X-270)//44)%2==0,272+((X-270)%44),316-((X-270)%44)); lf=cv2.remap(b0,xl.astype(np.float32),Y,cv2.INTER_LINEAR); ga=np.clip((655-Y)/28,0,1)*low2; hl2=low2&(X>800)&(Y<546); lf[hl2]=hull[hl2]; ga=cv2.GaussianBlur(ga.astype(np.float32),(0,0),1.2); ga=np.where(low2&(Y<600),1,ga)[...,None]; B=B*(1-ga)+lf*ga
# --- containers behind the crane, rebuilt one by one from clean faces in the same picture
zz=lambda q:np.float32([[520+x/3,120+y/3] for x,y in q])
def face(src,dst,mean=None,img=A):
    global B
    sq=np.float32(src); dq=zz(dst); P=cv2.getPerspectiveTransform(sq,dq); w=cv2.warpPerspective(img.astype(np.float32),P,(W,H),flags=cv2.INTER_LINEAR,borderMode=cv2.BORDER_REPLICATE)
    m=dn(poly(dq,0,0,1)); ins=m>.95; cur=np.median(w[ins],0); 
    if mean is not None: w=w*(np.float32(mean)/np.maximum(cur,1))
    m=cv2.GaussianBlur(m,(0,0),.45)[...,None]; B=B*(1-m)+np.clip(w,0,255)*m
def med(x0,x1,y0,y1): return np.median(A[y0:y1,x0:x1].reshape(-1,3),0)
# deck strip under the stacks, fitted between the stacks and the hull
top=np.where(X<668,np.interp(X,[440,528,668],[284,289,298]),np.where(X<826,np.interp(X,[668,745,826],[323,321,334]),np.interp(X,[826,940],[352,366]))).astype(np.float32); hl=298+(X-430)*.18
sy=262+np.clip((Y-top)/np.maximum(hl-top,6),0,1)*34; sx=432+np.abs(((X-432)%156)-78); DK=cv2.remap(A,sx.astype(np.float32),sy.astype(np.float32),cv2.INTER_LINEAR)*.8
dm=np.clip(Y-top+1,0,1)*np.clip(hl-Y+.5,0,1)*((X>530)&(X<915)); B=B*(1-dm[...,None])+DK*dm[...,None]
# big clean side faces (front stack): green and blue, grey
fg=[(386,68),(526,108),(526,154),(386,133)]; fb=[(386,8),(526,57),(526,104),(386,63)]; fy=[(386,202),(526,216),(526,272),(386,252)]
mg=med(560,600,135,165); my=med(560,600,188,215); mb=med(560,600,240,275); rg=med(752,790,246,258); rb=med(755,815,205,222)
L=445
face(fg,[(112,24),(L,97),(L,243),(112,172)],mg); face(fy,[(112,180),(L,247),(L,386),(112,334)],my); face(fb,[(112,342),(L,390),(L,534),(112,508)],mb)
face(fg,[(682,352),(912,411),(912,523),(682,478)],rg); face(fg,[(682,484),(912,529),(912,642),(682,602)],rg*.9); face(fb,[(682,212),(912,286),(912,405),(682,346)],rb)
# door ends: red ones and blue ones from the stacks further back
dr=[(848,209),(878,207),(878,236),(848,238)]; db=[(721,239),(741,238),(741,276),(721,277)]; r0=med(850,908,210,235)
for x0,x1 in((445,560),(563,679)):
    for (t0,t1),sr,mn in(((80,206),dr,med(722,742,150,165)),((212,345),db,None),((352,478),db,None),((484,604),db,med(722,740,245,272)*.85)):
        k=(679-x0)/234*12; k2=(679-x1)/234*12; face(sr,[(x0,t0+k),(x1,t0+k2),(x1,t1+k2*.4),(x0,t1+k*.4)],mn)
for i,(t0,t1) in enumerate(((358,474),(480,594),(600,710))):
    for x0,x1 in((980,1075),(1079,1171)): face(dr,[(x0,t0),(x1,t0-3),(x1,t1-2),(x0,t1)],r0*(.62-.06*i))
    face([(829,212),(843,212),(843,244),(829,245)],[(918,t0+32),(976,t0+30),(976,t1+22),(918,t1+24)],med(829,844,212,244)*(.8-.08*i))
face([(918,284),(935,287),(935,312),(918,310)],[(1172,480),(1200,490),(1200,600),(1172,592)],med(920,935,288,310)); face([(918,325),(938,328),(938,352),(918,350)],[(1172,598),(1200,604),(1200,706),(1172,702)],med(920,938,328,350))
# --- truck moved to where the container will land
cv2.imwrite('t9/plate.png',B); M=np.float32([[1,0,SH],[0,1,0]]); TR2=cv2.warpAffine(TR,M,(W,H)); mT2=cv2.warpAffine(mTh,M,(W,H))
fr=mT2[...,None]; BG=B*(1-fr)+TR2*fr
# trailer neck that carries the front of the container, over the tractor wheels
nk=poly([(768,537.5),(914,538.5),(914,544),(880,547),(768,551)],0,0,1); nk=cv2.GaussianBlur(dn(nk),(0,0),.5); tone=np.clip((551-Y)/13,0,1)[...,None]; nc=np.float32([38,52,62])*(1-tone)+np.float32([150,178,196])*tone; nc+=n[...,None]; BG=BG*(1-nk[...,None])+nc*nk[...,None]
fm=cv2.GaussianBlur(dn(poly([(408,535.3),(770,538),(914,538.8),(914,545),(770,552),(408,545)],0,0,1)),(0,0),.5)
CR=A.copy(); 
for i in range(3): CR[i]=CR[3]
cb=np.zeros((H*SS,W*SS),np.uint8)
for p,q,w in (((569,-9),(563,385),9),((618,-9),(613,375),9),((661,-9),(661,380),9),((805,-9),(799,395),9),((829,-9),(820,395),9),((883,-9),(876,455),9)): line(cb,p,q,w)
cbm=(dn(cb)>.05)&(Y<np.interp(X,[600,625,640,655,690,712,724,735],[132,126,122,126,132,134,150,152])); CR[cbm]=np.float32([62,64,66])
mC=dn(poly([(444,364),(846,345),(847,342.5),(856.5,342.5),(857.5,346),(913,354),(914,356),(916.8,519),(857,520),(845,519.5),(443,512.5)],0,0,1)); mCh=cv2.GaussianBlur(mC,(0,0),.5); mK=cv2.GaussianBlur(mA*(1-cv2.dilate(mC,np.ones((3,3)))),(0,0),.5); DK_=27.
bm=cv2.BORDER_REPLICATE; LAND=20.5; UP=118.; N=97; FPS=24
OW,OH=1920,1080
def frame(f):
    t=f/FPS; u=min(t/3.35,1); e=1-(1-u)**1.9 if u<1 else 1; d=-UP+(UP+LAND)*e; sw=.9*(1-e)*math.sin(t*1.7+.6)
    M=np.float32([[1,0,sw],[0,1,d]]); c=cv2.warpAffine(CR,M,(W,H),flags=cv2.INTER_CUBIC,borderMode=bm); ac=cv2.warpAffine(mCh,M,(W,H),flags=cv2.INTER_LINEAR)
    M2=np.float32([[1,0,sw],[0,1,d+DK_]]); c2=cv2.warpAffine(CR,M2,(W,H),flags=cv2.INTER_CUBIC,borderMode=bm); ak=cv2.warpAffine(mK,M2,(W,H),flags=cv2.INTER_LINEAR,borderMode=bm)
    gapy=max(LAND-d,0); s=max(0,1-gapy/70)*.45; bg=BG.copy(); sh=cv2.GaussianBlur(dn(poly([(450,536),(914,538),(914,552),(450,550)],0,0,1)),(0,0),2+gapy*.08)*s; bg*=(1-sh[...,None]); dip=.9*max(0,1-gapy/1.) 
    o=bg*(1-ak[...,None])+c2*ak[...,None]; o=o*(1-ac[...,None])+c*ac[...,None]; o=o*(1-fm[...,None])+bg*fm[...,None]
    z=(OW/W)*(1.015+.03*(f/N)); cx,cy=668,372; G=np.float32([[z,0,OW/2-z*(cx-28*(1-0))],[0,z,OH/2-z*(cy-10)]]); G[0,2]=min(0,max(OW-z*W,G[0,2])); G[1,2]=min(0,max(OH-z*H,G[1,2]))
    return np.clip(cv2.warpAffine(o,G,(OW,OH),flags=cv2.INTER_LANCZOS4),0,255).astype(np.uint8)
if sys.argv[1]=='test': cv2.imwrite('t9/a_test.png',np.vstack([cv2.resize(frame(i),(1280,720),interpolation=cv2.INTER_AREA) for i in(0,40,96)]))
else:
    p=subprocess.Popen(['ffmpeg','-v','error','-y','-f','rawvideo','-pix_fmt','bgr24','-s',f'{OW}x{OH}','-r','24','-i','-','-threads','1','-crf','14','-pix_fmt','yuv420p','t9/arrival-2.mp4'],stdin=subprocess.PIPE)
    for f in range(N): p.stdin.write(frame(f).tobytes())
    p.stdin.close(); p.wait()
