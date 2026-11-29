#!/usr/bin/env bash
# Rebuilds the video from the current voiceover take: timeline → frames → audio mix → mp4.
set -euo pipefail
cd "$(dirname "$0")"
python3 timeline.py
node render.cjs 30
python3 mix.py
ffmpeg -v error -y -framerate 30 -i frames/f-%05d.jpg -i audio/mix.wav \
  -c:v libx264 -preset slow -crf 18 -pix_fmt yuv420p -profile:v high -movflags +faststart \
  -af "loudnorm=I=-14:TP=-1.2:LRA=9" -c:a aac -b:a 192k -ar 44100 -t 60 bad-beat-club-intro.mp4
ffprobe -v error -show_entries format=duration,size -of default=nw=1 bad-beat-club-intro.mp4
