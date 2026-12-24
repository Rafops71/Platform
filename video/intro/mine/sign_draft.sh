P=../st2/bv/bin/python
$P sign.py renderA 1 108 1 800 450 6 >a.log 2>&1 & $P sign.py renderB 109 216 1 800 450 6 >b.log 2>&1 & wait
ls sr/*.png | wc -l
ffmpeg -v error -y -framerate 24 -start_number 1 -i sr/%04d.png -i ../st2/voice/voice-1.wav -i ../mus/C.wav -filter_complex "[1]atrim=9.5:17.3,asetpts=PTS-STARTPTS,adelay=400:all=1,apad,asplit[v1][k1];[2]atrim=14:23,asetpts=PTS-STARTPTS,volume=0.5[m];[m][k1]sidechaincompress=threshold=0.03:ratio=5:attack=60:release=500[mm];[v1][mm]amix=2:normalize=0,volume=-4dB,afade=t=out:st=8.6:d=0.4,alimiter=limit=0.89[a];[0]scale=1280:720:flags=lanczos[o]" -map "[o]" -map "[a]" -t 9 -c:v libx264 -crf 17 -pix_fmt yuv420p -c:a aac -b:a 192k -movflags +faststart signature-scene-ROUGH-DRAFT.mp4
ffprobe -v error -show_entries format=duration -of csv=p=0 signature-scene-ROUGH-DRAFT.mp4
ffmpeg -v error -y -i signature-scene-ROUGH-DRAFT.mp4 -vf "select='not(mod(n,18))',scale=640:-1,tile=3x4" -frames:v 1 t2.png; ffmpeg -i signature-scene-ROUGH-DRAFT.mp4 -af volumedetect -f null - 2>&1 | grep -E "mean|max"
