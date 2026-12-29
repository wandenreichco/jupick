#!/usr/bin/env bash
# Runs from the repository root, inside the emulator step of native.yml.
set -euo pipefail
mkdir -p shots
adb install -r native/android/app/build/outputs/apk/debug/app-debug.apk
adb shell am start -W -n com.wandenreich.jupick/.MainActivity
sleep 15
adb exec-out screencap -p > shots/android-1-start.png
adb logcat -d | grep -iE "capacitor|chromium|AndroidRuntime" | tail -80 > shots/android-log.txt || true
adb shell pidof com.wandenreich.jupick
