"""Original music for the opening scene. Bars of 2.6 s, so bar 9 lands at 23.4 s, when the ship reaches China."""
import mido,random,subprocess,sys,numpy as np,soundfile as sf
from scipy.signal import fftconvolve,butter,sosfilt
random.seed(4);BAR=2.6;B=BAR/4;SR=48000;SF2='/usr/share/sounds/sf2/FluidR3_GM.sf2'
# chord per bar: bass, inner voices
CH=[(38,[57,62,66]),(35,[54,59,62]),(43,[55,59,62]),(45,[57,62,64]),(42,[57,62,66]),(43,[55,59,64]),(35,[54,59,66]),(45,[57,61,64]),(43,[59,62,67]),(38,[57,62,66]),(43,[59,62,67]),(38,[57,62,66])]
def swell(p,v0): # intensity curve over the film, 0..1
    return np.interp(p,[0,5,9,14,19,23.3,24.5,27,30],[.35,.42,.55,.66,.8,1,.9,.62,.4])
def stem(name,prog,ev,gain,pan=0,wet=.3,lowcut=0,hi=0,drum=False):
    """ev: (start,length,note,velocity)"""
    m=mido.MidiFile(ticks_per_beat=1000);t=mido.MidiTrack();m.tracks.append(t);c=9 if drum else 0
    t.append(mido.MetaMessage('set_tempo',tempo=1000000));L=[(0,0,mido.Message('program_change',program=prog,channel=c))]
    for s,l,n,v in ev:
        s=max(0,s);L+=[(s,2,mido.Message('note_on',note=n,velocity=int(max(1,min(127,v))),channel=c)),(s+l,1,mido.Message('note_off',note=n,channel=c))]
    if name in('strings','cello','horn','choir'):
        for k in range(0,320): L.append((k/10,0,mido.Message('control_change',control=11,value=int(60+64*swell(k/10,0)),channel=c)))
    L.sort(key=lambda x:(x[0],x[1]));p=0
    for s,_,msg in L: msg.time=int(round(s*1000))-p;p+=msg.time;t.append(msg)
    m.save(name+'.mid');subprocess.run(['fluidsynth','-ni','-q','-R','0','-C','0','-g','0.6','-r',str(SR),'-O','float','-F',name+'.wav',SF2,name+'.mid'],check=True,stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL)
    a,_=sf.read(name+'.wav');N=34*SR;a=np.pad(a,((0,max(0,N-len(a))),(0,0)))[:N]
    if lowcut:a=sosfilt(butter(2,lowcut,'hp',fs=SR,output='sos'),a,axis=0)
    if hi:a=sosfilt(butter(2,hi,'lp',fs=SR,output='sos'),a,axis=0)
    rms=np.sqrt((a**2).mean())+1e-9;a=a/rms*10**(gain/20)
    a=a*np.array([np.cos((pan+1)*np.pi/4),np.sin((pan+1)*np.pi/4)])*1.414
    return a,wet
J=lambda x:x+random.gauss(0,.006)
V=lambda t,a,b:a+(b-a)*swell(t,0)+random.gauss(0,3)
piano=[];strs=[];cello=[];spic=[];horn=[];choir=[];bass=[];timp=[];glk=[];harp=[]
for b,(lo,ch) in enumerate(CH):
    t=b*BAR;L=BAR if b<11 else 4
    # piano: broken chords in eighths; opens out into held chords at the arrival
    pat=[ch[0],ch[1],ch[2],ch[1]+12 if b%2 else ch[0]+12,ch[2],ch[1],ch[0]+12,ch[2]]
    if b<11:
        for i,n in enumerate(pat): piano.append((J(t+i*B/2),B*1.7,n,V(t,44,74)*(1.08 if i%4==0 else .9)))
    else:
        for i,n in enumerate([50,57,62,66,69]): piano.append((t+i*.09,4,n,52))
    piano.append((J(t),L*.98,lo,V(t,46,72)))
    for n in ch: strs.append((t-.05,L+.12,n,V(t,52,92)));
    if b>=5: strs.append((t-.05,L+.12,ch[2]+12,V(t,40,80)))
    cello.append((t-.03,L+.06,lo+12,V(t,50,90)))
    if b>=3: bass.append((t-.03,L+.05,lo-0,V(t,45,85)))
    if 3<=b<=8:
        for i in range(8):
            n=[ch[0],ch[2],ch[1],ch[2]][i%4]+(12 if b>=6 else 0);spic.append((J(t+i*B/2),.17,n,V(t,48,88)*(1.15 if i%4==0 else .82)))
    if b>=6: 
        for n in (ch[1],ch[2]): choir.append((t-.05,L+.1,n,V(t,45,85)))
# melody: a simple rising theme (piano octave above, then horn), starts when the camera begins to travel
mel=[(3,0,1.5,69),(3,1.5,.5,71),(3,2,2,69),(4,0,3,66),(4,3,1,69),(5,0,2,71),(5,2,2,67),(6,0,1.5,66),(6,1.5,.5,69),(6,2,2,74),(7,0,2,73),(7,2,2,69),(8,0,2,71),(8,2,1,74),(8,3,1,76),(9,0,4,78),(10,0,2,79),(10,2,2,74),(11,0,4,74)]
for b,p,l,n in mel:
    t=b*BAR+p*B;piano.append((J(t),l*B,n+(0 if b<5 else 0),V(t,58,86)))
    if b>=5: horn.append((t-.02,l*B*1.02,n-12,V(t,50,96)))
    if b in(8,9,10): glk.append((J(t),1.5,n+12,58 if b==9 else 44))
for t,v in((7.8,58),(13,60),(18.2,70),(22.75,60),(22.92,66),(23.08,76),(23.24,88),(23.4,112)): timp.append((t,1.5,38 if t!=18.2 else 45,v))
for i,n in enumerate([50,54,57,62,66,69,74,78,81,86]): harp.append((22.6+i*.08,2,n,55+i*4))
for i,n in enumerate([86,90,93]): glk.append((23.4+i*.16,2,n,60))
def mix(parts):
    out=0;w=0
    for a,wet in parts: out=out+a;w=w+a*wet
    n=int(2.8*SR);r=np.random.default_rng(2);tt=np.arange(n)/SR
    ir=r.standard_normal((n,2))*np.exp(-tt*2.6)[:,None];ir=sosfilt(butter(1,[180,5200],'bp',fs=SR,output='sos'),ir,axis=0);ir[:int(.018*SR)]=0;ir/=np.sqrt((ir**2).sum(0))
    o=out+np.stack([fftconvolve(w[:,k],ir[:,k])[:len(w)] for k in(0,1)],1)
    o=o[:30*SR];f=np.ones(len(o));k=int(1.1*SR);f[-k:]=np.cos(np.linspace(0,np.pi/2,k))**1.5;k=int(.25*SR);f[:k]=np.linspace(0,1,k)
    o*=f[:,None];return np.tanh(o/np.abs(o).max()*1.15)*.8
P=lambda g,ev=piano:stem('piano',0,ev,g,-.12,.4)
A=[P(-22),stem('strings',48,strs,-23,.15,.55,120),stem('cello',42,cello,-26,.3,.4),stem('bass',43,bass,-28,.2,.2),stem('spic',45 if 0 else 48,spic,-28,-.35,.4,200),stem('horn',60,horn,-27,-.25,.6),stem('choir',52,choir,-31,0,.8,200),stem('timp',47,timp,-29,.1,.5),stem('harp',46,harp,-34,.4,.6),stem('glock',9,glk,-38,.3,.8)]
sf.write('A.wav',mix(A),SR)
soft=[(s,l,n,v*.86) for s,l,n,v in piano]
sf.write('B.wav',mix([P(-20,soft),stem('strings',49,strs,-26,.15,.6,120,3500),stem('cello',42,cello,-28,.3,.4)]),SR)
