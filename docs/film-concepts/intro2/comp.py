import sys,numpy as np
from PIL import Image,ImageDraw,ImageFont,ImageFilter
Q=sys.argv[1] if len(sys.argv)>1 else 'hi'; W,H=1600,900
def haze(n,far,dist,col,sky=.55,glow=None):
    a=np.asarray(Image.open(f'out/{n}_{Q}.png').convert('RGB').resize((W,H))).astype(float)/255
    d=np.asarray(Image.open(f'out/{n}_{Q}_d.png').resize((W,H))).astype(float); d=(d if d.ndim==2 else d[...,0]); d=d/(65535 if d.max()>255 else 255)*far
    f=1-np.exp(-np.maximum(0,d-dist[0])/dist[1]); f=np.where(d>=far*.995,sky,f)[...,None]
    f=np.asarray(Image.fromarray((f[...,0]*255).astype('uint8')).filter(ImageFilter.GaussianBlur(2))).astype(float)[...,None]/255
    c=np.array(col); 
    if n=='fog':
        rng=np.random.default_rng(3); z=sum(np.asarray(Image.fromarray((rng.random((4*2**k,7*2**k))*255).astype('uint8')).resize((W,H),Image.BICUBIC)).astype(float)/255/1.8**k for k in range(5)); z=(z-z.min())/(z.max()-z.min()); f=np.clip(f*(.82+.36*z[...,None]),0,1)
    return Image.fromarray(((a*(1-f)+c*f)*255).clip(0,255).astype('uint8'))
F='../sb/node_modules/@fontsource/spectral/files/spectral-latin-%s.woff'
def font(st,s):
    from fontTools.ttLib import TTFont; import os
    p=f'out/{st}.ttf'
    if not os.path.exists(p): t=TTFont(F%st); t.flavor=None; t.save(p)
    return ImageFont.truetype(p,s)
def text(im,lines,pos,col,anchor='la',shade=0):
    if shade:
        g=np.zeros((H,W)); y=np.linspace(0,1,H)[:,None]; g+=np.clip((y-.62)/.38,0,1)**1.3*shade; im=Image.composite(Image.new('RGB',(W,H),(6,14,28)),im,Image.fromarray((g*255).astype('uint8')))
    d=ImageDraw.Draw(im); x,y=pos
    for t,s,st in lines: d.text((x,y),t,font=font(st,s),fill=col,anchor=anchor); y+=int(s*1.28)
    return im
R='400-normal'; I='400-italic'; w=(247,249,252); op=lambda n:Image.open(f'out/{n}_{Q}.png').convert('RGB').resize((W,H))
import bg
def sky(n,dy=0,shadow=False):
    b=bg.BG['A'][0].copy(); g=Image.open(f'out/{n}_clear.png').convert('RGBA').resize((W,H)); full=Image.new('RGBA',(W,H),(0,0,0,0)); full.paste(g,(0,dy)); al=full.split()[3]
    if shadow:
        sh=Image.new('L',(W,H),0); sh.paste(al,(0,34)); k=np.asarray(sh.filter(ImageFilter.GaussianBlur(38))).astype(float)[...,None]/255*.42; b=b*(1-k)+np.array((60,86,122))*k
    else:
        k=np.asarray(al.filter(ImageFilter.GaussianBlur(26))).astype(float)[...,None]/255*.85; b=b*(1-k)+255*k
    im=Image.fromarray(b.clip(0,255).astype('uint8')); im.paste(full,(0,0),full); return im
ink=(16,34,66)
def trip():
    im=Image.new('RGB',(W,H),(255,255,255)); w3=528
    for k,(p,x) in enumerate(((haze('bulk',1200,(60,420),(.86,.76,.68),.0),390),(op('copper'),230),(haze('port',9000,(500,2600),(.98,.86,.74),.12),800))): im.paste(p.crop((x,0,x+w3,H)),(k*(w3+8),0))
    return im
fr={
1:text(sky('globe'),[('MyPlatform',92,R),('A private marketplace',40,R),('for physical commodities.',40,R),('By invitation only.',40,I)],(1010,310),ink),
2:text(haze('pit',3500,(700,2600),(.80,.62,.50),.0),[('From the source…',58,I)],(80,770),w,shade=.6),
3:text(trip(),[('…to the market.',58,I)],(80,770),w,shade=.6),
4:text(haze('fog',1200,(120,105),(.66,.70,.76),.97),[('Who is on the other side?',62,I)],(800,120),(18,32,58),'ma'),
5:sky('board',0,True),6:sky('deal',0,True),
7:text(op('operator'),[('Operator',44,R)],(800,770),(18,32,58),'ma'),
8:text(haze('port',9000,(500,2600),(.98,.86,.74),.12),[('Both sides agree. Then the introduction.',54,I)],(800,780),w,'ma',shade=.55),
9:op('pen'),
10:text(sky('globe2',215),[('Where opportunity meets discretion.',66,I),('MyPlatform',46,R)],(800,95),ink,'ma')}
for k,v in fr.items(): v.save(f'out/frame{k:02d}.jpg',quality=92)
s=Image.new('RGB',(1610,455*5))
for k,v in fr.items(): s.paste(v.resize((800,450)),(((k-1)%2)*810,((k-1)//2)*455))
s.save('sheet.png')
