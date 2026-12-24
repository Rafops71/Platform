from PIL import Image,ImageDraw,ImageFont,ImageFilter
import subprocess
o=.5
cuts=[(5.25,5.55),(20.15,20.55),(26.1,27.15)]  # silences only
T=lambda x:x-sum(max(0,min(x,b)-a) for a,b in cuts)
C=[(5.85,9.5,"Every day, commodities leave their place of origin,"),(9.7,12.4,"bound for a buyer somewhere in the world."),(12.65,17.5,"They cross the oceans from South America, Africa and Australia,"),(17.75,20.3,"to China, Europe and beyond."),(20.8,22.7,"Behind every cargo,"),(22.85,26.5,"a seller and a buyer had to find each other first."),(27.5,31.3,"MyPlatform helps the two sides find each other.")]
C=[(T(a),T(b),t) for a,b,t in C]
F=ImageFont.truetype('400-normal.ttf',46)
inp=[];fl='';last='0:v'
for i,(a,b,t) in enumerate(C):
    im=Image.new('RGBA',(1920,1080));w=F.getlength(t);y=962
    m=Image.new('L',im.size);ImageDraw.Draw(m).rounded_rectangle((960-w/2-38,y-42,960+w/2+38,y+42),42,fill=225)
    im.paste((246,250,254,255),(0,0),m);ImageDraw.Draw(im).text((960,y),t,font=F,fill=(16,32,68,255),anchor='mm');im.save(f'cap{i}.png')
    a+=o;b=min(b+o,29.95);inp+=['-loop','1','-t','30','-framerate','30','-i',f'cap{i}.png']
    fl+=f"[{i+2}]format=rgba,fade=in:st={a:.2f}:d=0.25:alpha=1,fade=out:st={b-.25:.2f}:d=0.25:alpha=1[c{i}];[{last}][c{i}]overlay=enable='between(t,{a:.2f},{b:.2f})'[v{i}];";last=f'v{i}'
subprocess.run(['ffmpeg','-v','error','-y','-framerate','30','-i','f/%04d.jpg','-i','../op2/voice-0.wav',*inp,'-filter_complex',fl+f'[1]asetnsamples=240,aselect=\'not('+'+'.join(f'between(t,{a},{b})' for a,b in cuts)+f')\',asetpts=N/SR/TB,adelay={int(o*1000)}:all=1,apad[a]','-map',f'[{last}]','-map','[a]','-t','30','-c:v','libx264','-preset','fast','-crf','17','-pix_fmt','yuv420p','-c:a','aac','-b:a','192k','-ar','48000','-movflags','+faststart','globe-v7.mp4'],check=True)
