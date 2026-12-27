"""The Spanish film, 1920x1080, 179.55 s: same pictures, music and length as the approved English film. film_es.py sound|pic|join. NEVER commit the mp4: it holds the owner's music."""
import subprocess,os,re,sys,json; from PIL import Image,ImageDraw,ImageFont
W,H,FPS=1920,1080,24; END=179.55; K=1.05
def ff(*a): subprocess.run(['ffmpeg','-v','error','-y',*map(str,a)],check=True)
s=json.load(open('/home/user/wt-film/video/intro/film-es-words.json'))['s']
A=dict(post=39.3,al1=60.0,al2=68.8,al3=76.6,app1=80.2,app2=108.8,app3=134.1)
# (voice file, from, to, film time)
V=[(0,0,4.95,.3),(0,6.10,12.2,6.05),(0,12.93,19.68,12.45),(0,20.71,25.8,19.5),(0,26.72,29.65,25.0),(0,30.61,35.75,28.7),(0,36.27,41.3,34.1),
(1,0,9.4,A['post']+.8),(1,9.91,14.43,A['post']+10.9),(1,14.86,18.78,A['post']+16.35),(1,19.70,21.23,A['al1']+.8),(1,21.71,26.6,A['al1']+3.2),(1,26.77,32.75,A['al2']+.4),(1,33.28,35.72,A['al3']+.4),
(1,36.38,38.01,A['app1']+.8),(1,38.37,41.99,A['app1']+2.95),(1,42.78,46.81,A['app1']+7.9),(1,47.18,55.98,A['app1']+13.6),(1,56.45,60.62,A['app1']+23.9),
(2,0,2.39,A['app2']+.8),(2,3.17,6.25,A['app2']+5.9),(2,6.74,10.76,A['app2']+9.12),(2,11.54,14.72,A['app2']+14),(2,15.50,18.66,A['app2']+19.3),
(2,19.62,20.64,A['app3']+.8),(2,21.21,23.21,A['app3']+2.2),(2,24.03,27.1,A['app3']+5.4),(2,28.10,30.15,A['app3']+10.8),(2,30.87,34.38,A['app3']+15),
(2,35.39,39.11,155.0),(2,40.15,41.33,163.5),(2,42.41,45.23,166.0),(2,45.93,50.51,169.1),(2,51.67,52.74,174.2),(2,53.64,57.0,175.4)]
C=[(6.05,9.4,s[0]),(9.5,12.1,s[1]),(12.45,16.2,s[2]),(16.35,18.95,s[3]),(19.5,21.25,s[4]),(21.4,24.45,s[5]),(25.0,27.85,s[6]),(28.7,33.65,s[7]),(34.1,38.9,s[8]),(155.0,158.6,s[35]),(163.5,164.75,s[36]),(166.0,168.75,s[37]),(169.1,173.6,s[38])]
if 'sound' in sys.argv:
    def lufs(f): r=subprocess.run(['ffmpeg','-i',f,'-af','ebur128','-f','null','-'],capture_output=True,text=True).stderr; return float(re.findall(r'I:\s+(-?[\d.]+)',r)[-1])
    for a,b in zip(V,V[1:]): assert a[3]+(a[2]-a[1])/K<=b[3]+.01,(a,b)
    G=[-17-lufs(f'../voice-es/voice-{i}.wav') for i in range(3)]; inp=['-i','../music10.wav' if os.path.exists('../music10.wav') else '../whole/music10.wav']; g=''
    for i in range(3): inp+=['-i',f'../voice-es/voice-{i}.wav']
    for i in range(3): m=[j for j,v in enumerate(V) if v[0]==i]; g+=f'[{i+1}]asplit={len(m)}'+''.join(f'[p{j}]' for j in m)+';'
    for j,(i,a,b,t) in enumerate(V):
        d=(b-a)/K; g+=f'[p{j}]atrim={a}:{b},asetpts=PTS-STARTPTS,atempo={K},aresample=48000,aformat=channel_layouts=stereo,afade=t=in:d=0.03,afade=t=out:st={d-.06:.3f}:d=0.06,volume={G[i]:.1f}dB,adelay={int(t*1000)}:all=1[a{j}];'
    n=len(V); g+=''.join(f'[a{j}]' for j in range(n))+f"amix={n}:normalize=0,apad,asplit[v1][k1];[0]loudnorm=I=-24:TP=-3:LRA=14,aresample=48000[m];[m][k1]sidechaincompress=threshold=0.02:ratio=3:attack=120:release=700[mm];[v1][mm]amix=2:normalize=0,afade=t=out:st={END-2.5}:d=2.5,alimiter=limit=0.89:level=0,aresample=48000[a]"
    ff(*inp,'-filter_complex',g,'-map','[a]','-t',END,'sound.wav')
if 'join' in sys.argv:
    os.makedirs('caps',exist_ok=True); sq=lambda d,a:['-framerate','24','-start_number',a,'-i',f'{d}/%04d.png']; mv=lambda n:['-i',f'pic{n}.mp4']
    SEG=[('open',0,sq('copen',0),6.2,0),('truck',5.75,sq('out/belt',111),4.0,.35),('port',9.35,sq('out/port',101),3.42,.3),('back',12.3,sq('../f11/copen',305),16.4,.4),('frost',28.2,sq('fr',0),5.7,.5),('chess',33.55,sq('ch',0),5.8,.35),
     ('post',A['post']-.01,mv(4),20.75,0),('al1',A['al1']-.01,mv(5),9.2,0),('al2',A['al2'],mv(6),8.2,.35),('al3',A['al3'],mv(7),4.,.35),('app1',A['app1'],mv(1),29.,.35),('app2',A['app2'],mv(2),25.7,.35),('app3',A['app3'],mv(3),19.85,.35),
     ('shake',153.86,mv('S'),7.05,0),('sign',160.86,sq('out/sign',109),5.1,0),('close',165.6,sq('cl',0),13.95,.35)]
    SEG=[(n,b,['-i','../f11/shake11.mp4'] if n=='shake' else i,l,x) for n,b,i,l,x in SEG]
    F=ImageFont.truetype('../g3/400-normal.ttf',93)
    for i,(a,b,t) in enumerate(C):
        im=Image.new('RGBA',(W*2,H*2)); w=F.getlength(t); y=1925; assert w<3500,t; m=Image.new('L',im.size); ImageDraw.Draw(m).rounded_rectangle((W-w/2-75,y-82,W+w/2+75,y+82),82,fill=235); im.paste((246,250,254,255),(0,0),m); ImageDraw.Draw(im).text((W,y),t,font=F,fill=(16,32,68,255),anchor='mm'); im.resize((W,H),Image.LANCZOS).save(f'caps/{i:02d}.png')
    inp=[]; g=f'color=white:s={W}x{H}:r={FPS}:d={END},format=yuv420p[b0];'
    for i,(n,b,I,L,x) in enumerate(SEG): inp+=I; g+=f'[{i}:v]fps={FPS},scale={W}:{H}:flags=lanczos:out_color_matrix=bt709:out_range=tv,setsar=1,tpad=stop_mode=clone:stop_duration=1,trim=0:{L},setpts=PTS-STARTPTS,format=yuva420p'+(f',fade=in:st=0:d={x}:alpha=1' if x else '')+f",setpts=PTS+{b}/TB[s{i}];[b{i}][s{i}]overlay=eof_action=pass:enable='between(t,{b},{b+L})'[b{i+1}];"
    k=len(SEG); last=f'b{k}'
    for i,(a,b,t) in enumerate(C):
        d=b-a; inp+=['-loop','1','-framerate',FPS,'-t',round(d+.1,2),'-i',f'caps/{i:02d}.png']; g+=f"[{k+i}]format=rgba,fade=in:st=0:d=0.2:alpha=1,fade=out:st={d-.2:.2f}:d=0.2:alpha=1,setpts=PTS+{a:.3f}/TB[c{i}];[{last}][c{i}]overlay=eof_action=pass:enable='between(t,{a:.3f},{b:.3f})'[k{i}];"; last=f'k{i}'
    g+=f'[{last}]fade=t=out:st={END-.65}:d=0.65:color=white,format=yuv420p[v]'
    ff(*inp,'-i','sound.wav','-filter_complex',g,'-map','[v]','-map',f'{k+len(C)}:a','-c:a','aac','-b:a','224k','-t',END,'-c:v','libx264','-preset','slow','-crf',16,'-profile:v','high','-colorspace','bt709','-color_primaries','bt709','-color_trc','bt709','-movflags','+faststart','MyPlatform-film-ES-1080p.mp4'); print('done')
