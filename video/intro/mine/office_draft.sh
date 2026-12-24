while pgrep -f win.py >/dev/null; do sleep 5; done; ls win | wc -l; bash winseq.sh
P=../st2/bv/bin/python
$P office.py render 1 239 2 800 450 6 >a.log 2>&1 & $P office.py render 2 240 2 800 450 6 >b.log 2>&1 & wait
ls or/*.png | wc -l
ffmpeg -v error -y -framerate 24 -start_number 1 -i or/%04d.png -i ../st2/voice/voice-0.wav -i ../mus/C.wav -filter_complex "[1]asplit[x][y];[x]atrim=35.5:39.5,asetpts=PTS-STARTPTS,adelay=2100:all=1[p];[y]atrim=40.3:43.8,asetpts=PTS-STARTPTS,adelay=6450:all=1[q];[p][q]amix=2:normalize=0:duration=longest,apad,asplit[v1][k1];[2]atrim=14:24,asetpts=PTS-STARTPTS,volume=0.5[m];[m][k1]sidechaincompress=threshold=0.03:ratio=5:attack=60:release=500[mm];[v1][mm]amix=2:normalize=0,volume=-4dB,afade=t=out:st=9.6:d=0.4,alimiter=limit=0.89[a];[0]scale=1280:720:flags=lanczos[o]" -map "[o]" -map "[a]" -t 10 -c:v libx264 -crf 17 -pix_fmt yuv420p -c:a aac -b:a 192k -movflags +faststart app-scene-ROUGH-DRAFT.mp4
ffprobe -v error -show_entries format=duration -of csv=p=0 app-scene-ROUGH-DRAFT.mp4
ffmpeg -v error -y -i app-scene-ROUGH-DRAFT.mp4 -vf "select='not(mod(n,20))',scale=640:-1,tile=3x4" -frames:v 1 t.png; ffmpeg -i app-scene-ROUGH-DRAFT.mp4 -af volumedetect -f null - 2>&1 | grep -E "mean|max"
