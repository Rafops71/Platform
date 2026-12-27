"""The final film, 1920x1080. Same story, words, voices, music and timing as draft 10 (its sound is copied untouched). NEVER commit the mp4: it holds the owner's music."""
import subprocess,os,re,sys; from PIL import Image,ImageDraw,ImageFont
os.chdir(os.path.dirname(os.path.abspath(__file__))); W,H,FPS=1920,1080,24; END=179.55
def ff(*a): subprocess.run(['ffmpeg','-v','error','-y',*map(str,a)],check=True)
src=open('../whole/film10.py').read(); T10=src[src.index("import json; TM="):src.index("F=ImageFont")]; T10='\n'.join('pass' if l.strip().startswith(('ff(',)) else l.replace("    for i,(_,a,e,t) in enumerate(L): ff(","    for i,(_,a,e,t) in enumerate(L): (")for l in T10.split('\n')); FT='../feat10/'; exec(T10)  # the captions C, exactly as agreed
os.makedirs('caps',exist_ok=True); os.makedirs('seg',exist_ok=True)
sq=lambda d,a:['-framerate','24','-start_number',a,'-i',f'{d}/%04d.png']; mv=lambda p:['-i',p]
SEG=[('open',0,sq('copen',0),6.2,0),('truck',5.75,sq('out/belt',111),4.3,.35),('port',9.7,sq('out/port',101),3.42,.3),('back',12.7,sq('copen',305),17.33,.4),('frost',29.5,sq('out/frost',18),5.,.5),('chess',34.1,sq('out/chess',8),4.4,.35),
 ('post',38.5,mv('feat9/pic4.mp4'),20.2,0),('alert1',58.7,mv('feat9/pic5.mp4'),9.2,0),('alert2',67.5,mv('feat9/pic6.mp4'),8.2,.35),('alert3',75.3,mv('feat9/pic7.mp4'),4.,.35),('app1',78.9,mv('feat9/pic1.mp4'),30.2,.35),('app2',108.7,mv('feat10/pic2.mp4'),26.9,.35),('app3',135.2,mv('feat9/pic3.mp4'),21.,.35),
 ('shake',156.16,mv('shake11.mp4'),7.05,0),('sign',163.16,sq('out/sign',109),5.1,0),('close',167.9,sq('lc',80),11.65,.35)]
F=ImageFont.truetype('../g3/400-normal.ttf',93)
for i,(a,b,t) in enumerate(C):
    im=Image.new('RGBA',(W*2,H*2)); w=F.getlength(t); y=1925; assert w<3450,t; m=Image.new('L',im.size); ImageDraw.Draw(m).rounded_rectangle((W-w/2-75,y-82,W+w/2+75,y+82),82,fill=235); im.paste((246,250,254,255),(0,0),m); ImageDraw.Draw(im).text((W,y),t,font=F,fill=(16,32,68,255),anchor='mm'); im.resize((W,H),Image.LANCZOS).save(f'caps/{i:02d}.png')
inp=[]; g=f'color=white:s={W}x{H}:r={FPS}:d={END},format=yuv420p[b0];'
for i,(n,s,I,L,x) in enumerate(SEG): inp+=I; g+=f'[{i}:v]fps={FPS},scale={W}:{H}:flags=lanczos:out_color_matrix=bt709:out_range=tv,setsar=1,tpad=stop_mode=clone:stop_duration=1,trim=0:{L},setpts=PTS-STARTPTS,format=yuva420p'+(f',fade=in:st=0:d={x}:alpha=1' if x else '')+f",setpts=PTS+{s}/TB[s{i}];[b{i}][s{i}]overlay=eof_action=pass:enable='between(t,{s},{s+L})'[b{i+1}];"
k=len(SEG); last=f'b{k}'
for i,(a,b,t) in enumerate(C):
    b=min(b+.25,C[i+1][0]-.02 if i+1<len(C) else 999); d=b-a; inp+=['-loop','1','-framerate',FPS,'-t',round(d+.1,2),'-i',f'caps/{i:02d}.png']; g+=f"[{k+i}]format=rgba,fade=in:st=0:d=0.2:alpha=1,fade=out:st={d-.2:.2f}:d=0.2:alpha=1,setpts=PTS+{a:.3f}/TB[c{i}];[{last}][c{i}]overlay=eof_action=pass:enable='between(t,{a:.3f},{b:.3f})'[k{i}];"; last=f'k{i}'
g+=f'[{last}]fade=t=out:st={END-.65}:d=0.65:color=white,format=yuv420p[v]'
if 'check' in sys.argv: print(len(C)); [print(round(a,2),round(b,2),t) for a,b,t in C]; sys.exit()
ff(*inp,'-i','../whole/whole-film-DRAFT-10.mp4','-filter_complex',g,'-map','[v]','-map',f'{k+len(C)}:a','-c:a','copy','-t',END,'-c:v','libx264','-preset','slow','-crf',16,'-profile:v','high','-colorspace','bt709','-color_primaries','bt709','-color_trc','bt709','-movflags','+faststart','MyPlatform-film-1080p.mp4'); print('done')
