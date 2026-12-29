#!/usr/bin/env bash
# Runs from native/, on the macOS runner of native.yml.
set -euo pipefail
mkdir -p shots
xcrun simctl list devices available | grep iPhone | head -20
ID=$(xcrun simctl list devices available | grep -E "iPhone .*Pro Max" | head -1 | grep -oE "[0-9A-F-]{36}")
xcrun simctl bootstatus "$ID" -b
xcrun simctl install "$ID" build/Build/Products/Release-iphonesimulator/App.app
xcrun simctl launch "$ID" com.wandenreich.jupick
sleep 15
xcrun simctl io "$ID" screenshot shots/ios-1-start.png
xcrun simctl spawn "$ID" launchctl list | grep -q com.wandenreich.jupick && echo "app is still running"
