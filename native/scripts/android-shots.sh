#!/usr/bin/env bash
# Runs from the repository root, inside the emulator step of native.yml.
set -euo pipefail
mkdir -p shots
APP=com.wandenreich.jupick
tap() { # tap the first thing on screen whose text contains $1
  adb shell uiautomator dump /sdcard/ui.xml >/dev/null
  adb exec-out cat /sdcard/ui.xml > ui.xml
  read -r X Y < <(python3 - "$1" <<'P'
import re, sys
for node in re.findall(r'<node [^>]*>', open('ui.xml', encoding='utf8').read()):
    if sys.argv[1] in node:
        a, b, c, d = map(int, re.search(r'bounds="\[(\d+),(\d+)\]\[(\d+),(\d+)\]"', node).groups())
        print((a + c) // 2, (b + d) // 2); break
P
) || { echo "not on screen: $1"; return 1; }
  adb shell input tap "$X" "$Y"
}
adb install -r native/android/app/build/outputs/apk/debug/app-debug.apk
adb shell am start -W -n $APP/.MainActivity
sleep 12
adb exec-out screencap -p > shots/android-1-start.png
if tap '바로 넘겨보기'; then
  sleep 4; adb exec-out screencap -p > shots/android-2-card.png
  tap '포트폴리오' && sleep 3 && adb exec-out screencap -p > shots/android-3-portfolio.png || true
fi
adb logcat -d | grep -iE "Capacitor|chromium|AndroidRuntime" | tail -80 > shots/android-log.txt || true
adb shell pidof $APP
