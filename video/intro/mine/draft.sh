P=../st2/bv/bin/python
$P draft_pit.py render 1 192 1 640 360 6 >dr/a.log 2>&1 & $P draft_load.py 42 113 1 640 360 6 >dr/b.log 2>&1 & wait
i=0; mkdir -p dr/j; rm -f dr/j/*; for f in dr/p*.png dr/l*.png; do i=$((i+1)); ln -s ../../$f dr/j/$(printf %04d $i).png; done; echo frames $i
V=../st2/voice/voice-0.wav
ffmpeg -v error -y -framerate 24 -i dr/j/%04d.png -i $V -stream_loop -1 -i ../mus/C.wav -filter_complex "[1]asplit[x][y];[x]atrim=17.14:21.5,asetpts=PTS-STARTPTS,adelay=200:all=1[p];[y]atrim=22.1:25.5,asetpts=PTS-STARTPTS,adelay=4800:all=1[q];[p][q]amix=2:normalize=0:duration=longest,apad,asplit[vv][kk];[2]atrim=8:19,asetpts=PTS-STARTPTS,volume=.55[m];[m][kk]sidechaincompress=threshold=.03:ratio=5:attack=60:release=500[mm];[vv][mm]amix=2:normalize=0,afade=t=out:st=10.3:d=0.7,alimiter=limit=.89[a];[0]scale=1280:720:flags=lanczos[o]" -map "[o]" -map "[a]" -t 11 -c:v libx264 -crf 18 -pix_fmt yuv420p -c:a aac -b:a 192k -movflags +faststart draft-mine.mp4
ffprobe -v error -show_entries format=duration -of csv=p=0 draft-mine.mp4
