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
adb shell input tap 540 2190; sleep 5   # start button
adb exec-out screencap -p > shots/android-2-card.png
# Hold the buy button: the amount should fill up and no copy/share menu may appear.
adb shell input swipe 750 2060 750 2060 3000 & sleep 2
adb exec-out screencap -p > shots/android-3-hold.png
wait $!; sleep 3
adb shell input tap 675 2260; sleep 3   # portfolio tab
adb exec-out screencap -p > shots/android-4-portfolio.png
adb shell input tap 405 2260; sleep 10   # search tab; small logos come from the network
adb exec-out screencap -p > shots/android-5-search.png
adb shell input tap 945 2260; sleep 3   # profile tab
adb exec-out screencap -p > shots/android-6-profile.png
adb logcat -d | grep -iE "Capacitor|chromium|AndroidRuntime" | tail -80 > shots/android-log.txt || true
adb shell pidof $APP
