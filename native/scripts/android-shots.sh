#!/usr/bin/env bash
# Runs from the repository root, inside the emulator step of native.yml.
set -euo pipefail
mkdir -p shots
APP=com.wandenreich.jupick
adb shell settings put global hide_error_dialogs 1   # the emulator's own launcher sometimes hangs
adb install -r native/android/app/build/outputs/apk/debug/app-debug.apk
adb shell am start -W -n $APP/.MainActivity
sleep 12
# If the emulator's launcher hung, its dialog has "Wait" here; otherwise this spot on the start screen is empty.
adb shell input tap 330 1360; sleep 2
adb exec-out screencap -p > shots/android-1-start.png
# Positions on the 1080x2400 screen of the pixel_6 profile.
adb shell input tap 540 2190; sleep 4   # start button
adb exec-out screencap -p > shots/android-2-card.png
adb shell input swipe 300 1100 1000 1100 150; sleep 3
adb shell input tap 900 2260; sleep 3   # portfolio tab
adb exec-out screencap -p > shots/android-3-portfolio.png
adb shell input tap 540 2260; sleep 3   # search tab
adb exec-out screencap -p > shots/android-4-search.png
adb logcat -d | grep -iE "Capacitor|chromium|AndroidRuntime" | tail -80 > shots/android-log.txt || true
adb shell pidof $APP
