import subprocess,glob,numpy as np
from scipy.signal import correlate
f=glob.glob('/root/.claude/uploads/*/8779d5d7*.mp3')[0]; sr=48000; END=161.6
x=np.frombuffer(subprocess.run(['ffmpeg','-v','error','-i',f,'-ac','2','-ar',str(sr),'-f','f32le','-'],capture_output=True).stdout,np.float32).reshape(-1,2); m=x.mean(1)
b=49.32; best=None
for t in np.arange(b-1.5,b+1.5,.25):
    a=m[int(t*sr):int((t+1)*sr)]; s=int((t+54.54-.06)*sr); z=m[s:s+sr+int(.12*sr)]; c=correlate(z,a,'valid'); e=np.convolve(z**2,np.ones(sr),'valid'); c=c/np.sqrt(e[:len(c)]*(a**2).sum()); i=c.argmax(); best=max(best or (0,),(float(c[i]),float(t+.5),(s+i-int(t*sr))/sr))
print('waveform match, place, jump',best); _,p,J=best; j=int(J*sr); p=int(p*sr); n=int(.04*sr); u=np.linspace(0,1,n)[:,None]
y=np.concatenate([x[:p+j],x[p+j:p+j+n]*(1-u)+x[p:p+n]*u,x[p+n:]]); st=max(0,len(y)-int((END-.2)*sr)); print('total',len(y)/sr,'start cut',st/sr,'join at film time',(p+j-st)/sr)
y=y[st:].astype(np.float32); k=int(.3*sr); y[:k]*=np.linspace(0,1,k)[:,None]
subprocess.run(['ffmpeg','-v','error','-y','-f','f32le','-ar',str(sr),'-ac','2','-i','-','music7.wav'],input=y.tobytes(),check=True)
