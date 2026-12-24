P=../st2/bv/bin/python
$P port.py render 1 239 2 640 360 6 >a.log 2>&1 & $P port.py render 2 240 2 640 360 6 >b.log 2>&1 & wait
ls pr/*.png | wc -l
ffmpeg -v error -y -framerate 24 -start_number 1 -i pr/%04d.png -i ../st2/voice/voice-0.wav -i ../mus/C.wav -filter_complex "[1]atrim=26.4:34.8,asetpts=PTS-STARTPTS,adelay=1200:all=1,apad,asplit[v1][k1];[2]atrim=18:28,asetpts=PTS-STARTPTS,volume=0.5[m];[m][k1]sidechaincompress=threshold=0.03:ratio=5:attack=60:release=500[mm];[v1][mm]amix=2:normalize=0,volume=-4dB,afade=t=out:st=9.5:d=0.5,alimiter=limit=0.89[a];[0]scale=1280:720:flags=lanczos,fade=t=in:st=0:d=0.8:color=0xB5A08A[o]" -map "[o]" -map "[a]" -t 10 -c:v libx264 -crf 18 -pix_fmt yuv420p -c:a aac -b:a 192k -movflags +faststart port-scene-ROUGH-DRAFT.mp4
ffprobe -v error -show_entries format=duration -of csv=p=0 port-scene-ROUGH-DRAFT.mp4
ffmpeg -v error -y -i port-scene-ROUGH-DRAFT.mp4 -vf "select='not(mod(n,20))',scale=640:-1,tile=3x4" -frames:v 1 t.png; ffmpeg -i port-scene-ROUGH-DRAFT.mp4 -af volumedetect -f null - 2>&1 | grep -E "mean|max"
