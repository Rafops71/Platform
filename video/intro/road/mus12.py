import subprocess,glob,numpy as np
from scipy.signal import correlate
JL,JR=26.0,.4
f=glob.glob('/root/.claude/uploads/*/8779d5d7*.mp3')[0]; sr=48000; END=190.46
x=np.frombuffer(subprocess.run(['ffmpeg','-v','error','-i',f,'-ac','2','-ar',str(sr),'-f','f32le','-'],capture_output=True).stdout,np.float32).reshape(-1,2); m=x.mean(1)
b=49.32; best=None
for t in np.arange(b-1.5,b+1.5,.25):
    a=m[int(t*sr):int((t+1)*sr)]; s=int((t+54.54-.06)*sr); z=m[s:s+sr+int(.12*sr)]; c=correlate(z,a,'valid'); e=np.convolve(z**2,np.ones(sr),'valid'); c=c/np.sqrt(e[:len(c)]*(a**2).sum()); i=c.argmax(); best=max(best or (0,),(float(c[i]),float(t+.5),(s+i-int(t*sr))/sr))
print('waveform match, place, jump',best); _,p,J=best; j=int(J*sr); p=int(p*sr); n=int(.04*sr); u=np.linspace(0,1,n)[:,None]
y=np.concatenate([x[:p+j],x[p+j:p+j+n]*(1-u)+x[p:p+n]*u,x[p+n:]]); 
# a second repeat, a whole number of bars (22 bars = 54.545 s), placed where the wave matches best
from scipy.signal import fftconvolve
m2=y.mean(1)[::6]; r2=sr//6; best=[]; W=int(1.5*r2); cs=np.concatenate([[0],np.cumsum(m2.astype(float)**2)])
for t in np.arange(8,len(m2)/r2-20,.25):
    k=int(t*r2); a=m2[k:k+W]; q=k+int(14.1*r2); z=m2[q:q+int(60*r2)]
    if len(z)<W+10: continue
    c=correlate(z,a,'valid',method='fft'); e=cs[q+W:q+W+len(c)]-cs[q:q+len(c)]; c=c/np.sqrt(np.maximum(e,1e-3)*(a.astype(float)**2).sum()+1e-9); g=c.argmax(); best.append((float(c[g]),float(t+.75),14.1+g/r2))
best.sort(reverse=True); print(best[:12]); best=best[0]
_,p,J=best
# exact to the sample
a=y.mean(1)[int(p*sr):int(p*sr)+sr]; q=int((p+J-.01)*sr); c=correlate(y.mean(1)[q:q+sr+960],a,'valid',method='fft'); J=(q+c.argmax()-int(p*sr))/sr; best=(_,p,J,0)
print('second',best); _,p,J,_=best; j=int(J*sr); p=int(p*sr)
y=np.concatenate([y[:p+j],y[p+j:p+j+n]*(1-u)+y[p:p+n]*u,y[p+n:]]); # skip forward once, so the opening of the track stays
m2=y.mean(1)[::6]; cs=np.concatenate([[0],np.cumsum(m2.astype(float)**2)]); best=[]
for t in np.arange(30,150,.25):
    k=int(t*r2); a=m2[k:k+W]; q=k+int(JL*r2); z=m2[q:q+int(JR*r2)+W]
    if len(z)<W+int((JR-.05)*r2): continue
    c=correlate(z,a,'valid',method='fft'); e=cs[q+W:q+W+len(c)]-cs[q:q+len(c)]; c=c/np.sqrt(np.maximum(e,1e-3)*(a.astype(float)**2).sum()+1e-9); g=c.argmax(); best.append((float(c[g]),float(t+.75),JL+g/r2))
best.sort(reverse=True); print('skip',best[:6]); _,p,J=best[0]; p=int(p*sr); a=y.mean(1)[p:p+sr]; q=int(p+(J-.01)*sr); c=correlate(y.mean(1)[q:q+sr+960],a,'valid',method='fft'); j=q+int(c.argmax())-p
print('skip place',p/sr,'length',j/sr); y=np.concatenate([y[:p],y[p:p+n]*(1-u)+y[p+j:p+j+n]*u,y[p+j+n:]]); st=max(0,len(y)-int((END-.2)*sr)); print('total',len(y)/sr,'start cut',st/sr,'join at film time',(p+j-st)/sr)
y=y[st:].astype(np.float32); k=int(.3*sr); y[:k]*=np.linspace(0,1,k)[:,None]
subprocess.run(['ffmpeg','-v','error','-y','-f','f32le','-ar',str(sr),'-ac','2','-i','-','music12.wav'],input=y.tobytes(),check=True)
