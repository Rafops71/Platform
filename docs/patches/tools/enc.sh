# one compact size per language: 1280x720
cd /tmp/claude-0/s/689472387554/scratchpad/web
one(){ ffmpeg -v error -y -i $1 -vf scale=1280:720:flags=lanczos,format=yuv420p -c:v libx264 -preset slow -profile:v high -crf 25 -maxrate 1800k -bufsize 3600k -threads 2 -c:a aac -b:a 96k -movflags +faststart -map_metadata -1 $2; }
one ../f11/MyPlatform-film-1080p.mp4 film-en.mp4 & one ../es/MyPlatform-film-ES-1080p.mp4 film-es.mp4 & wait
for l in en es; do ffmpeg -v error -y -ss 5 -i film-$l.mp4 -frames:v 1 -q:v 4 film-$l-poster.jpg; ffprobe -v error -show_entries format=duration,size -of csv=p=0 film-$l.mp4; done; ls -l film-*
