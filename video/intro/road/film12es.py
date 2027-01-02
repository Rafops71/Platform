"""Spanish film with the truck, the train and the crane. film12es.py sound|join. NEVER commit the mp4: it holds the owner's music."""
import os,sys
D=os.path.dirname(os.path.abspath(__file__)); os.chdir(D+'/../es'); s=open('film_es.py').read(); s0=s
s=s.replace('END=179.55','END=190.46').replace("'../whole/music10.wav'","'../f12/music12.wav'").replace("'../music10.wav' if os.path.exists('../music10.wav') else ","")
s=s.replace("if 'sound' in sys.argv:","""A1,A2=7.21,10.91; sh=lambda t: t if t<9.3 else t+A1 if t<19.2 else t+A2
V=[(3,6.5,10.35,6.0),(3,10.5,12.55,11.3),(3,12.93,15.75,15.9)]+[(i,a,b,sh(t)) for i,a,b,t in V if t!=6.05]; V.sort(key=lambda v:v[3])
C=[(6.0,9.6,C[0][2]),(11.3,13.35,'por carretera y por ferrocarril,'),(15.9,18.7,C[1][2])]+[(sh(a),sh(b),t) for a,b,t in C[2:]]
VO=[f'../voice-es/voice-{i}.wav' for i in range(3)]+['../f12/es.wav']
if 'sound' in sys.argv:""",1)
s=s.replace("lufs(f'../voice-es/voice-{i}.wav') for i in range(3)","lufs(VO[i]) for i in range(4)").replace("for i in range(3): inp+=['-i',f'../voice-es/voice-{i}.wav']","for i in range(4): inp+=['-i',VO[i]]").replace("for i in range(3): m=","for i in range(4): m=")
s=s.replace("    F=ImageFont","""    S0={x[0]:x for x in SEG}; G='../gen/'; gm=lambda p:['-i',G+p]
    SEG=[S0['open'],S0['truck'],('road',9.35,gm('t9/truck-2.mp4'),3.25,.3),('rail',12.25,gm('t8/train-on-rails.mp4'),4.65,.3),('port',9.35+A1,S0['port'][2],3.42,.3),('back',12.3+A1,sq('../f11/copen',305),7.35,.4),('crane',19.2+A1,gm('t9/arrival-2.mp4'),4.1,.35),('back2',19.2+A2,sq('../f11/copen',471),9.5,.4)]+[(n,round(b+A2,3),i,l,x) for n,b,i,l,x in SEG if b>25]
    F=ImageFont""",1)
s=s.replace("'caps'","'../f12/caps-es'").replace("f'caps/","f'../f12/caps-es/").replace("'sound.wav'","'../f12/sound-es.wav'").replace("'MyPlatform-film-ES-1080p.mp4'","'../f12/MyPlatform-film-v2-ES-1080p.mp4'"); exec(s)
