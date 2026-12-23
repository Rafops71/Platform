import numpy as np,wave
sr=48000;D=23;n=sr*D;t=np.arange(n)/sr;rng=np.random.default_rng(3);mix=np.zeros((n,2))
def put(x,at,g=1,pan=0):
    i=int(at*sr);x=x[:max(0,n-i)];mix[i:i+len(x),0]+=x*g*np.cos((pan+1)*np.pi/4);mix[i:i+len(x),1]+=x*g*np.sin((pan+1)*np.pi/4)
def band(x,lo,hi):
    F=np.fft.rfft(x);f=np.fft.rfftfreq(len(x),1/sr);return np.fft.irfft(F*np.exp(-(np.maximum(0,lo-f)/(lo*.4+1))**2-(np.maximum(0,f-hi)/(hi*.4))**2),len(x))
def paper(d=1.1):
    m=int(d*sr);u=np.arange(m)/m;x=band(rng.standard_normal(m),1400,6500);x/=abs(x).max();e=np.minimum(u/.06,1)*(1-u)**2.2;return x*e*(1+.35*band(rng.standard_normal(m),6,30)*8)
def boom(f=46,d=3.2):
    u=np.arange(int(d*sr))/sr;return np.sin(2*np.pi*(f*u+26*(1-np.exp(-u*9))/9))*np.exp(-u*1.6)*np.minimum(u/.006,1)+.18*band(rng.standard_normal(len(u)),60,400)*np.exp(-u*14)
def key(f,d=4.5):
    u=np.arange(int(d*sr))/sr;return sum(a*np.sin(2*np.pi*f*h*(1+.0004*h*h)*u)*np.exp(-u*(.8+.55*h)) for h,a in[(1,1),(2,.42),(3,.2),(4,.1),(5,.05)])*np.minimum(u/.004,1)
room=band(rng.standard_normal(n),30,160);room/=abs(room).max()
sw=.55+.45*np.sin(2*np.pi*t/11-1.2);dr=(np.sin(2*np.pi*55*t)+.6*np.sin(2*np.pi*82.4*t+.5)+.35*np.sin(2*np.pi*110.3*t))*sw*np.clip(t/3,0,1)
put(room,0,.10);put(dr,0,.055)
hum=np.sin(2*np.pi*100*t)+.3*np.sin(2*np.pi*300*t);put(hum*(t>.8)*np.exp(-np.maximum(0,t-.8)*.9),0,.02)
click=band(rng.standard_normal(2400),1500,7000);click=click/abs(click).max()*np.exp(-np.arange(2400)/260)
for a,g in[(.5,.3),(.72,.38),(.92,.22)]:put(click,a,g)
put(boom(),.74,.34);put(paper(1.2),1.52,.3,-.55);put(paper(1.2),2.32,.3,.55)
put(boom(41),3.55,.3);put(boom(41,3),6,.26);put(boom(41,3),11.98,.34)
u=np.arange(int(2.4*sr))/(2.4*sr);ris=band(rng.standard_normal(len(u)),300,2600);put(ris/abs(ris).max()*u**2*(1-u)**.35,12.1,.16)
for a,f,g in[(3.6,220,.1),(5,261.63,.08),(7.2,220,.08),(8.7,196,.08),(10.2,174.61,.08),(13.9,261.63,.1),(14.3,329.63,.08),(15.6,392,.07),(18.4,293.66,.11),(18.8,440,.09),(19.9,349.23,.1),(21,440,.1),(21.05,220,.09)]:put(key(f),a,g)
put(boom(49,3.5),18.25,.3);put(paper(1.5),19.25,.22,-.35);put(paper(1.5),19.35,.22,.35)
w=mix.copy()
for d,g in[(.031,.32),(.067,.27),(.113,.22),(.181,.17),(.277,.12),(.41,.08),(.6,.05)]:
    k=int(d*sr);w[k:,0]+=mix[:-k,1]*g;w[k:,1]+=mix[:-k,0]*g
w*=np.clip((D-t)/.9,0,1)[:,None];w=np.tanh(w*1.5);w*=.8/abs(w).max()
o=wave.open('snd.wav','wb');o.setnchannels(2);o.setsampwidth(2);o.setframerate(sr);o.writeframes((w*32767).astype('<i2').tobytes())
