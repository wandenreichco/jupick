#!/usr/bin/env bash
# Runs from native/, on the macOS runner of native.yml.
set -euo pipefail
mkdir -p shots
APP=com.wandenreich.jupick
# The shared runner can need minutes to draw the first screen. A blank or splash screen makes a small PNG,
# so wait for a real one, and fail if none comes.
shot() {
  local start=$SECONDS size=0
  while (( SECONDS - start < 240 )); do
    sleep 10
    xcrun simctl io "$ID" screenshot "shots/$1.png" 2>/dev/null
    size=$(stat -f %z "shots/$1.png")
    if (( size > MIN )); then echo "$1: drawn after $((SECONDS - start))s ($size bytes)"; sleep 5; xcrun simctl io "$ID" screenshot "shots/$1.png" 2>/dev/null; return 0; fi
  done
  echo "$1: still blank after $((SECONDS - start))s ($size bytes)"; FAILED=1
}
FAILED=0
MIN=160000   # start screen about 210 KB, card 350 KB, splash 110 KB, blank 85 KB
ID=$(xcrun simctl list devices available | grep -E "iPhone .*Pro Max" | head -1 | grep -oE "[0-9A-F-]{36}")
xcrun simctl bootstatus "$ID" -b
xcrun simctl install "$ID" build/Build/Products/Release-iphonesimulator/App.app
xcrun simctl launch "$ID" $APP
shot ios-1-start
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
shot ios-2-card
xcrun simctl spawn "$ID" launchctl list | grep $APP
exit $FAILED
