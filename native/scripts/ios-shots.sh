#!/usr/bin/env bash
# Runs from native/, on the macOS runner of native.yml.
set -euo pipefail
mkdir -p shots
APP=com.wandenreich.jupick
ID=$(xcrun simctl list devices available | grep -E "iPhone .*Pro Max" | head -1 | grep -oE "[0-9A-F-]{36}")
xcrun simctl bootstatus "$ID" -b
xcrun simctl install "$ID" build/Build/Products/Release-iphonesimulator/App.app
xcrun simctl launch "$ID" $APP
sleep 12
xcrun simctl io "$ID" screenshot shots/ios-1-start.png
# Start again from a backup of a saved game: shows the card screen and proves that restoring works.
xcrun simctl terminate "$ID" $APP
xcrun simctl uninstall "$ID" $APP
xcrun simctl install "$ID" build/Build/Products/Release-iphonesimulator/App.app
PREFS="$(xcrun simctl get_app_container "$ID" $APP data)/Library/Preferences"
mkdir -p "$PREFS"
python3 - "$PREFS/$APP.plist" <<'P'
import json, plistlib, sys
game = json.dumps({"v": 1, "screen": "app", "tab": "cards", "income": "none", "styles": ["div"], "uid": "ci-screenshot", "signupDate": "2026-12-29"})
plistlib.dump({"CapacitorStorage.backup": json.dumps([game, None])}, open(sys.argv[1], "wb"))
P
xcrun simctl launch "$ID" $APP
sleep 40   # the Intel runner's simulator can sit on the splash screen for a while
xcrun simctl io "$ID" screenshot shots/ios-2-card.png
xcrun simctl spawn "$ID" launchctl list | grep $APP
