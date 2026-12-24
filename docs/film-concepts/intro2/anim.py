import json,subprocess,re
W=[json.load(open(f'voice/voice-{n}.words.json')) for n in(0,1)]
d0=float(subprocess.check_output(['ffprobe','-v','error','-show_entries','format=duration','-of','csv=p=0','voice/voice-0.wav'])); d1=float(subprocess.check_output(['ffprobe','-v','error','-show_entries','format=duration','-of','csv=p=0','voice/voice-1.wav']))
L=1.; off=[L,L+d0+.5]
def at(n,ph,after=0):
    t=[re.sub(r'\W','',w['word'].lower()) for w in W[n]]; p=ph.lower().split()
    for i in range(len(t)):
        if t[i:i+len(p)]==p and W[n][i]['start']>=after: return off[n]+W[n][i]['start']-.35
    raise SystemExit(ph)
st=[0,at(0,'every day'),at(0,'myplatform helps'),at(0,'in commodity trading'),at(0,'members post'),at(0,'each member states'),at(1,'all communication'),at(1,'introduction follows'),at(1,'the platform does'),at(1,'free to')]; end=off[1]+d1+2.5; st.append(end)
print([round(x,1) for x in st]); c=['ffmpeg','-v','error','-y']; f=''
for i in range(10):
    D=st[i+1]-st[i]; n=round(st[i+1]*24)-round(st[i]*24); c+=['-i',f'out/frame{i+1:02d}.jpg']
    f+=f"[{i}]scale=3200:1800,zoompan=z='1+0.05*on/{n}':x='iw/2-iw/zoom/2':y='ih/2-ih/zoom/2':d={n}:s=1600x900:fps=24[v{i}];"
c+=['-i','voice/voice-0.wav','-i','voice/voice-1.wav']
f+=''.join(f'[v{i}]' for i in range(10))+f"concat=n=10,format=yuv420p[v];[10]adelay={int(off[0]*1000)}:all=1[a];[11]adelay={int(off[1]*1000)}:all=1[b];[a][b]amix=2:normalize=0:duration=longest,apad=pad_dur=3[au]"
subprocess.run(c+['-filter_complex',f,'-map','[v]','-map','[au]','-shortest','-c:v','libx264','-crf','19','-c:a','aac','-b:a','192k','-ar','48000','-movflags','+faststart','out/voice-over-storyboard.mp4'],check=True)
