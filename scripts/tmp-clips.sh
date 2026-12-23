#!/usr/bin/env bash
# TEMPORARY: synthetic TEST clips for the real hearing check.
# Google's read-aloud voice (gTTS): espeak's fr, zh and ar voices were not intelligible to the model.
set -euo pipefail
mkdir -p /tmp/clips
python3 -m pip install --quiet --user --break-system-packages gTTS
say() { "$HOME/.local/bin/gtts-cli" -l "$1" -o "/tmp/clips/$2.mp3" "$3"; test -s "/tmp/clips/$2.mp3"; }
say en en "next page"
say es es "siguiente"
say fr fr "page suivante"
say pt pt "próxima página"
say zh-CN zh "下一页"
say hi hi "अगला पेज"
say ar ar "الصفحة التالية"
say ur ur "اگلا صفحہ"
say en sentence "The fox runs to the old red barn."
for l in en es fr pt sentence; do
  ffmpeg -loglevel error -y -i "/tmp/clips/$l.mp3" -c:a libopus "/tmp/clips/$l.webm"
done
for l in zh hi ar ur; do
  ffmpeg -loglevel error -y -i "/tmp/clips/$l.mp3" -c:a aac "/tmp/clips/$l.mp4"
done
ffmpeg -loglevel error -y -f lavfi -i anullsrc=r=48000:cl=mono -t 2 -c:a libopus /tmp/clips/silence.webm
ls -l /tmp/clips
