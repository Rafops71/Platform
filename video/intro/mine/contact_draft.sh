P=../st2/bv/bin/python
( $P contact.py renderA 1 96 1 800 450 6; $P contact.py renderB 240 201 -1 800 450 6 ) >a.log 2>&1 & $P contact.py renderB 97 200 1 800 450 6 >b.log 2>&1 & wait
$P contact.py renderB 97 240 1 800 450 6 >c.log 2>&1
ls cr/*.png | wc -l
ffmpeg -v error -y -framerate 24 -start_number 1 -i cr/%04d.png -i ../st2/voice/voice-1.wav -i ../mus/C.wav -filter_complex "[1]atrim=0:9.1,asetpts=PTS-STARTPTS,adelay=500:all=1,apad,asplit[v1][k1];[2]atrim=4:14,asetpts=PTS-STARTPTS,volume=0.5[m];[m][k1]sidechaincompress=threshold=0.03:ratio=5:attack=60:release=500[mm];[v1][mm]amix=2:normalize=0,volume=-4dB,afade=t=out:st=9.6:d=0.4,alimiter=limit=0.89[a];[0]scale=1280:720:flags=lanczos[o]" -map "[o]" -map "[a]" -t 10 -c:v libx264 -crf 17 -pix_fmt yuv420p -c:a aac -b:a 192k -movflags +faststart operator-scene-ROUGH-DRAFT.mp4
ffprobe -v error -show_entries format=duration -of csv=p=0 operator-scene-ROUGH-DRAFT.mp4
ffmpeg -v error -y -i operator-scene-ROUGH-DRAFT.mp4 -vf "select='not(mod(n,20))',scale=640:-1,tile=3x4" -frames:v 1 t.png; ffmpeg -i operator-scene-ROUGH-DRAFT.mp4 -af volumedetect -f null - 2>&1 | grep -E "mean|max"
