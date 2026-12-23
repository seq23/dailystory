#!/usr/bin/env bash
# TEMPORARY: synthetic TEST clips for the real hearing check.
set -euo pipefail
mkdir -p /tmp/clips
say() { espeak-ng -v "$1" -s 140 -w "/tmp/clips/$2.wav" "$3"; }
say en-us en "next page"
say es es "siguiente"
say fr-fr fr "page suivante"
say pt-br pt "próxima página"
say cmn zh "下一页"
say hi hi "अगला पेज"
say ar ar "الصفحة التالية"
say ur ur "اگلا صفحہ"
say en-us sentence "The fox runs to the old red barn."
for l in en es fr pt sentence; do
  ffmpeg -loglevel error -y -i "/tmp/clips/$l.wav" -c:a libopus "/tmp/clips/$l.webm"
done
for l in zh hi ar ur; do
  ffmpeg -loglevel error -y -i "/tmp/clips/$l.wav" -c:a aac "/tmp/clips/$l.mp4"
done
ffmpeg -loglevel error -y -f lavfi -i anullsrc=r=48000:cl=mono -t 2 -c:a libopus /tmp/clips/silence.webm
ls -l /tmp/clips
