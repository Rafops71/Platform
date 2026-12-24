P=../st2/bv/bin/python; rm -rf lc
$P closing.py render 0 228 2 800 450 6 >a.log 2>&1 & A=$!; $P closing.py render 1 227 2 800 450 6 >b.log 2>&1 & B=$!; wait $A $B
ls lr/*.png | wc -l; ls ../g7/f/*.jpg | wc -l
python3 clouds.py 0 360 2 & A=$!; python3 clouds.py 1 360 2 & B=$!; wait $A $B
ffmpeg -v error -y -framerate 24 -start_number 0 -i lc/%04d.png -i ../v7/voice-0.wav -i ../mus/C.wav -filter_complex "[1]asplit[p][q];[p]atrim=0:5.8,asetpts=PTS-STARTPTS,adelay=500:all=1[p1];[q]atrim=7.1:10.56,asetpts=PTS-STARTPTS,adelay=10700:all=1[q1];[p1][q1]amix=2:normalize=0,apad,asplit[v1][k1];[2]atrim=14:29,asetpts=PTS-STARTPTS,volume=0.5[m];[m][k1]sidechaincompress=threshold=0.03:ratio=5:attack=60:release=500[mm];[v1][mm]amix=2:normalize=0,volume=-4dB,afade=t=out:st=13.7:d=1.3,alimiter=limit=0.89[a]" -map 0:v -map "[a]" -t 15 -c:v libx264 -crf 17 -pix_fmt yuv420p -c:a aac -b:a 192k -movflags +faststart closing-scene-ROUGH-DRAFT.mp4
ffprobe -v error -show_entries format=duration -of csv=p=0 closing-scene-ROUGH-DRAFT.mp4
ffmpeg -v error -y -i closing-scene-ROUGH-DRAFT.mp4 -vf "select='not(mod(n,24))',scale=640:-1,tile=3x5" -frames:v 1 t2.png; ffmpeg -i closing-scene-ROUGH-DRAFT.mp4 -af volumedetect -f null - 2>&1 | grep -E "mean|max"; echo done
