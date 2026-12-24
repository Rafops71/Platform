import numpy as np
from PIL import Image,ImageDraw,ImageFont,ImageFilter
W,H=1600,900
def grad(st,sun=None):
    y=np.linspace(0,1,H); a=np.stack([np.interp(y,[q[0] for q in st],[q[1][k] for q in st]) for k in range(3)],-1)[:,None].repeat(W,1)
    if sun:
        yy,xx=np.mgrid[0:H,0:W]; d=np.hypot((xx-sun[0]),(yy-sun[1])*1.25); g=(np.exp(-d/260)*.75+np.exp(-d/700)*.35)[...,None]; a=a*(1-g.clip(0,1))+np.array(sun[2])*g.clip(0,1)
    a+=np.random.default_rng(1).normal(0,.9,a.shape); return a
BG={'A':(grad([(0,(196,219,240)),(.6,(232,241,249)),(1,(249,251,253))]),(16,34,66)),
'B':(grad([(0,(92,148,205)),(.55,(168,204,234)),(1,(226,238,247))]),(255,255,255)),
'C':(grad([(0,(166,196,226)),(.55,(236,224,214)),(1,(250,214,176))],(1330,760,(255,238,206))),(16,34,66))}
def F(i,s): return ImageFont.truetype(f"out/400-{'italic' if i else 'normal'}.ttf",s)
def mk(n,k):
    b,ink=BG[k]; g=Image.open(f'out/{n}_clear.png').convert('RGBA').resize((W,H)); al=g.split()[3]
    halo=np.asarray(al.filter(ImageFilter.GaussianBlur(26))).astype(float)[...,None]/255; halo=halo*(.85 if k!='B' else .7); b=b*(1-halo)+255*halo
    im=Image.fromarray(b.clip(0,255).astype('uint8')); im.paste(g,(0,0),g)
    return im,ink
if __name__=='__main__':
    o=[]
    for k in 'ABC':
        im,ink=mk('globe',k); d=ImageDraw.Draw(im); y=310
        for t,s,i in(('MyPlatform',92,0),('A private marketplace',40,0),('for physical commodities.',40,0),('By invitation only.',40,1)): d.text((1010,y),t,font=F(i,s),fill=ink); y+=int(s*1.28)
        d.text((1530,30),k,font=F(0,46),fill=ink); im.save(f'out/bg_{k}.jpg',quality=93); o.append(im)
        e,ink=mk('globe2',k); o.append(e)
    s=Image.new('RGB',(1610,455*3))
    for i,x in enumerate(o): s.paste(x.resize((800,450)),((i%2)*810,(i//2)*455))
    s.save('sheet.png')
