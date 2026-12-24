P=../st2/bv/bin/python; rm -f br/*.png
$P belt.py render 1 263 2 640 360 6 >a.log 2>&1 & $P belt.py render 2 264 2 640 360 6 >b.log 2>&1 & wait
ls br/*.png | wc -l
ffmpeg -v error -y -framerate 24 -start_number 1 -i br/%04d.png -i ../st2/voice/voice-0.wav -i ../mus/C.wav -filter_complex "[1]asplit[x][y];[x]atrim=17.14:21.5,asetpts=PTS-STARTPTS,adelay=200:all=1[p];[y]atrim=22.1:25.5,asetpts=PTS-STARTPTS,adelay=4800:all=1[q];[p][q]amix=2:normalize=0:duration=longest,apad,asplit[v1][k1];[2]atrim=8:19,asetpts=PTS-STARTPTS,volume=0.5[m];[m][k1]sidechaincompress=threshold=0.03:ratio=5:attack=60:release=500[mm];[v1][mm]amix=2:normalize=0,volume=-4dB,afade=t=out:st=10.3:d=0.7,alimiter=limit=0.89[a];[0]scale=1280:720:flags=lanczos[o]" -map "[o]" -map "[a]" -t 11 -c:v libx264 -crf 18 -pix_fmt yuv420p -c:a aac -b:a 192k -movflags +faststart belt-scene-ROUGH-DRAFT.mp4
ffprobe -v error -show_entries format=duration -of csv=p=0 belt-scene-ROUGH-DRAFT.mp4
