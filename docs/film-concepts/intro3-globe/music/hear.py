import sys,subprocess,json,re
from faster_whisper import WhisperModel
f=sys.argv[1];subprocess.run(['ffmpeg','-v','error','-y','-i',f,'-ar','16000','-ac','1',f+'.wav'])
import soundfile as sf
s,_=WhisperModel('small',device='cpu',compute_type='int8',cpu_threads=2).transcribe(sf.read(f+'.wav',dtype='float32')[0],language='en',beam_size=5,initial_prompt='MyPlatform, commodities.')
print(f,''.join(x.text for x in s))
