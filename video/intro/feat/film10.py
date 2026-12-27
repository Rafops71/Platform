"""The whole intro, second draft: platform first, five new scenes, spoken words on screen. Output holds the owner's music: NEVER commit the mp4."""
import subprocess,os,glob,re,sys; from PIL import Image,ImageDraw,ImageFont,ImageFilter
M='../mine/'; W,H=1280,720; FPS=24
def ff(*a): subprocess.run(['ffmpeg','-v','error','-y',*map(str,a)],check=True)
os.makedirs('hs',exist_ok=True); os.makedirs('caps',exist_ok=True); os.makedirs('seg',exist_ok=True)
END=179.55; FT='../feat10/'
# (start, input args, length)  each next one covers the one before; a cross-fade where given
seq=lambda d,a=1:['-framerate','24','-start_number',a,'-i',f'{M}{d}/%04d.png']; vid=lambda p,ss:['-ss',ss,'-i',p]
SEG=[('open',0,['-framerate','30','-i','../g3/f/%04d.jpg'],30.,0),('truck',5.75,vid(M+'belt-scene-ROUGH-DRAFT.mp4',4.6),4.15,.35),('port',9.7,vid(M+'port-scene-ROUGH-DRAFT.mp4',4.2),3.3,.3),('back',12.7,['-ss',12.7,'-framerate','30','-i','../g3/f/%04d.jpg'],17.3,.4),
 ('frost',29.5,seq('fr',18),4.95,.5),('chess',34.1,seq('qr',8),4.4,.35),('post',38.5,['-i','../feat9/pic4.mp4'],20.2,0),('alert1',58.7,['-i','../feat9/pic5.mp4'],8.8,0),('alert2',67.5,['-i','../feat9/pic6.mp4'],7.8,.35),('alert3',75.3,['-i','../feat9/pic7.mp4'],3.6,.35),('app1',78.9,['-i','../feat9/pic1.mp4'],29.8,.35),('app2',108.7,['-i',FT+'pic2.mp4'],26.5,.35),('app3',135.2,['-i','../feat9/pic3.mp4'],21.,.35),('shake',156.2,['-i','../gen/shake7.mp4'],7.,0),('sign',163.2,vid(M+'signing-scene-ROUGH-DRAFT.mp4',0),5.08,0),('close',167.9,vid(M+'closing-scene-ROUGH-DRAFT.mp4',3.35),11.65,.35)]
import json; TM=json.load(open(FT+'tm.json'))
VF={0:'../appv4/voice-0.wav',1:'../appv3/voice-1.wav',2:'../appv3/voice-2.wav',3:'../appv9/voice-0.wav',4:'../appv10/voice-0.wav'}
APP=[(3,58.7,[(3,0,1.9,.8),(3,2.15,6.0,3.4),(3,6.28,8.6,9.2),(3,8.66,10.7,12.2),(3,11.1,13.4,17.0)]),(4,108.7,[(4,0,6.28,5.9)]),(0,78.9,[(0,*TM['app1']['cut'][0],.8),(0,*TM['app1']['cut'][1],7.9),(0,*TM['app1']['cut'][2],13.6),(0,*TM['app1']['cut'][3],23.9)]),(1,108.7,[(1,0,1.98,.8),(1,9.65,13.25,14.0),(1,13.85,16.9,19.3)]),(2,135.2,[(2,0,3.45,.8),(2,4.15,7.3,5.4),(2,7.98,10.1,10.8),(2,11.1,14.1,15.0)])]
for n,o,L in APP:
    for i,(_,a,e,t) in enumerate(L): ff('-i',VF[n],'-af',f'atrim={a}:{e},asetpts=PTS-STARTPTS,aresample=48000,aformat=channel_layouts=stereo,afade=t=in:d=0.03,afade=t=out:st={e-a-.06:.2f}:d=0.06',f'x{n}{i}.wav')
V=[('v0',0.,None),('v1',30.1,None),('v2',34.75,None),('v3n',38.5+.8,None),('v4',38.5+TM['post']['v4'],None),('v5',38.5+TM['post']['v5'],None),*[(f'x{n}{i}',o+t,None) for n,o,L in APP for i,(_,_,_,t) in enumerate(L)],('vint',157.2,None),('v7',165.95,None),('v8b',167.65,None),('v9',175.25,None)]
ST='../st2/voice/voice-1.wav'
ff('-ss',0,'-to',2.95,'-i',ST,'-ar',48000,'-ac',2,'v6a.wav'); ff('-i','../appv12/voice-0.wav','-ar',48000,'-ac',2,'vint.wav'); ff('-i','../appv11/voice-0.wav','-ar',48000,'-ac',2,'v8b.wav'); ff('-i','../appv4/voice-1.wav','-ar',48000,'-ac',2,'v3n.wav')
T=dict((a,b) for a,b,_ in V); o=lambda v,s0,a,b,t:(T[v]+a-s0,T[v]+b-s0,t)
cuts=[(5.25,5.55),(20.15,20.55),(26.1,27.15)]; q=lambda x:x-sum(max(0,min(x,b)-a) for a,b in cuts)+.5
C=[(q(a),q(b),t) for a,b,t in[(5.85,9.5,"Every day, commodities leave their place of origin,"),(9.7,12.4,"bound for a buyer somewhere in the world."),(12.65,17.5,"They cross the oceans from South America, Africa and Australia,"),(17.75,20.3,"to China, Europe and beyond."),(20.8,22.7,"Behind every cargo,"),(22.85,26.5,"a seller and a buyer had to find each other first."),(27.5,31.3,"MyPlatform helps the two sides find each other.")]]
C+=[o('v1',17.14,17.24,21.5,"In commodity trading, it is often hard to know who is on the other side."),o('v2',22.1,22.18,25.4,"Showing your position too early can weaken your commercial standing."),

 o('vint',0,0,4.1,"The introduction follows once the commission agreements have been signed."),o('v7',0,0,1.2,"And the deal is signed."),o('v8b',0,0,2.3,"Free to join. Free to use."),o('v8b',0,2.68,7.2,"A commission is payable only when an introduction leads to a transaction.")]
F=ImageFont.truetype('../g3/400-normal.ttf',62)
for i,(a,b,t) in enumerate(C):
    im=Image.new('RGBA',(W*2,H*2)); w=F.getlength(t); y=1283; assert w<2300,t; m=Image.new('L',im.size); ImageDraw.Draw(m).rounded_rectangle((W-w/2-50,y-55,W+w/2+50,y+55),55,fill=235); im.paste((246,250,254,255),(0,0),m); ImageDraw.Draw(im).text((W,y),t,font=F,fill=(16,32,68,255),anchor='mm'); im.resize((W,H),Image.LANCZOS).save(f'caps/{i:02d}.png')
for n,s,inp,L,x in [z for z in SEG if z[0][:3] in('app','pos','ale')]: ff(*inp,'-an','-t',L,'-vf',f'fps={FPS},scale={W}:{H}:flags=lanczos,setsar=1'+f',tpad=stop_mode=clone:stop_duration=1,trim=0:{L},format=yuv420p','-c:v','libx264','-preset','veryfast','-crf',12,f'seg/{n}.mp4')
inp=[]; g=f'color=white:s={W}x{H}:r={FPS}:d={END},format=yuv420p[b0];'; k=0
for i,(n,s,_,L,x) in enumerate(SEG): inp+=['-i',f'seg/{n}.mp4']; g+=f'[{i}]format=yuva420p'+(f',fade=in:st=0:d={x}:alpha=1' if x else '')+f",setpts=PTS+{s}/TB[s{i}];[b{i}][s{i}]overlay=eof_action=pass:enable='between(t,{s},{s+L})'[b{i+1}];"
k=len(SEG); last=f'b{k}'
for i,(a,b,t) in enumerate(C):
    b=min(b+.25,C[i+1][0]-.02 if i+1<len(C) else 999); d=b-a; inp+=['-loop','1','-framerate',FPS,'-t',round(d+.1,2),'-i',f'caps/{i:02d}.png']; g+=f"[{k+i}]format=rgba,fade=in:st=0:d=0.2:alpha=1,fade=out:st={d-.2:.2f}:d=0.2:alpha=1,setpts=PTS+{a:.3f}/TB[c{i}];[{last}][c{i}]overlay=eof_action=pass:enable='between(t,{a:.3f},{b:.3f})'[k{i}];"; last=f'k{i}'
g+=f'[{last}]fade=t=out:st={END-.65}:d=0.65:color=white,format=yuv420p[v]'
ff(*inp,'-filter_complex',g,'-map','[v]','-t',END,'-c:v','libx264','-preset','fast','-crf',18,'pic.mp4')
def lufs(f): r=subprocess.run(['ffmpeg','-i',f,'-af','ebur128','-f','null','-'],capture_output=True,text=True).stderr; return float(re.findall(r'I:\s+(-?[\d.]+)',r)[-1])
inp=['-i','pic.mp4','-i','music10.wav']; g=''
for i,(v,s,_) in enumerate(V): inp+=['-i',v+'.wav']; g+=f'[{i+2}]volume={-17-lufs(VF[int(v[1])] if v[0]=='x' else v+'.wav'):.1f}dB,adelay={int(s*1000)}:all=1[a{i}];'
g+=''.join(f'[a{i}]' for i in range(len(V)))+f"amix={len(V)}:normalize=0,apad,asplit[v1][k1];[1]loudnorm=I=-24:TP=-3:LRA=14,aresample=48000[m];[m][k1]sidechaincompress=threshold=0.02:ratio=3:attack=120:release=700[mm];[v1][mm]amix=2:normalize=0,afade=t=out:st={END-2.5}:d=2.5,alimiter=limit=0.89:level=0,aresample=48000[a]"
ff(*inp,'-filter_complex',g,'-map','0:v','-map','[a]','-t',END,'-c:v','copy','-c:a','aac','-b:a','224k','-movflags','+faststart','whole-film-DRAFT-10.mp4'); print('done')
