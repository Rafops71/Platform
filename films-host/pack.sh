#!/bin/bash
# pack.sh <folder with film-en.mp4 and film-es.mp4, the approved films> <new output folder>
#
# Cuts each film into pieces of a few seconds, in four qualities: the approved film itself (copied, not re-made) and three
# lighter ones whose cuts fall on exactly the same pictures, so the player can change quality between two pieces unseen.
# The sound is one track, the approved film's own, shared by all four. Needs ffmpeg.
set -euo pipefail
in=$(realpath "$1"); [ ! -e "$2" ] || { echo "the output folder must be new: $2"; exit 1; }
mkdir -p "$2"; out=$(realpath "$2"); tmp=$(mktemp -d); trap 'rm -r "$tmp"' EXIT

one() {
  local l=$1 f=$in/film-$1.mp4 cuts same
  # a hundredth of a second early: a rounded time would otherwise put some cuts one picture late
  cuts=$(ffprobe -v error -select_streams v:0 -skip_frame nokey -show_entries frame=pts_time -of csv=p=0 "$f" | awk -F, '{ printf "%s%.3f", (NR>1 ? "," : ""), ($1>0.01 ? $1-0.01 : 0) }')
  same="-an -c:v libx264 -preset medium -profile:v high -pix_fmt yuv420p -g 9999 -keyint_min 1 -sc_threshold 0 -force_key_frames $cuts"
  ffmpeg -v error -y -i "$f" -filter_complex "[0:v]split=3[a][b][c];[b]scale=1280:720:flags=lanczos[b2];[c]scale=854:480:flags=lanczos[c2]" \
    -map "[a]"  $same -level 4.1 -crf 21 -maxrate 3800k -bufsize 7600k "$tmp/$l-1080.mp4" \
    -map "[b2]" $same -level 3.1 -crf 22 -maxrate 1800k -bufsize 3600k "$tmp/$l-720.mp4" \
    -map "[c2]" $same -level 3.0 -crf 24 -maxrate 700k -bufsize 1400k "$tmp/$l-480.mp4"
  mkdir "$out/$l"
  ffmpeg -v error -y -i "$f" -i "$tmp/$l-1080.mp4" -i "$tmp/$l-720.mp4" -i "$tmp/$l-480.mp4" \
    -map 0:v -map 1:v -map 2:v -map 3:v -map 0:a -c copy -map_metadata -1 \
    -f hls -hls_time 4 -hls_playlist_type vod -hls_segment_type fmp4 -hls_flags independent_segments -hls_fmp4_init_filename init.mp4 \
    -var_stream_map "v:0,agroup:s,name:best v:1,agroup:s,name:1080 v:2,agroup:s,name:720 v:3,agroup:s,name:480 a:0,agroup:s,default:yes,name:sound" \
    -master_pl_name all.m3u8 -hls_segment_filename "$out/$l/%v/%03d.m4s" "$out/$l/%v/list.m3u8"
  # ffmpeg writes the average speed as BANDWIDTH; the standard (RFC 8216) wants the busiest piece there. Put both in.
  local v peak avg speak savg
  speeds() { awk -F'[:,]' '/^#EXTINF/ {print $2}' "$1/list.m3u8" | paste -d' ' - <(stat -c %s "$1"/*.m4s) |
    awk '{ r=$2*8/$1; if (r>m) m=r; b+=$2*8; t+=$1 } END { printf "%d %d\n", m, b/t }'; }
  read -r speak savg < <(speeds "$out/$l/sound")
  for v in best 1080 720 480; do
    read -r peak avg < <(speeds "$out/$l/$v")
    sed -i "/^#EXT-X-STREAM-INF/{N;/\n$v\/list/s/BANDWIDTH=[0-9]*/BANDWIDTH=$((peak + speak)),AVERAGE-BANDWIDTH=$((avg + savg))/}" "$out/$l/all.m3u8"
  done
  # Two lists over the same pieces. Both name the lighter 1080 first, which is where Apple's player begins. film.m3u8 has all
  # four; phone.m3u8 leaves out the heaviest one.
  awk -v out="$out/$l" '
    /^#EXT-X-STREAM-INF/ { info=$0; getline url; split(url, p, "/"); v[p[1]]=info "\n" url; next }
    NF { head=head $0 "\n" }
    END { light=v["1080"] "\n" v["720"] "\n" v["480"] "\n"
          printf "%s%s", head, light > (out "/phone.m3u8"); printf "%s%s%s\n", head, light, v["best"] > (out "/film.m3u8") }' "$out/$l/all.m3u8"
  rm "$out/$l/all.m3u8"
}

one en & a=$!; one es & b=$!; wait $a; wait $b
cp "$(dirname "$0")/_headers" "$out/_headers"
big=$(find "$out" -type f -size +24M); [ -z "$big" ] || { echo "too big for Cloudflare Pages (25 MiB a file): $big"; exit 1; }
du -sh "$out"/*/*/
