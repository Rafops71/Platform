# join.sh RUN_ID : fetch the frames of a mine run and make the moving clip (24 fps, light film grain)
cd "$(dirname "$0")"; R=$1; rm -rf got; mkdir got
gh api "repos/Rafops71/Platform/actions/runs/$R/artifacts?per_page=100" --jq '.artifacts[]|select(.name|startswith("mine-frames"))|.id' | while read a; do gh api repos/Rafops71/Platform/actions/artifacts/$a/zip > a.zip && unzip -qo a.zip -d got; done
ls got | wc -l
ffmpeg -v error -y -framerate 24 -start_number 42 -i got/%04d.png -vf "noise=alls=5:allf=t,vignette=PI/7" -c:v libx264 -crf 15 -pix_fmt yuv420p -movflags +faststart mine-test.mp4; ffprobe -v error -show_entries format=duration -of csv=p=0 mine-test.mp4
