"""English film with the truck, the train and the crane (2 Jan 2027). film12.py sound|pic|join. NEVER commit the mp4: it holds the owner's music."""
import subprocess,os,re,sys
D=os.path.dirname(os.path.abspath(__file__)); A1,A2=7.21,10.91; END=190.46
ff=lambda *a: subprocess.run(['ffmpeg','-v','error','-y',*map(str,a)],check=True)
sh=lambda t: t if t<9.65 else t+A1 if t<20.42 else t+A2
if 'sound' in sys.argv:
    os.chdir(D+'/../whole'); s=open('film10.py').read(); import json
    TM=json.load(open('../feat10/tm.json')); VF={0:'../appv4/voice-0.wav',1:'../appv3/voice-1.wav',2:'../appv3/voice-2.wav',3:'../appv9/voice-0.wav',4:'../appv10/voice-0.wav'}
    exec(s[s.index('APP=['):s.index('\nfor n,o,L in APP')]); exec(s[s.index("V=[('v0'"):s.index("\nST=")])
    def lufs(f): r=subprocess.run(['ffmpeg','-i',f,'-af','ebur128','-f','null','-'],capture_output=True,text=True).stderr; return float(re.findall(r'I:\s+(-?[\d.]+)',r)[-1])
    g0=-17-lufs('v0.wav'); g1=-17-lufs(D+'/en.wav'); N=D+'/en.wav'
    P=[('v0.wav',0,5.8,0,g0),(N,5.62,8.78,6.25,g1),(N,8.80,10.60,11.62,g1),(N,10.80,13.25,16.5,g1),('v0.wav',12.75,20.42,12.75+A1,g0),('v0.wav',20.42,30.01,20.42+A2,g0)]
    P+=[(v+'.wav',0,99,t+A2,-17-lufs(VF[int(v[1])] if v[0]=='x' else v+'.wav')) for v,t,_ in V[1:]]
    inp=['-i',D+'/music12.wav']; g=''
    for i,(f,a,b,t,v) in enumerate(P): inp+=['-i',f]; g+=f'[{i+1}]atrim={a}:{b},asetpts=PTS-STARTPTS,aresample=48000,aformat=channel_layouts=stereo,afade=t=in:d=0.03'+(f',afade=t=out:st={b-a-.06:.3f}:d=0.06' if b<99 else '')+f',volume={v:.1f}dB,adelay={int(t*1000)}:all=1[a{i}];'
    n=len(P); g+=''.join(f'[a{i}]' for i in range(n))+f"amix={n}:normalize=0,apad,asplit[v1][k1];[0]loudnorm=I=-24:TP=-3:LRA=14,aresample=48000[m];[m][k1]sidechaincompress=threshold=0.02:ratio=3:attack=120:release=700[mm];[v1][mm]amix=2:normalize=0,afade=t=out:st={END-2.5}:d=2.5,alimiter=limit=0.89:level=0,aresample=48000[a]"
    ff(*inp,'-filter_complex',g,'-map','[a]','-t',END,D+'/sound-en.wav'); print('sound ok')
if 'pic' in sys.argv:
    s=open(D+'/../f11/film11.py').read(); s=s.replace("os.path.dirname(os.path.abspath(__file__))",repr(D+'/../f11')).replace('END=179.55','END=190.46')
    a=s.index("F=ImageFont.truetype"); new='''
S0={x[0]:x for x in SEG}; A1,A2=7.21,10.91; G='../gen/'
mk=lambda n,t,i,l,x:(n,round(t,3),i,l,x); pt=S0['port']; 
SEG=[S0['open'],S0['truck'],mk('road',9.7,mv(G+'t9/truck-2.mp4'),3.25,.3),mk('rail',12.6,mv(G+'t8/train-on-rails.mp4'),4.65,.3),mk('port',9.7+A1,pt[2],pt[3],.3),mk('back',12.7+A1,sq('copen',305),8.2,.4),mk('crane',20.45+A1,mv(G+'t9/arrival-2.mp4'),4.1,.35),mk('back2',20.45+A2,sq('copen',491),9.58,.4)]+[mk(n,t+A2,i,l+.1*(n=='post'),x) for n,t,i,l,x in SEG if t>25]
C=[(6.3,9.45,C[0][2]),(11.68,13.5,'by road and by rail,'),(16.55,19.0,C[1][2])]+[(a+A1,b+A1,t) for a,b,t in C[2:4]]+[(a+A2,b+A2,t) for a,b,t in C[4:]]
CAP='../f12/caps-en'; os.makedirs(CAP,exist_ok=True)
'''
    s=s[:a]+new+s[a:]; s=s.replace("f'caps/{i:02d}.png'","f'{CAP}/{i:02d}.png'").replace("'../whole/whole-film-DRAFT-10.mp4'","'../f12/sound-en.wav'").replace("'-c:a','copy'","'-c:a','aac','-b:a','224k'").replace("'MyPlatform-film-1080p.mp4'","'../f12/MyPlatform-film-v2-EN-1080p.mp4'"); exec(s)
